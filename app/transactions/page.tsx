"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import type { Order } from "@/lib/store";
import { formatLocal, formatUsd } from "@/lib/fx";
import { StatusChip } from "@/components/StatusChip";
import { BrandMark } from "@/components/BrandMark";
import { WalletLogin } from "@/components/WalletLogin";
import {
  subscribeReceipts,
  getReceiptsSnapshot,
  orderToEntry,
  saveReceipt,
  type ReceiptEntry,
} from "@/lib/receipt-journal";
import {
  ensureSessionLoaded,
  getSessionSnapshot,
  LOADING_SESSION,
  subscribeSession,
} from "@/lib/wallet-session";
import { getCountry } from "@/lib/catalog";
import { orderNetwork, type ArcNetwork } from "@/lib/chains";

interface TxRow {
  id: string;
  createdAt: string;
  status: Order["status"];
  service: string;
  countryCode: string;
  providerId: string;
  providerShort: string;
  providerName: string;
  recipient: string;
  bundle?: { size: string; validity: string };
  amountLocal: number;
  currency: string;
  usdTotal: number;
  network: ArcNetwork;
  simulated?: boolean;
  source: "cloud" | "device";
}

function toRow(o: Order | ReceiptEntry, source: "cloud" | "device"): TxRow {
  return {
    id: o.id,
    createdAt: o.createdAt,
    status: o.status,
    service: o.service,
    countryCode: o.countryCode,
    providerId: "provider" in o ? o.provider.id : o.providerId,
    providerShort: "provider" in o ? o.provider.short : o.providerShort,
    providerName: "provider" in o ? o.provider.name : o.providerName,
    recipient: o.recipient,
    bundle: o.bundle,
    amountLocal: o.amountLocal,
    currency: o.currency,
    usdTotal: o.usdTotal,
    network: orderNetwork(o),
    simulated: o.simulated,
    source,
  };
}

/** Official brand mark lookup for a row (falls back to a neutral avatar). */
function providerMark(row: TxRow) {
  const country = getCountry(row.countryCode);
  const provider =
    country?.networks.find((p) => p.id === row.providerId) ??
    country?.distributors.find((p) => p.id === row.providerId);
  return {
    logo: provider?.logo,
    color: provider?.color ?? "#E7E5DF",
    name: provider?.name ?? row.providerName,
  };
}

function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/**
 * Mask phone numbers / meter numbers in the list (last 4 digits only).
 * The full number stays on the receipt page, one tap away. The journal
 * lives on this device only, but a shared screen should not show full
 * numbers at a glance.
 */
function maskRecipient(recipient: string): string {
  if (recipient.length <= 4) return recipient;
  return `•••• ${recipient.slice(-4)}`;
}

const TERMINAL = new Set(["delivered", "failed", "cancelled"]);

