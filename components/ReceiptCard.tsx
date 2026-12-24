"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PartyPopper } from "lucide-react";
import { formatLocal, formatUsd } from "@/lib/fx";
import {
  ARC_MAINNET_CHAIN_ID,
  ARC_TESTNET_CHAIN_ID,
  explorerTxUrl,
  orderNetwork,
} from "@/lib/chains";
import { StatusChip } from "@/components/StatusChip";
import { BalloonCelebration } from "@/components/BalloonCelebration";
import { ReceiptActions } from "@/components/ReceiptActions";
import { orderToEntry, saveReceipt, type ReceiptEntry } from "@/lib/receipt-journal";
import type { Order } from "@/lib/store";

function txExplorerLink(entry: ReceiptEntry): string {
  const chainId =
    entry.chainId ??
    (orderNetwork(entry) === "testnet" ? ARC_TESTNET_CHAIN_ID : ARC_MAINNET_CHAIN_ID);
  return explorerTxUrl(entry.txHash ?? "", chainId);
}

/** One receipt card - used by /success (server order or journal fallback). */
export function ReceiptCard({ entry }: { entry: ReceiptEntry }) {
  const delivered = entry.status === "delivered";
  const failed = entry.status === "failed";
  const network = orderNetwork(entry);
  const isTestnet = network === "testnet";
  // A simulated mainnet delivery is NOT a delivery. A testnet order that
  // completed shows as delivered on Arc Testnet, with the network named on
  // the receipt so it is never mistaken for a mainnet top-up.
  const simulated = delivered && Boolean(entry.simulated) && !isTestnet;
  const trulyDelivered = delivered && !simulated;

  return (
    <div className="relative flex-1 overflow-hidden bg-paper">
      {/* Liquid blobs drifting behind the glass receipt */}
      <span
        className="liquid-blob"
        style={{ background: "radial-gradient(circle, rgba(47,107,255,0.85), rgba(47,107,255,0.2))", width: 380, height: 380, left: -120, top: -60, opacity: 0.35 }}
        aria-hidden="true"
      />
      <span
        className="liquid-blob"
        style={{ background: "radial-gradient(circle, rgba(255,93,143,0.8), rgba(255,93,143,0.18))", width: 340, height: 340, right: -110, top: "35%", opacity: 0.3, animationDelay: "7s" }}
        aria-hidden="true"
      />
      <span
        className="liquid-blob"
        style={{ background: "radial-gradient(circle, rgba(139,92,246,0.75), rgba(139,92,246,0.16))", width: 300, height: 300, left: "30%", bottom: -140, opacity: 0.28, animationDelay: "13s" }}
        aria-hidden="true"
      />

      {trulyDelivered && <BalloonCelebration />}

      <div className="relative mx-auto max-w-xl px-4 py-14 sm:py-20">
        {/* id lets ReceiptActions capture exactly this card for PNG/PDF export */}
        <div id={`afritop-receipt-${entry.id}`} className="animate-pop glass-strong overflow-hidden">
          {/* Header */}
          <div
            className={
              simulated
                ? "border-b-2 border-ink-950 bg-sun-300 px-7 py-10 text-center text-night"
                : delivered
                  ? "border-b-2 border-ink-950 bg-night px-7 py-10 text-center text-white"
                  : failed
                    ? "border-b-2 border-ink-950 bg-red-600 px-7 py-10 text-center text-white"
                    : "border-b-2 border-ink-950 bg-night px-7 py-10 text-center text-white"
            }
          >
            {trulyDelivered && (
              <span className="mb-4 inline-flex items-center gap-1.5 border-2 border-night bg-sun-300 px-4 py-1.5 text-xs font-extrabold uppercase tracking-widest text-night">
                <PartyPopper className="size-3.5" aria-hidden="true" />
                Payment successful
              </span>
            )}
            {(simulated) && (
              <span className="mb-4 inline-flex items-center gap-1.5 border-2 border-night bg-sun-300 px-4 py-1.5 text-xs font-extrabold uppercase tracking-widest text-night">
                {"Simulated delivery"}
              </span>
            )}
            <span className="relative mx-auto grid size-16 place-items-center">
              <span
                className={
                  trulyDelivered
                    ? "animate-ping-slow absolute inset-0 bg-white/30"
                    : "absolute inset-0 bg-white/20"
                }
              />
              <span className="relative grid size-16 place-items-center border-2 border-ink-950 bg-surface text-3xl">
                {trulyDelivered ? (
                  <svg viewBox="0 0 24 24" className="size-8 text-ink-950" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                ) : simulated || failed ? (
                  <svg viewBox="0 0 24 24" className="size-8 text-ink-950" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                    <path d="M12 9v4M12 17h.01" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" className="size-8 text-ink-950" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 3" />
                  </svg>
                )}
              </span>
            </span>
            <h1 className="mt-5 font-display text-3xl font-bold">
              {trulyDelivered
                ? "Delivered!"
                : simulated
                    ? "Not delivered"
                  : failed
                    ? "Delivery failed"
                    : entry.status === "pending_payment"
                      ? "Awaiting confirmation"
                      : "Payment received"}
            </h1>
            <p className={`mx-auto mt-2 max-w-sm text-sm ${(simulated) ? "text-night/80" : "text-white/80"}`}>
              {trulyDelivered
                ? `Your ${formatLocal(entry.amountLocal, entry.currency)} ${entry.providerShort} ${
                    entry.service
                  } top-up has been delivered${isTestnet ? " on Arc Testnet" : ""} to ${entry.recipient}.`
                  : simulated
                      ? `We took your payment, but this ${entry.service} top-up was NOT delivered. No vending partner is connected yet, so nothing was issued for ${entry.recipient}. Contact support for a refund.`
                  : failed
                    ? "We couldn't complete the delivery. Your payment will be reviewed. Please contact support."
                    : entry.status === "pending_payment"
                      ? "We have not confirmed this payment on-chain yet. Use Check again below - do not pay twice."
                      : "Your payment was received and is being processed."}
            </p>
          </div>

          {/* Body */}
          <div className="px-7 py-7">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-4 text-sm font-bold min-[420px]:grid-cols-2">
              <Detail label="Order" value={entry.id} mono />
              <Detail label="Status" value={<StatusChip status={entry.status} simulated={simulated} testnet={isTestnet} />} />
              <Detail
                label="Network"
                value={isTestnet ? "Arc Testnet" : "Arc Mainnet"}
              />
              <Detail label="Service" value={entry.service} capitalize />
              <Detail label="Provider" value={entry.providerName} />
              <Detail label={entry.recipientLabel} value={entry.recipient} mono />
              <Detail label="Amount" value={formatLocal(entry.amountLocal, entry.currency)} />
            </dl>

            {entry.bundle && (
              <div className="mt-5 flex items-center justify-between border-2 border-ink-950 bg-ink-50 px-4 py-3 text-sm">
                <span className="font-semibold text-ink-500">Bundle</span>
                <span className="font-bold text-ink-900">
                  {entry.bundle.size} · {entry.bundle.validity}
                </span>
              </div>
            )}

            {/* Electricity token */}
            {entry.token && (
              <div className="mt-5 border-2 border-ink-950 bg-night p-5 text-center">
                <p className="text-xs font-bold uppercase tracking-widest text-white/60">
                  {isTestnet ? "Testnet recharge token · not valid on a meter" : "Recharge token · 20 digits"}
                </p>
                <p className="mt-3 break-all font-mono text-xl font-bold tracking-[0.15em] text-sun-300 sm:text-3xl">
                  {entry.token}
                </p>
                <div className="mt-4 flex justify-center">
                  <CopyButton token={entry.token} />
                </div>
                <p className="mt-4 text-xs leading-relaxed text-white/60">
                  {isTestnet
                    ? "This token is for Arc Testnet only. Do not enter it on a real meter."
                    : "Enter this token on your meter to credit your account. Keep it safe."}
                </p>
              </div>
            )}

            {entry.message && (delivered || simulated || failed || entry.status === "processing") && (
              <p className="mt-5 border-2 border-ink-950 bg-sun-50 px-4 py-3 text-xs leading-relaxed text-sun-800">
                <svg viewBox="0 0 24 24" className="mr-1.5 inline size-3.5 -mt-0.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 8v4M12 16h.01" />
                </svg>
                {entry.message}
              </p>
            )}

            <div className="mt-5 flex items-center justify-between border-2 border-ink-950 bg-ink-50/70 px-4 py-3 text-sm">
              <span className="font-bold text-ink-900">
                {entry.status === "paid" || entry.status === "processing" || delivered
                  ? isTestnet
                    ? "Paid in test USDC"
                    : "Paid"
                  : "Total"}
              </span>
              <span className="font-mono text-base font-extrabold text-brand-700">
                {formatUsd(entry.usdTotal)}
                <span className="ml-2 text-xs font-semibold text-ink-400">
                  {entry.paymentMethod === "circle"
                    ? "USDC · Circle"
                    : isTestnet
                      ? "test USDC · wallet"
                      : "USDC · wallet"}
                </span>
              </span>
            </div>

            {entry.txHash && (
              <div className="mt-4 flex items-center justify-between border-2 border-ink-950 bg-ink-50 px-4 py-3 text-sm">
                <span className="font-semibold text-ink-500">On-chain receipt</span>
                <a
                  href={txExplorerLink(entry)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-bold text-brand-700 hover:text-brand-600 hover:underline"
                >
                  View on {isTestnet ? "Arc Testnet" : "Arc Mainnet"} explorer
                  <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M7 17 17 7M8 7h9v9" />
                  </svg>
                </a>
              </div>
            )}

            {!delivered && !failed && entry.status !== "cancelled" && (
              <CheckAgainButton orderId={entry.id} />
            )}

            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <Link
                href={isTestnet ? "/buy?network=testnet" : "/buy"}
                className="btn-cta flex-1 border-2 border-ink-950 bg-night px-6 py-3.5 text-center text-sm font-bold text-white transition-all hover:-translate-y-0.5 hover:bg-ink-800"
              >
                {"Buy another top-up"}
              </Link>
              <Link
                href="/transactions"
                className="flex-1 border-2 border-ink-950 bg-ink-50 px-6 py-3.5 text-center text-sm font-bold text-ink-950 transition-all hover:-translate-y-0.5 hover:bg-brand-50"
              >
                View transactions
              </Link>
            </div>
          </div>
        </div>

        {/* Download / share - shown once the receipt is real */}
        {delivered && (
          <ReceiptActions receiptId={`afritop-receipt-${entry.id}`} entry={entry} />
        )}
      </div>
    </div>
  );
}

function Detail({
  label,
  value,
  mono,
  capitalize,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
  capitalize?: boolean;
}) {
  return (
    <div>
      <dt className="text-xs font-semibold text-ink-400">{label}</dt>
      <dd className={`mt-1 text-sm font-bold text-ink-900 ${mono ? "font-mono" : ""} ${capitalize ? "capitalize" : ""}`}>
        {value}
      </dd>
    </div>
  );
}

/**
 * Re-check a non-terminal order against the server and refresh the
 * receipt. This is the "Check again" the FAQ and docs promise - it never
 * re-pays, it only re-reads the order state.
 */
function CheckAgainButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function check() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`/api/orders/${orderId}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      const order = data?.order as Order | undefined;
      if (order) {
        saveReceipt(orderToEntry(order));
        router.refresh();
        if (order.status === "pending_payment" || order.status === "paid" || order.status === "processing") {
          setNote("Still confirming on-chain. Wait a few seconds and check again - do not pay twice.");
        }
      } else {
        setNote("We could not find this order on the server yet. Wait a few seconds and check again.");
      }
    } catch {
      setNote("Network error while checking. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-5">
      <button
        type="button"
        onClick={() => void check()}
        disabled={busy}
        className="btn-cta w-full border-2 border-ink-950 bg-night px-6 py-3.5 text-sm font-bold text-white transition-all hover:-translate-y-0.5 hover:bg-ink-800 disabled:cursor-wait disabled:opacity-70"
      >
        {busy ? "Checking…" : "Check again"}
      </button>
      {note && <p className="mt-2 text-center text-xs font-semibold text-ink-500">{note}</p>}
    </div>
  );
}

function CopyButton({ token }: { token: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(token);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = token;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button
      type="button"
      onClick={() => void copy()}
      className="inline-flex items-center gap-2 border-2 border-white/20 bg-white/10 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-white/20"
    >
      {copied ? (
        <>
          <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
          Copied!
        </>
      ) : (
        <>
          <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="9" width="12" height="12" rx="2" />
            <path d="M5 15V5a2 2 0 0 1 2-2h10" />
          </svg>
          Copy token
        </>
      )}
    </button>
  );
}
