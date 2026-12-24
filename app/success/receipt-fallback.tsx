"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  getReceiptsSnapshot,
  orderToEntry,
  saveReceipt,
  subscribeReceipts,
} from "@/lib/receipt-journal";
import { ReceiptCard } from "@/components/ReceiptCard";

const TERMINAL = new Set(["delivered", "failed", "cancelled"]);
/** Polls before giving up on an order with no journal entry (about 30s). */
const MAX_MISS_POLLS = 10;
/** Polls before pausing on a known pending order (about 2 minutes). */
const MAX_PENDING_POLLS = 40;

/**
 * Rendered by the (server) success page when the order can't be found in the
 * ephemeral server store. Reads the client receipt journal - written the
 * moment a payment was broadcast - so the receipt always displays.
 *
 * Only terminal journal states render as a finished receipt. A broadcast
 * transfer is "pending_payment" until the server confirms it, so a failed
 * on-chain transfer can never render as "Paid" here. Unknown order ids get
 * a not-found state instead of an endless spinner.
 */
export function ReceiptFallback({ orderId }: { orderId: string }) {
  const receipts = useSyncExternalStore(subscribeReceipts, getReceiptsSnapshot, () => null);
  const receipt = receipts && orderId ? receipts.find((r) => r.id === orderId) : undefined;
  const settled = receipt !== undefined && TERMINAL.has(receipt.status);
  const [polls, setPolls] = useState(0);
  const [serverMiss, setServerMiss] = useState(false);

  useEffect(() => {
    if (settled || !orderId) return;
    let count = 0;
    const id = setInterval(async () => {
      count += 1;
      setPolls(count);
      if (count >= MAX_PENDING_POLLS) clearInterval(id);
      try {
        const res = await fetch(`/api/orders/${orderId}`);
        if (res.status === 404) {
          setServerMiss(true);
          return;
        }
        const data = await res.json();
        if (data?.order && data.order.status !== receipt?.status) {
          saveReceipt(orderToEntry(data.order));
        }
      } catch {
        // server store may be ephemeral - keep polling until the cap
      }
    }, 3000);
    return () => clearInterval(id);
  }, [orderId, settled, receipt?.status]);

  if (receipts === null) {
    return (
      <div className="grid flex-1 place-items-center bg-paper px-4 py-24">
        <svg viewBox="0 0 24 24" className="size-8 animate-spin text-brand-500" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
          <path d="M12 2a10 10 0 0 1 10 10" />
        </svg>
      </div>
    );
  }

  if (settled && receipt) {
    return <ReceiptCard entry={receipt} />;
  }

  const notFound = !orderId || (!receipt && serverMiss && polls >= MAX_MISS_POLLS);
  const paused = !notFound && polls >= MAX_PENDING_POLLS;

  if (notFound) {
    return (
      <div className="grid flex-1 place-items-center bg-paper px-4 py-24">
        <div className="max-w-md border-2 border-ink-950 bg-surface p-8 text-center">
          <h1 className="font-display text-2xl font-bold text-ink-900">Order not found</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-500">
            We could not find that order on this device or on the server. Check
            the order ID, or look in your transaction history.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <Link
              href="/transactions"
              className="btn-cta inline-flex justify-center border-2 border-ink-950 bg-night px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-ink-800"
            >
              View transactions
            </Link>
            <Link
              href="/buy"
              className="inline-flex justify-center border-2 border-ink-950 bg-surface px-6 py-3 text-sm font-bold text-ink-950 transition-colors hover:bg-ink-100"
            >
              Back to top-up
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid flex-1 place-items-center bg-paper px-4 py-24">
      <div className="max-w-md border-2 border-ink-950 bg-surface p-8 text-center">
        <span className="relative mx-auto grid size-16 place-items-center">
          <span className="animate-ping-slow absolute inset-0 bg-brand-300/60" />
          <span className="relative grid size-16 place-items-center border-2 border-ink-950 bg-night text-white">
            <svg viewBox="0 0 24 24" className="size-7 animate-spin" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <path d="M12 2a10 10 0 0 1 10 10" />
            </svg>
          </span>
        </span>
        <h1 className="mt-5 font-display text-2xl font-bold text-ink-900">
          {paused ? "Still confirming" : "Finishing your order"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-500">
          {paused
            ? "This is taking longer than usual. Your payment is safe - check again, or come back to this receipt from your transaction history."
            : "Your payment is being confirmed on-chain and the top-up completes automatically. This usually takes a few seconds. Your receipt appears here by itself."}
        </p>
        {paused && (
          <button
            type="button"
            onClick={() => setPolls(0)}
            className="btn-cta mt-6 inline-flex border-2 border-ink-950 bg-night px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-ink-800"
          >
            Check again
          </button>
        )}
        <Link
          href="/buy"
          className="mt-6 block border-2 border-ink-950 bg-surface px-6 py-3 text-sm font-bold text-ink-950 transition-colors hover:bg-ink-100"
        >
          Back to top-up
        </Link>
      </div>
    </div>
  );
}
