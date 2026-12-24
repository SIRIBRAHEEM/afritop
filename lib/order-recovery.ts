import { addOrder, type Order } from "@/lib/store";
import {
  getUsdcChainByNetwork,
  networkForChainId,
  parseArcNetwork,
  paymentReceiver,
  type ArcNetwork,
} from "@/lib/chains";
import {
  SERVICES,
  findBundle,
  getCountry,
  getProvider,
  type ServiceId,
} from "@/lib/catalog";
import { getFxRates } from "@/lib/fx-rates";
import { platformFee, round2, toUsd } from "@/lib/fx";
import { canDeliver, strictDelivery } from "@/lib/vendors";
import { isValidMeter, isValidPhone, normalizeRecipient } from "@/lib/utils";

/**
 * How far a client-supplied total may drift from the server-recomputed
 * total before the rebuild is refused. The band exists only for FX drift
 * between checkout and a later recovery (the customer already paid the
 * quoted total on-chain). It bounds any forgery gain to a few percent of
 * a catalog-bounded order, instead of the old behaviour where any
 * amountLocal above zero could be paired with a $0.05 total.
 */
const PRICE_TOLERANCE_USD = 0.05;
const PRICE_TOLERANCE_RATIO = 0.05;

/**
 * Rebuilds a server order that the ephemeral store lost (serverless cold
 * starts / instance rotation) from the client's receipt-journal entry.
 *
 * Nothing money-bearing is trusted from the client:
 *  - the payment destination is always server-derived (`paymentReceiver()`)
 *  - country, provider and bundle are resolved from the server catalog
 *  - the recipient is re-validated and re-normalized server-side
 *  - amountLocal must sit inside the catalog bounds (data bundles must
 *    match the catalog bundle price exactly)
 *  - the USD total is recomputed from live FX and the client total is
 *    only accepted inside a small drift band (see above)
 *  - the same delivery gate as checkout applies on mainnet
 *  - the network must match the chain being confirmed; a recovered testnet
 *    order can only ever receive testnet delivery
 *
 * Delivery is still gated by real on-chain verification in the calling
 * route, against the totals stored here.
 */
export async function recreateOrderFromClient(
  orderId: string,
  c: unknown,
  expectedNetwork: ArcNetwork = "mainnet",
): Promise<Order | undefined> {
  if (!c || typeof c !== "object") return undefined;
  const p = c as Record<string, unknown>;
  if (p.id !== orderId) return undefined;
  const claimedNetwork =
    p.network === undefined ? expectedNetwork : parseArcNetwork(p.network);
  if (!claimedNetwork || claimedNetwork !== expectedNetwork) return undefined;
  if (p.chainId !== undefined) {
    const claimedChainNetwork = networkForChainId(Number(p.chainId));
    if (!claimedChainNetwork || claimedChainNetwork !== expectedNetwork) return undefined;
  }
  if (typeof p.service !== "string" || !SERVICES.some((s) => s.id === p.service)) return undefined;
  const service = p.service as ServiceId;

  const country = typeof p.countryCode === "string" ? getCountry(p.countryCode) : undefined;
  if (!country) return undefined;
  if (typeof p.providerId !== "string") return undefined;
  const provider =
    service === "electricity"
      ? getProvider(country, "distributors", p.providerId)
      : getProvider(country, "networks", p.providerId);
  if (!provider) return undefined;

  if (typeof p.recipient !== "string" || p.recipient.length === 0) return undefined;
  if (service === "electricity") {
    if (!isValidMeter(p.recipient)) return undefined;
  } else if (!isValidPhone(country.phonePrefix, p.recipient, country.phoneDigits)) {
    return undefined;
  }
  const recipient = normalizeRecipient(service, country.phonePrefix, p.recipient);

  // Same fail-closed delivery gate as checkout on mainnet. Testnet recovery
  // is allowed for every route because delivery stays on testnet by design.
  if (
    expectedNetwork === "mainnet" &&
    !canDeliver(service, country.code) &&
    (service === "airtime" || strictDelivery())
  ) {
    return undefined;
  }

  let amountLocal: number;
  let bundle: { size: string; validity: string } | undefined;
  let bundleId: string | undefined;
  if (service === "data") {
    if (typeof p.bundleId !== "string") return undefined;
    const found = findBundle(country, provider.id, p.bundleId);
    if (!found) return undefined;
    amountLocal = found.price;
    bundle = { size: found.size, validity: found.validity };
    bundleId = found.id;
  } else {
    amountLocal = Number(p.amountLocal);
    const min = service === "airtime" ? country.minAirtime : country.minElectricity;
    const max = service === "airtime" ? country.maxAirtime : country.maxElectricity;
    if (!Number.isFinite(amountLocal) || amountLocal < min || amountLocal > max) return undefined;
  }

  const clientTotal = Number(p.usdTotal);
  if (!Number.isFinite(clientTotal) || clientTotal <= 0) return undefined;

  const fx = await getFxRates();
  if (!fx) return undefined;
  const usdSubtotal = toUsd(amountLocal, country.currency, fx.rates);
  if (usdSubtotal === null) return undefined;
  const fee = platformFee(usdSubtotal);
  const recomputedTotal = round2(usdSubtotal + fee);

  const drift = Math.abs(clientTotal - recomputedTotal);
  const allowed = Math.max(PRICE_TOLERANCE_USD, recomputedTotal * PRICE_TOLERANCE_RATIO);
  if (drift > allowed) return undefined;

  const receiver = paymentReceiver(expectedNetwork);
  if (!receiver) return undefined;

  const order: Order = {
    id: orderId,
    createdAt: typeof p.createdAt === "string" ? p.createdAt : new Date().toISOString(),
    status: "pending_payment",
    service,
    countryCode: country.code,
    provider: { id: provider.id, name: provider.name, short: provider.short },
    recipientLabel: service === "electricity" ? "Meter no." : "Phone",
    recipient,
    amountLocal,
    currency: country.currency,
    usdSubtotal,
    fee,
    // The customer already paid the quoted total on-chain; inside the
    // drift band that quoted total is what verification must expect.
    usdTotal: round2(clientTotal),
    bundle,
    bundleId,
    paymentMethod: "wallet",
    receiver, // always server-derived, never client-supplied
    network: expectedNetwork,
    chainId: getUsdcChainByNetwork(expectedNetwork).chain.id,
  };
  await addOrder(order);
  return order;
}
