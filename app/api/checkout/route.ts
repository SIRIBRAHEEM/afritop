import { NextResponse } from "next/server";
import { SERVICES, getCountry, getProvider, findBundle, type ServiceId } from "@/lib/catalog";
import { toUsd, platformFee, round2 } from "@/lib/fx";
import { getFxRates } from "@/lib/fx-rates";
import { addOrder, durableStoreRequired, getOrder, updateOrder } from "@/lib/store";
import { createCheckoutSession, isCircleConfigured } from "@/lib/circle";
import { canDeliver, strictDelivery } from "@/lib/vendors";
import { reloadlyBundle, vtpassServiceId } from "@/lib/vendors/codes";
import { isReloadlyConfigured } from "@/lib/vendors/reloadly";
import { isVtpassConfigured } from "@/lib/vendors/vtpass";
import {
  getUsdcChainByNetwork,
  orderNetwork,
  parseArcNetwork,
  paymentReceiver,
  paymentsEnabled,
} from "@/lib/chains";
import { uid, normalizeRecipient, isValidPhone, isValidMeter } from "@/lib/utils";

export const runtime = "nodejs";

function json(status: number, body: unknown) {
  return NextResponse.json(body, { status });
}

/**
 * Derive the public origin from the incoming request so redirect URLs work on
 * any host (Vercel, a custom domain, localhost…) without env configuration.
 */
function requestOrigin(request: Request): string {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto") ?? "http";
  if (host) return `${proto}://${host}`;
  return process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
}