export default function TransactionsPage() {
  const session = useSyncExternalStore(subscribeSession, getSessionSnapshot, () => LOADING_SESSION);
  const [serverOrders, setServerOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  // Local receipt journal - survives even if the server store is reset.
  const journal = useSyncExternalStore(subscribeReceipts, getReceiptsSnapshot, () => null);

  useEffect(() => {
    ensureSessionLoaded();
  }, []);

  useEffect(() => {
    if (session.status !== "signedIn") return;
    let ignore = false;
    (async () => {
      try {
        const res = await fetch("/api/transactions");
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error ?? "request failed");
        if (!ignore) {
          setServerOrders(Array.isArray(data.orders) ? data.orders : []);
          setError(null);
        }
      } catch {
        if (!ignore) {
          setServerOrders([]);
          setError("Couldn't load your cloud transactions. Receipts saved on this device are shown below. Tap Refresh to try again.");
        }
      }
    })();
    return () => {
      ignore = true;
    };
  }, [session, reload]);

  // Reconcile the device journal against the server for unfinished
  // orders, so the list and the receipt can never disagree on status.
  useEffect(() => {
    if (!journal?.length) return;
    const pending = journal.filter((j) => !TERMINAL.has(j.status)).slice(0, 10);
    if (!pending.length) return;
    let ignore = false;
    (async () => {
      for (const entry of pending) {
        try {
          const res = await fetch(`/api/orders/${entry.id}`);
          const data = await res.json().catch(() => ({}));
          if (!ignore && data?.order && data.order.status !== entry.status) {
            saveReceipt(orderToEntry(data.order));
          }
        } catch {
          // offline or ephemeral store - leave the journal as is
        }
      }
    })();
    return () => {
      ignore = true;
    };
    // Run once per journal load, not on every journal write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journal === null]);

  const signedIn = session.status === "signedIn";

  // Cloud (server) orders + local receipt journal (deduped, newest first).
  // When signed out there are no cloud orders - journal only.
  const rows = useMemo<TxRow[]>(() => {
    const server = (signedIn ? (serverOrders ?? []) : []).map((o) => toRow(o, "cloud"));
    const seen = new Set(server.map((r) => r.id));
    const extra = (journal ?? []).filter((j) => !seen.has(j.id)).map((j) => toRow(j, "device"));
    return [...extra, ...server].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [signedIn, serverOrders, journal]);

  return (
    <div className="flex-1 bg-paper">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
        <div className="flex flex-wrap items-end justify-between gap-4 animate-fade-up">
          <div>
            <p className="text-sm font-bold uppercase tracking-widest text-brand-600">History</p>
            <h1 className="mt-2 font-display text-h2 font-semibold text-ink-900">
              Transactions
            </h1>
            {signedIn ? (
              <p className="mt-2 flex items-center gap-1.5 text-ink-500">
                <span className="relative flex size-2">
                  <span className="animate-ping-slow absolute inline-flex size-2 rounded-full bg-brand-500" />
                  <span className="relative inline-flex size-2 rounded-full bg-brand-500" />
                </span>
                Synced to the cloud with <span className="font-mono font-semibold text-ink-700">{shortAddress(session.address)}</span>
              </p>
            ) : (
              <p className="mt-2 text-ink-500">Every top-up, token and payment in one place.</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setReload((r) => r + 1)}
            className="inline-flex items-center gap-2 border-2 border-ink-950 bg-surface px-5 py-2.5 text-sm font-bold text-ink-950 shadow-hard-sm transition-all hover:-translate-y-0.5 hover:shadow-hard"
          >
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" />
            </svg>
            Refresh
          </button>
        </div>

        {/* Wallet sign-in panel */}
        {session.status === "loading" ? null : !signedIn ? (
          <div className="glass-strong mt-8 p-6 sm:p-8">
            <div className="flex flex-col items-center gap-6 sm:flex-row sm:justify-between">
              <div className="max-w-md text-center sm:text-left">
                <span className="inline-flex items-center gap-2 border-2 border-ink-950 bg-brand-50 px-3 py-1 text-xs font-bold text-ink-950 shadow-hard-sm">
                  <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2v4M12 18v4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M2 12h4M18 12h4M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8" />
                  </svg>
                  Cloud sync
                </span>
                <h2 className="mt-3 font-display text-2xl font-bold text-ink-900">
                  Sign in with your wallet
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-ink-500">
                  Your transaction history lives in the cloud, tied to your wallet. Sign
                  in from any device and it follows you. New payments sync instantly;
                  receipts from before you signed in stay on this device.
                </p>
              </div>
              <div className="flex flex-col items-center gap-2">
                <WalletLogin />
                <p className="text-xs text-ink-400">Free · just a signature, no gas</p>
              </div>
            </div>
          </div>
        ) : null}

        {error && (
          <div role="alert" className="mt-6 border-2 border-ink-950 bg-red-50 px-4 py-3 text-sm font-bold text-red-600 shadow-hard-sm dark:bg-red-500/15 dark:text-red-400">
            {error}
          </div>
        )}

        {session.status === "loading" || (signedIn && serverOrders === null) ? (
          <div className="mt-12 flex flex-col items-center gap-3 py-16" aria-busy="true">
            <svg viewBox="0 0 24 24" className="size-8 animate-spin text-brand-500" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
              <path d="M12 2a10 10 0 0 1 10 10" />
            </svg>
            <p className="text-sm font-semibold text-ink-500">Loading transactions…</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="glass mt-12 px-6 py-20 text-center">
            <span className="mx-auto grid size-16 place-items-center border-2 border-ink-950 bg-surface text-ink-950">
              <svg viewBox="0 0 24 24" className="size-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
              </svg>
            </span>
            <h2 className="mt-5 text-xl font-extrabold text-ink-900">No transactions yet</h2>
            <p className="mx-auto mt-2 max-w-sm text-sm text-ink-500">
              {signedIn
                ? "When you buy airtime, data or electricity with this wallet, your receipts will show up here on any device."
                : "When you buy airtime, data or electricity, your receipts will show up here."}
            </p>
            <Link
              href="/buy"
              className="btn-cta mt-6 inline-flex border-2 border-ink-950 bg-night px-7 py-3 text-sm font-bold text-white transition-all hover:-translate-y-0.5 hover:bg-ink-800"
            >
              Make your first top-up
            </Link>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="glass mt-8 hidden overflow-hidden md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b-2 border-ink-950 bg-ink-50/70 text-xs font-bold uppercase tracking-wider text-ink-400">
                    <th className="px-6 py-4">Order</th>
                    <th className="px-6 py-4">Service</th>
                    <th className="px-6 py-4">Details</th>
                    <th className="px-6 py-4 text-right">Amount</th>
                    <th className="px-6 py-4 text-right">Paid (USDC)</th>
                    <th className="px-6 py-4">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((o) => {
                    const mark = providerMark(o);
                    return (
                      <tr key={o.id} className="transition-colors border-b-2 border-ink-950 even:bg-ink-50/40 hover:bg-brand-50/40">
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/success?orderId=${o.id}`}
                              className="font-mono text-xs font-bold text-brand-700 hover:underline"
                            >
                              {o.id}
                            </Link>
                            <span
                              className={
                                o.source === "cloud"
                                  ? "border-2 border-ink-950 bg-brand-50 px-2 py-0.5 text-[11px] font-bold text-ink-950 shadow-hard-sm dark:bg-brand-500/15 dark:border-brand-400"
                                  : "border-2 border-ink-950 bg-ink-100 px-2 py-0.5 text-[11px] font-bold text-ink-500 shadow-hard-sm"
                              }
                            >
                              {o.source === "cloud" ? "Cloud" : "Device"}
                            </span>
                            <span
                              className={
                                o.network === "testnet"
                                  ? "border-2 border-ink-950 bg-sun-300 px-2 py-0.5 text-[11px] font-extrabold text-night shadow-hard-sm"
                                  : "border-2 border-ink-950 bg-emerald-700 px-2 py-0.5 text-[11px] font-extrabold text-white shadow-hard-sm"
                              }
                            >
                              {o.network === "testnet" ? "Arc Testnet" : "Arc Mainnet"}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-ink-400">
                            {new Date(o.createdAt).toLocaleString()}
                          </p>
                        </td>
                        <td className="px-6 py-4">
                          <span className="capitalize font-bold text-ink-900">{o.service}</span>
                        </td>
                        <td className="px-6 py-4">
                          <span className="flex items-center gap-2 font-semibold text-ink-700">
                            <BrandMark logo={mark.logo} name={mark.name} short={o.providerShort} color={mark.color} size={24} />
                            {o.providerShort}
                            <span className="font-mono text-xs text-ink-400">{maskRecipient(o.recipient)}</span>
                          </span>
                          {o.bundle && (
                            <p className="mt-0.5 text-xs text-ink-400">{o.bundle.size} · {o.bundle.validity}</p>
                          )}
                        </td>
                        <td className="px-6 py-4 text-right font-mono font-semibold text-ink-900">
                          {formatLocal(o.amountLocal, o.currency)}
                        </td>
                        <td className="px-6 py-4 text-right font-mono font-semibold text-brand-700">
                          {formatUsd(o.usdTotal)}
                        </td>
                        <td className="px-6 py-4">
                          <StatusChip status={o.status} simulated={o.simulated} testnet={o.network === "testnet"} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="mt-6 space-y-4 md:hidden">
              {rows.map((o) => {
                const mark = providerMark(o);
                return (
                  <Link
                    key={o.id}
                    href={`/success?orderId=${o.id}`}
                    className="glass block p-5 transition-all duration-200 hover:-translate-y-0.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-brand-700">{o.id}</span>
                        <span
                          className={
                            o.source === "cloud"
                              ? "border-2 border-ink-950 bg-brand-50 px-2 py-0.5 text-[11px] font-bold text-ink-950 shadow-hard-sm dark:bg-brand-500/15 dark:border-brand-400"
                              : "border-2 border-ink-950 bg-ink-100 px-2 py-0.5 text-[11px] font-bold text-ink-500 shadow-hard-sm"
                          }
                        >
                          {o.source === "cloud" ? "Cloud" : "Device"}
                        </span>
                        <span
                          className={
                            o.network === "testnet"
                              ? "border-2 border-ink-950 bg-sun-300 px-2 py-0.5 text-[11px] font-extrabold text-night shadow-hard-sm"
                              : "border-2 border-ink-950 bg-emerald-700 px-2 py-0.5 text-[11px] font-extrabold text-white shadow-hard-sm"
                          }
                        >
                          {o.network === "testnet" ? "Testnet" : "Mainnet"}
                        </span>
                      </span>
                      <StatusChip status={o.status} simulated={o.simulated} testnet={o.network === "testnet"} />
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <BrandMark logo={mark.logo} name={mark.name} short={o.providerShort} color={mark.color} size={32} />
                        <div>
                          <p className="capitalize text-sm font-extrabold text-ink-900">
                            {o.service} · {o.providerShort}
                          </p>
                          <p className="mt-0.5 font-mono text-xs text-ink-400">{maskRecipient(o.recipient)}</p>
                          {o.bundle && (
                            <p className="mt-0.5 text-xs text-ink-400">{o.bundle.size} · {o.bundle.validity}</p>
                          )}
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-sm font-extrabold text-ink-900">
                          {formatLocal(o.amountLocal, o.currency)}
                        </p>
                        <p className="font-mono text-xs font-semibold text-brand-700">
                          {formatUsd(o.usdTotal)} {o.network === "testnet" ? "test USDC" : "USDC"}
                        </p>
                      </div>
                    </div>
                    <p className="mt-3 pt-2.5 text-xs text-ink-400">
                      {new Date(o.createdAt).toLocaleString()}
                    </p>
                  </Link>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
