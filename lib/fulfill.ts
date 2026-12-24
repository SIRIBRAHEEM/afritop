import {
  claimFulfillment,
  getOrder,
  releaseFulfillment,
  updateOrder,
  type Order,
} from "@/lib/store";
import { getCountry } from "@/lib/catalog";
import { isTestnetOrder } from "@/lib/chains";
import { resolveVendor, strictDelivery } from "@/lib/vendors";
import type { VendRequest, VendResult } from "@/lib/vendors/types";

/** Generate a standard 20-digit prepaid electricity token, grouped like "1234-5678-…". */
function generateElectricityToken(): string {
  const bytes = new Uint8Array(20);
  globalThis.crypto.getRandomValues(bytes);
  let digits = "";
  for (const b of bytes) digits += String(b % 10);
  return digits.replace(/(.{4})/g, "$1-").slice(0, 24);
}

/**
 * Marks an order as paid and executes delivery through the vendor layer
 * (`lib/vendors`).
 *
 *  - Arc testnet always takes the testnet path. It never resolves or
 *    calls a vendor, even when live vendor credentials are configured.
 *  - On Arc mainnet, a configured vendor returns its real result.
 *  - Mainnet airtime with no vendor fails for refund instead of inventing a
 *    top-up. Other mainnet routes without a vendor stay clearly simulated.
 *
 * Concurrency: an atomic claim (see lib/store) ensures only one caller
 * vends. "delivered" and "failed" are terminal for automatic paths - a
 * failed order is never re-vended by a retry or webhook replay, because
 * the vendor may have delivered while reporting an error.
 */
export async function fulfillOrder(orderId: string): Promise<Order> {
  const order = await getOrder(orderId);
  if (!order) throw new Error("Order not found");
  if (order.status === "delivered" || order.status === "failed") return order;

  const claimed = await claimFulfillment(orderId);
  if (!claimed) {
    // Another caller is fulfilling this order right now. Return the current
    // state instead of vending a second time.
    const current = await getOrder(orderId);
    if (!current) throw new Error("Order not found");
    return current;
  }

  try {
    // Re-read under the claim: the order may have settled while we waited.
    const fresh0 = await getOrder(orderId);
    if (!fresh0) throw new Error("Order not found");
    if (fresh0.status === "delivered" || fresh0.status === "failed") return fresh0;

    await updateOrder(orderId, { status: "paid" });
    // Never log the recipient (phone/meter) or vendor tokens.
    console.log("[fulfill] order", orderId, "service", fresh0.service, "country", fresh0.countryCode);

    const country = getCountry(fresh0.countryCode);
    const request: VendRequest = {
      orderId: fresh0.id,
      service: fresh0.service,
      countryCode: fresh0.countryCode,
      currency: fresh0.currency,
      networkId: fresh0.provider.id,
      recipient: fresh0.recipient,
      phonePrefix: country?.phonePrefix ?? "",
      amountLocal: fresh0.amountLocal,
      bundleId: fresh0.bundleId,
    };

    const testnet = isTestnetOrder(fresh0);
    const vendor = testnet ? undefined : resolveVendor(request);

    if (testnet) {
      // Defence in depth: checkout and confirmation already lock the mode,
      // but fulfilment is the last gate before real money can be spent with
      // a vendor. Branch here, before vendor resolution, every time.
      const token =
        fresh0.service === "electricity" ? generateElectricityToken() : undefined;
      await updateOrder(orderId, {
        status: "delivered",
        simulated: true,
        providerRef: undefined,
        token,
        message:
          fresh0.service === "electricity"
            ? "Delivered on Arc Testnet. This token will not work on your meter and no real electricity was delivered."
            : `Delivered on Arc Testnet. No real ${fresh0.service} was delivered. Switch to Arc Mainnet when you are ready for a real top-up.`,
      });
    } else if (vendor) {
      console.log("[fulfill] vending via", vendor.id, "for", fresh0.service, fresh0.countryCode);
      let result: VendResult;
      try {
        result = await vendor.vend(request);
      } catch (err) {
        // A vendor throw must become a recorded failure, not a stuck "paid".
        console.error("[fulfill] vendor threw", vendor.id, err);
        result = { delivered: false, message: "Delivery failed. Please contact support for a refund." };
      }
      console.log(
        "[fulfill]",
        vendor.id,
        "result delivered=",
        result.delivered,
        "processing=",
        Boolean(result.processing),
        "ref=",
        result.ref ?? "-",
      );
      await updateOrder(orderId, {
        status: result.delivered ? "delivered" : result.processing ? "processing" : "failed",
        simulated: false,
        providerRef: result.ref,
        token: result.token,
        message: result.processing
          ? "Your payment is confirmed and the vendor is completing delivery. Check this receipt again in a few minutes."
          : result.message,
      });
    } else if (fresh0.service === "airtime" || strictDelivery()) {
      // Real money, no delivery path. This must surface as a failure so it gets
      // refunded - never as a fake "delivered" credit.
      await updateOrder(orderId, {
        status: "failed",
        simulated: false,
        message:
          "Delivery isn't available for this top-up right now, so it couldn't be sent. Contact support for a refund.",
      });
    } else if (fresh0.service === "electricity") {
      const token = generateElectricityToken();
      await updateOrder(orderId, {
        status: "delivered",
        simulated: true,
        token,
        message:
          "Simulated token - no vending partner is connected for your country yet, so this token isn't valid on your meter. Contact support for a refund.",
      });
    } else {
      // data bundles
      await updateOrder(orderId, {
        status: "delivered",
        simulated: true,
        message:
          "Simulated data bundle - no vending partner is connected for your country yet, so no bundle was issued. Contact support for a refund.",
      });
    }

    const fresh = await getOrder(orderId);
    if (!fresh) throw new Error("Order missing after fulfillment");
    return fresh;
  } finally {
    await releaseFulfillment(orderId);
  }
}