/**
 * POST /api/checkout
 * Body: {
 *   service, countryCode, providerId, recipient, amount?, bundleId?,
 *   network?: "mainnet" | "testnet"        (default: mainnet)
 *   paymentMethod?: "wallet" | "circle"   (default: wallet)
 *   orderId?: string                       (reuse a pending order)
 * }
 *
 * The network is locked into the order here. Testnet orders are paid with test USDC and fulfilled on Arc Testnet
 * only, never through a live vendor.
 * Returns a destination URL for wallet payment or Circle hosted checkout.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { service, countryCode, providerId, recipient, amount, bundleId } = body;
    const paymentMethod: "wallet" | "circle" = body.paymentMethod === "circle" ? "circle" : "wallet";
    const origin = requestOrigin(request);
    const requestedNetwork =
      body.network === undefined ? "mainnet" : parseArcNetwork(body.network);
    if (!requestedNetwork) {
      return json(400, { error: "Choose Arc Mainnet or Arc Testnet." });
    }
    if (paymentMethod === "circle" && requestedNetwork === "testnet") {
      return json(400, {
        error: "Circle checkout is not available for Arc Testnet orders.",
      });
    }

    // Fail closed. With no configured receiver for this mode there is
    // nowhere safe to send USDC, so refuse the order instead of falling
    // back to a placeholder address.
    if (!paymentsEnabled(requestedNetwork) || durableStoreRequired()) {
      return json(503, {
        error: "Payments are temporarily unavailable. Please try again shortly.",
      });
    }
    const receiver = paymentReceiver(requestedNetwork) as `0x${string}`;
    const payChain = getUsdcChainByNetwork(requestedNetwork);

    // Reuse an existing pending order when asked. Its network cannot change:
    // switching mode means creating a new order, never relabelling this one.
    if (body.orderId) {
      const existing = await getOrder(body.orderId);
      if (existing && existing.status === "pending_payment") {
        const existingNetwork = orderNetwork(existing);
        // A pending order created while a route was live must not stay
        // payable after that route goes dark.
        if (
          existingNetwork === "mainnet" &&
          !canDeliver(existing.service, existing.countryCode) &&
          (existing.service === "airtime" || strictDelivery())
        ) {
          return json(503, {
            error: "That top-up is temporarily unavailable. No payment was taken. Please try again later.",
          });
        }
        if (body.network !== undefined && existingNetwork !== requestedNetwork) {
          return json(409, {
            error: `This order is locked to Arc ${existingNetwork === "testnet" ? "Testnet" : "Mainnet"}. Start a new order to use the other network.`,
          });
        }
        if (paymentMethod === "circle") {
          if (existingNetwork === "testnet") {
            return json(400, {
              error: "Circle checkout is not available for Arc Testnet orders.",
            });
          }
          if (!isCircleConfigured()) {
            return json(400, { error: "Circle checkout isn't configured on this server." });
          }
          const checkoutUrl = await createCheckoutSession({
            amountUsd: existing.usdTotal,
            orderId: existing.id,
            successUrl: `${origin}/success?orderId=${existing.id}`,
            cancelUrl: `${origin}/pay/${existing.id}?cancelled=1`,
          });
          if (!checkoutUrl) {
            return json(502, { error: "The payment provider is unavailable. Please try again shortly." });
          }
          await updateOrder(existing.id, { paymentMethod: "circle" });
          return json(200, {
            mode: "circle",
            checkoutUrl,
            orderId: existing.id,
            usdSubtotal: existing.usdSubtotal,
            fee: existing.fee,
            usdTotal: existing.usdTotal,
            network: existingNetwork,
            chainId: getUsdcChainByNetwork(existingNetwork).chain.id,
          });
        }
        return json(200, {
          mode: "wallet",
          checkoutUrl: `/pay/${existing.id}`,
          orderId: existing.id,
          receiver: existing.receiver,
          usdSubtotal: existing.usdSubtotal,
          fee: existing.fee,
          usdTotal: existing.usdTotal,
          network: existingNetwork,
          chainId: getUsdcChainByNetwork(existingNetwork).chain.id,
        });
      }
    }

    const country = getCountry(countryCode);
    if (!country) return json(400, { error: "That country isn't supported yet." });
    if (!SERVICES.some((s) => s.id === service)) {
      return json(400, { error: "Unknown service." });
    }

    // Mainnet fails closed on anything we cannot actually deliver. Airtime
    // always fails closed there because real USDC is at stake. Testnet is
    // the opposite by design: every route is available on testnet,
    // and fulfilment never calls a vendor for it.
    if (
      requestedNetwork === "mainnet" &&
      !canDeliver(service as ServiceId, country.code) &&
      (service === "airtime" || strictDelivery())
    ) {
      const what =
        service === "airtime" ? "Airtime top-ups" : service === "data" ? "Data bundles" : "Electricity tokens";
      return json(503, {
        error: `${what} are temporarily unavailable for ${country.name}. Please try again later.`,
      });
    }

    let provider;
    let recipientLabel: string;
    let recipientFormatted = "";
    let amountLocal: number;
    let bundle;

    if (service === "airtime" || service === "data") {
      provider = getProvider(country, "networks", providerId);
      if (!provider) return json(400, { error: "Unknown mobile network." });
      recipientLabel = "Phone";
      if (!isValidPhone(country.phonePrefix, recipient ?? "", country.phoneDigits)) {
        return json(400, { error: "Enter a valid phone number." });
      }
      if (service === "airtime") {
        amountLocal = Number(amount);
        if (!Number.isFinite(amountLocal) || amountLocal < country.minAirtime || amountLocal > country.maxAirtime) {
          return json(400, {
            error: `Amount must be between ${country.currencySymbol}${country.minAirtime} and ${country.currencySymbol}${country.maxAirtime}.`,
          });
        }
      } else {
        bundle = findBundle(country, providerId, bundleId);
        if (!bundle) return json(400, { error: "Unknown data bundle." });
        amountLocal = bundle.price;
      }
    } else {
      // electricity
      provider = getProvider(country, "distributors", providerId);
      if (!provider) return json(400, { error: "Unknown electricity provider." });
      recipientLabel = "Meter no.";
      if (!isValidMeter(recipient ?? "")) {
        return json(400, { error: "Enter a valid meter number." });
      }
      amountLocal = Number(amount);
      if (!Number.isFinite(amountLocal) || amountLocal < country.minElectricity || amountLocal > country.maxElectricity) {
        return json(400, {
          error: `Amount must be between ${country.currencySymbol}${country.minElectricity} and ${country.currencySymbol}${country.maxElectricity}.`,
        });
      }
    }

    // Phones get international format; meter numbers stay digits-only.
    // Running a meter through phone normalization corrupts it (prefix
    // prepended, leading zero stripped) and VTPass then vends to a
    // wrong meter after the customer has paid.
    recipientFormatted = normalizeRecipient(service, country.phonePrefix, recipient);

    // Exact-route check: when a vendor is configured but this specific
    // bundle / DISCO has no mapping, vending would fail after payment.
    // Refuse now instead of taking USDC for an order we cannot deliver.
    if (
      requestedNetwork === "mainnet" &&
      service === "data" &&
      bundle &&
      isReloadlyConfigured() &&
      !reloadlyBundle(bundle.id)
    ) {
      return json(503, {
        error: "That data bundle is temporarily unavailable. Please try again later.",
      });
    }
    if (
      requestedNetwork === "mainnet" &&
      service === "electricity" &&
      country.code === "NG" &&
      isVtpassConfigured() &&
      !vtpassServiceId("electricity", provider.id)
    ) {
      return json(503, {
        error: "That electricity provider is temporarily unavailable. Please try again later.",
      });
    }

    // Price off live rates only. If we can't source a rate we trust, refuse the
    // order rather than charging from a stale number.
    const fx = await getFxRates();
    if (!fx) {
      return json(503, {
        error: "Live exchange rates are unavailable right now. Please try again in a few minutes.",
      });
    }

    const usdSubtotal = toUsd(amountLocal, country.currency, fx.rates);
    if (usdSubtotal === null) {
      return json(503, {
        error: "We can't price that currency right now. Please try again in a few minutes.",
      });
    }
    const fee = platformFee(usdSubtotal);
    const usdTotal = round2(usdSubtotal + fee);

    const orderId = uid("AT");

    await addOrder({
      id: orderId,
      createdAt: new Date().toISOString(),
      status: "pending_payment",
      service,
      countryCode: country.code,
      provider: { id: provider.id, name: provider.name, short: provider.short },
      recipientLabel,
      recipient: recipientFormatted,
      amountLocal,
      currency: country.currency,
      usdSubtotal,
      fee,
      usdTotal,
      bundle: bundle ? { size: bundle.size, validity: bundle.validity } : undefined,
      bundleId: bundle?.id,
      paymentMethod: "wallet",
      receiver,
      network: requestedNetwork,
      chainId: payChain.chain.id,
    });

    // Wallet payments (the default) go to the /pay/[orderId] page.
    if (paymentMethod === "wallet") {
      return json(200, {
        mode: "wallet",
        checkoutUrl: `/pay/${orderId}`,
        orderId,
        receiver,
        usdSubtotal,
        fee,
        usdTotal,
        network: requestedNetwork,
        chainId: payChain.chain.id,
      });
    }

    // Circle hosted checkout is mainnet-only and only offered when configured.
    if (!isCircleConfigured()) {
      return json(400, { error: "Circle checkout isn't configured on this server." });
    }
    const checkoutUrl = await createCheckoutSession({
      amountUsd: usdTotal,
      orderId,
      successUrl: `${origin}/success?orderId=${orderId}`,
      cancelUrl: `${origin}/buy?cancelled=1`,
    });
    if (!checkoutUrl) {
      return json(502, { error: "The payment provider is unavailable. Please try again shortly." });
    }
    await updateOrder(orderId, { paymentMethod: "circle" });
    return json(200, {
      mode: "circle",
      checkoutUrl,
      orderId,
      usdSubtotal,
      fee,
      usdTotal,
      network: requestedNetwork,
      chainId: payChain.chain.id,
    });
  } catch (err) {
    console.error("[checkout] error", err);
    return json(500, { error: "Something went wrong. Please try again." });
  }
}
