import { NextResponse } from "next/server";
import { claimTxHash, durableStoreRequired, getOrder, updateOrder } from "@/lib/store";
import { getUsdcChain, orderNetwork, paymentsEnabled } from "@/lib/chains";
import { verifyUsdcPayment } from "@/lib/usdc-verify";
import { fulfillOrder } from "@/lib/fulfill";
import { recreateOrderFromClient } from "@/lib/order-recovery";

export const runtime = "nodejs";

const TX_HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/**
 * POST /api/confirm-usdc
 * Body: { orderId, txHash, chainId, sender, order? }
 *
 * Verifies the USDC transfer on-chain against the order's receiver + total,
 * then fulfils the order. The submitted chain must match the network locked
 * into the order at checkout: a testnet transfer can never confirm a
 * mainnet order, and a mainnet transfer can never confirm a testnet order.
 *
 * `order` (optional) is the client receipt-journal entry. The server store is
 * ephemeral on serverless platforms, so when the order is missing here it's
 * rebuilt from that entry - with catalog validation and server-side
 * repricing (see lib/order-recovery), never on client-supplied totals alone.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { orderId, chainId, sender, order: clientOrder } = body;
    const txHash = typeof body.txHash === "string" ? body.txHash.toLowerCase() : body.txHash;

    if (!orderId || !txHash || !chainId) {
      return NextResponse.json(
        { error: "Missing orderId, txHash or chainId." },
        { status: 400 },
      );
    }
    if (typeof txHash !== "string" || !TX_HASH_RE.test(txHash)) {
      return NextResponse.json({ error: "Invalid transaction hash." }, { status: 400 });
    }
    // The sender is always required: without it, anyone who learns a
    // txHash could confirm (and claim the history of) someone else's order.
    if (typeof sender !== "string" || !ADDRESS_RE.test(sender)) {
      return NextResponse.json({ error: "Missing or invalid sender wallet." }, { status: 400 });
    }

    const chain = getUsdcChain(Number(chainId));
    if (!chain) {
      return NextResponse.json({ error: "Unsupported payment network." }, { status: 400 });
    }

    // Fail closed for this mode: with no configured receiver the deployment
    // cannot accept payment there. Production also requires the durable
    // store, or the replay guard below cannot be trusted.
    if (!paymentsEnabled(chain.network) || durableStoreRequired()) {
      return NextResponse.json(
        { error: "Payments are temporarily unavailable. Please try again shortly." },
        { status: 503 },
      );
    }

    let order = await getOrder(orderId);
    if (!order && clientOrder) {
      order = await recreateOrderFromClient(orderId, clientOrder, chain.network);
    }
    if (!order) {
      return NextResponse.json({ error: "Order not found." }, { status: 404 });
    }

    const expectedNetwork = orderNetwork(order);
    if (expectedNetwork !== chain.network) {
      return NextResponse.json(
        {
          error: `This order is locked to Arc ${expectedNetwork === "testnet" ? "Testnet" : "Mainnet"}. Pay it on that network, or start a new order.`,
        },
        { status: 422 },
      );
    }

    if (order.status === "delivered" || order.status === "paid" || order.status === "processing") {
      return NextResponse.json({ ok: true, order });
    }
    if (order.status !== "pending_payment") {
      return NextResponse.json({ error: "This order can't be paid anymore." }, { status: 400 });
    }
    if (!order.receiver) {
      return NextResponse.json({ error: "Order has no payment destination." }, { status: 400 });
    }

    const result = await verifyUsdcPayment({
      chain,
      txHash,
      expectedTo: order.receiver,
      expectedAmountUsd: order.usdTotal.toFixed(2),
      sender,
    });

    if (!result.ok) {
      // A reverted transfer moved no USDC. Close the order as failed (with
      // the tx recorded) so receipts resolve to "Delivery failed" instead
      // of claiming "Paid" or spinning in confirming forever.
      if (result.txFailed) {
        await updateOrder(orderId, {
          status: "failed",
          txHash,
          network: chain.network,
          chainId: chain.chain.id,
          wallet: sender.toLowerCase(),
          message:
            "The USDC transfer failed on-chain, so no payment was taken. Start a new payment when you are ready.",
        });
      }
      return NextResponse.json({ error: result.reason }, { status: 422 });
    }

    // Replay guard: one on-chain transaction may only pay for one order.
    // The claim is atomic (Redis SET NX) and case-insensitive, and runs
    // after verification so a failed verification cannot squat on a hash.
    const claimed = await claimTxHash(txHash, orderId, chain.chain.id);
    if (!claimed) {
      return NextResponse.json(
        { error: "This transaction has already been used for another order." },
        { status: 422 },
      );
    }

    // Record the on-chain proof + the payer's wallet (cloud history key), then mark paid + deliver.
    await updateOrder(orderId, {
      txHash,
      network: chain.network,
      chainId: chain.chain.id,
      wallet: sender.toLowerCase(),
    });
    const fresh = await fulfillOrder(orderId);
    return NextResponse.json({ ok: true, order: fresh });
  } catch (err) {
    console.error("[confirm-usdc] error", err);
    return NextResponse.json(
      { error: "Something went wrong while confirming the payment." },
      { status: 500 },
    );
  }
}
