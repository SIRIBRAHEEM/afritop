import { Suspense } from "react";
import type { Metadata } from "next";
import { paymentsEnabled } from "@/lib/chains";
import { durableStoreRequired } from "@/lib/store";
import { buildDeliveryReport } from "@/lib/delivery";
import { BuyFlow } from "./buy-flow";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Buy airtime, data or electricity",
  description:
    "Top up airtime, data bundles and prepaid electricity for Nigeria, Ghana, Kenya and South Africa. Pay USDC from your own wallet on Arc.",
};

/**
 * Server wrapper for the buy flow.
 *
 * It reads whether this deployment can actually accept payments (a valid
 * `USDC_RECEIVER` is configured) and which (country, service) routes have a
 * real vending partner, then hands both to the client flow, so the Pay button
 * can never promise something the server would refuse. See `paymentsEnabled`
 * in `lib/chains.ts` and `buildDeliveryReport` in `lib/delivery.ts`.
 */
export default function BuyPage() {
  return (
    <Suspense>
      <BuyFlow
        paymentsEnabled={paymentsEnabled("mainnet") && !durableStoreRequired()}
        testnetPaymentsEnabled={paymentsEnabled("testnet") && !durableStoreRequired()}
        delivery={buildDeliveryReport()}
      />
    </Suspense>
  );
}
