"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  orderToEntry,
  saveReceipt,
  subscribeReceipts,
  getReceiptsSnapshot,
  type ReceiptEntry,
} from "@/lib/receipt-journal";
import type { Order } from "@/lib/store";
import { ReceiptCard } from "@/components/ReceiptCard";

export function PollOrder({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [elapsed, setElapsed] = useState(0);
  const [round, setRound] = useState(0);
  // Wallet payments write the receipt journal synchronously before navigating
  // here, so we can show the receipt immediately instead of polling a server
  // store that may be ephemeral on serverless platforms.
  const receipts = useSyncExternalStore(subscribeReceipts, getReceiptsSnapshot, () => null);
  const entry: ReceiptEntry | undefined =
    receipts?.find((r) => r.id === orderId) ?? undefined;
  // Only terminal states stop polling. "paid" and "processing" mean the
  // vendor has not finished, so keep checking for the final outcome.
  const done =
    entry !== undefined &&
    (entry.status === "delivered" || entry.status === "failed" || entry.status === "cancelled");

  useEffect(() => {
    if (done) return;
    let cancelled = false;
    const started = Date.now();
    const tick = async () => {
      if (cancelled) return;
      const seconds = Math.round((Date.now() - started) / 1000);
      setElapsed(seconds);
      if (seconds >= 120) {
        clearInterval(interval);
        return;
      }
      try {
        // Single-order lookup works for every flow (no wallet session needed).
        const res = await fetch(`/api/orders/${orderId}`);
        const data = await res.json();
        const order: Order | undefined = data?.order;
        if (order && order.status !== entry?.status) {
          saveReceipt(orderToEntry(order));
        }
        if (
          order &&
          (order.status === "delivered" || order.status === "failed" || order.status === "cancelled")
        ) {
          // Mirror the settled order into the journal so the receipt renders
          // instantly, then refresh so the server page shows the full card.
          saveReceipt(orderToEntry(order));
          router.refresh();
          return;
        }
      } catch {
        // keep polling
      }
    };
    const interval = setInterval(tick, 3000);
    void tick();
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
    // entry?.status is read for mirroring only; re-running on every journal
    // write would restart the 2-minute cap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, router, done, round]);

  if (done && entry) {
    return <ReceiptCard entry={entry} />;
  }

  const paused = elapsed >= 120;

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
          {paused ? "Still confirming" : "Confirming your payment"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-500">
          {paused ? (
            <>
              Order <span className="font-mono font-bold text-ink-700">{orderId}</span> is taking
              longer than usual. Check again, or come back to this receipt from your transaction
              history.
            </>
          ) : (
            <>
              Your order <span className="font-mono font-bold text-ink-700">{orderId}</span> is being
              fulfilled. We&apos;re confirming your payment on-chain and it completes automatically.
              This usually takes a few seconds.
            </>
          )}
        </p>
        <p className="mt-4 text-xs font-semibold text-ink-400">Checking… {elapsed}s</p>
        {paused && (
          <button
            type="button"
            onClick={() => {
              setElapsed(0);
              setRound((r) => r + 1);
            }}
            className="btn-cta mt-5 inline-flex border-2 border-ink-950 bg-night px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-ink-800"
          >
            Check again
          </button>
        )}
      </div>
    </div>
  );
}
