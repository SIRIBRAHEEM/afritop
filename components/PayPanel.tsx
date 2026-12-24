"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createWalletClient, custom, getAddress, parseUnits, type EIP1193Provider } from "viem";
import {
  ERC20_TRANSFER_ABI,
  getUsdcChain,
  getUsdcChainByNetwork,
  type ArcNetwork,
} from "@/lib/chains";
import { useNetworkMode } from "@/components/NetworkMode";
import { confirmUsdcPayment, ensureChain, WALLET_INSTALLS, withTimeout } from "@/lib/web3";
import { BrandMark } from "@/components/BrandMark";
import { saveReceipt, updateReceipt } from "@/lib/receipt-journal";
import { formatLocal, formatUsd } from "@/lib/fx";
import { SIMULATED_DELIVERY_NOTICE, routeStatus, type DeliveryReport } from "@/lib/catalog";
import { cn, shortenAddress } from "@/lib/utils";

export interface PayPanelOrder {
  id: string;
  usdTotal: number;
  service: string;
  provider: string;
  providerId: string;
  providerName: string;
  recipient: string;
  recipientLabel: string;
  amountLocal: number;
  currency: string;
  countryCode: string;
  receiver: string;
  network: ArcNetwork;
  chainId: number;
}

interface PayPanelProps {
  order: PayPanelOrder;
  circleConfigured: boolean;
  cancelled: boolean;
  delivery: DeliveryReport;
}

type Busy = "connecting" | "switching" | "sending" | "confirming" | "circle" | null;

interface WalletState {
  address: string;
  chainId: number;
}

function hasEthereum(): boolean {
  return typeof window !== "undefined" && Boolean((window as { ethereum?: unknown }).ethereum);
}

function humanizeError(err: unknown): string {
  const e = err as { code?: number; message?: string; shortMessage?: string };
  if (e?.code === 4001) return "You rejected the transaction in your wallet.";
  if (e?.code === 4902) return "This network isn't in your wallet yet.";
  const msg = e?.message ?? "";
  if (/insufficient funds|insufficient balance/i.test(msg)) {
    return "Your wallet doesn't have enough USDC (plus gas) to cover this payment.";
  }
  if (e?.shortMessage) return e.shortMessage;
  if (msg) return msg.split("\n")[0];
  return "Something went wrong with the wallet request.";
}

export function PayPanel({ order, circleConfigured, cancelled, delivery }: PayPanelProps) {
  const router = useRouter();
  const { setNetwork, setPaymentLocked } = useNetworkMode();
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Set once the wallet has broadcast a USDC transfer the server hasn't
  // confirmed yet - powers the "payment sent, still confirming" recovery UI.
  const [lastConfirm, setLastConfirm] = useState<{
    orderId: string;
    txHash: string;
    chainId: number;
    sender: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);

  // This order was locked to one Arc network at checkout. The pay page
  // follows the order, never the other way round.
  const selectedChain = getUsdcChainByNetwork(order.network);
  const isTestnet = selectedChain.isTestnet;

  useEffect(() => {
    if (!hasEthereum()) return;
    const ethereum = (window as unknown as { ethereum: EIP1193Provider & {
      on?: (event: string, handler: (...args: unknown[]) => void) => void;
      removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
    } }).ethereum;
    const onAccounts = (...args: unknown[]) => {
      const accounts = args[0] as string[];
      if (!accounts?.length) setWallet(null);
      else setWallet((w) => (w ? { ...w, address: getAddress(accounts[0]) } : w));
    };
    const onChain = (...args: unknown[]) => {
      const chainId = Number(args[0]);
      setWallet((w) => (w ? { ...w, chainId } : w));
    };
    ethereum.on?.("accountsChanged", onAccounts);
    ethereum.on?.("chainChanged", onChain);
    return () => {
      ethereum.removeListener?.("accountsChanged", onAccounts);
      ethereum.removeListener?.("chainChanged", onChain);
    };
  }, []);

  useEffect(() => {
    setNetwork(order.network, { force: true });
    setPaymentLocked(true);
    return () => setPaymentLocked(false);
  }, [order.network, setNetwork, setPaymentLocked]);

  const walletMatchesChain = wallet && wallet.chainId === selectedChain.chain.id;
  const connected = Boolean(wallet);
  // No receiver means there is nowhere safe to send real USDC - the server
  // refuses these orders outright, so don't let the UI offer to pay.
  const simulatedService =
    !isTestnet && routeStatus(delivery, order.service, order.countryCode) === "simulated";
  const ready =
    connected &&
    walletMatchesChain &&
    !busy &&
    !lastConfirm &&
    Boolean(order.receiver) &&
    !simulatedService;
  // Chain the broadcast tx actually happened on (user may have switched networks since).
  const confirmChain = lastConfirm ? getUsdcChain(lastConfirm.chainId) ?? selectedChain : null;

  async function connect() {
    setBusy("connecting");
    setError(null);
    if (!hasEthereum()) {
      setBusy(null);
      setShowInstallHelp(true);
      return;
    }
    try {
      const ethereum = (window as unknown as { ethereum: EIP1193Provider }).ethereum;
      const accounts = (await withTimeout(
        ethereum.request({ method: "eth_requestAccounts" }),
        60_000,
        "Your wallet is taking too long to connect. Make sure it is unlocked, then try again.",
      )) as string[];
      if (!accounts?.length) throw new Error("No accounts returned by the wallet.");
      const address = getAddress(accounts[0]);
      const chainId = Number(await ethereum.request({ method: "eth_chainId" }));
      setWallet({ address, chainId });
    } catch (e) {
      setError(humanizeError(e));
    } finally {
      setBusy(null);
    }
  }

  async function switchWalletToOrderChain() {
    if (!hasEthereum() || !wallet) return;
    setBusy("switching");
    setError(null);
    try {
      const ethereum = (window as unknown as { ethereum: EIP1193Provider }).ethereum;
      await ensureChain(ethereum, selectedChain.chain);
      const chainId = Number(await ethereum.request({ method: "eth_chainId" }));
      setWallet((w) => (w ? { ...w, chainId } : w));
    } catch (e) {
      setError(humanizeError(e));
    } finally {
      setBusy(null);
    }
  }

  async function payWithWallet() {
    if (!wallet || !walletMatchesChain || !order.receiver) return;
    setBusy("sending");
    setError(null);
    setTxHash(null);
    setLastConfirm(null);
    try {
      const ethereum = (window as unknown as { ethereum: EIP1193Provider }).ethereum;
      const walletClient = createWalletClient({ chain: selectedChain.chain, transport: custom(ethereum) });
      const [address] = await walletClient.getAddresses();
      const liveChainId = Number(await ethereum.request({ method: "eth_chainId" }));
      if (liveChainId !== selectedChain.chain.id) {
        setWallet({ address, chainId: liveChainId });
        throw new Error(`Your wallet switched networks. Switch back to ${selectedChain.label} before paying. No payment was sent.`);
      }
      setWallet({ address, chainId: liveChainId });
      // Hard cap on the wallet popup so a stuck wallet (e.g. one whose Arc RPC
      // is unreachable) can never leave the UI frozen on "Sending USDC…".
      const hash = await withTimeout(
        walletClient.writeContract({
          address: selectedChain.usdc,
          abi: ERC20_TRANSFER_ABI,
          functionName: "transfer",
          args: [order.receiver as `0x${string}`, parseUnits(order.usdTotal.toFixed(2), 6)],
          account: address,
        }),
        60_000,
        `Your wallet is taking too long to send the payment. If you already approved it, check ${selectedChain.explorer} before trying again.`,
      );
      setTxHash(hash);
      setBusy("confirming");

      // Mirror the payment into the local receipt journal immediately - the
      // server store is ephemeral, so the receipt & history must not depend on it.
      saveReceipt({
        id: order.id,
        createdAt: new Date().toISOString(),
        // Broadcast is not paid: the transfer can still fail on-chain.
        // Only the server confirmation may move this to paid/delivered.
        status: "pending_payment",
        service: order.service,
        countryCode: order.countryCode,
        providerId: order.providerId,
        providerShort: order.provider,
        providerName: order.providerName,
        recipientLabel: order.recipientLabel,
        recipient: order.recipient,
        amountLocal: order.amountLocal,
        currency: order.currency,
        usdTotal: order.usdTotal,
        txHash: hash,
        network: order.network,
        chainId: selectedChain.chain.id,
        simulated: isTestnet,
      });

      // No client-side receipt wait: the browser's link to a public RPC is the
      // most failure-prone hop (CORS, rate limits), and viem's default wait is
      // 180 seconds. The server verifies on-chain with multi-RPC failover.
      // Server-side on-chain verification + fulfillment (authoritative).
      const confirm = await confirmUsdcPayment({
        orderId: order.id,
        txHash: hash,
        chainId: selectedChain.chain.id,
        sender: address,
      });
      if (!confirm.ok) {
        // Broadcast-but-unconfirmed -> recovery panel with Check again (never pay
        // twice). Definitive failures (tx reverted, wrong receiver…) show as a
        // plain error instead, so re-paying is safe and immediate.
        if (confirm.retryable) {
          setLastConfirm({ orderId: order.id, txHash: hash, chainId: selectedChain.chain.id, sender: address });
        } else {
          // Definitive failure (e.g. the tx reverted on-chain) - reflect it.
          updateReceipt(order.id, { status: "failed" });
        }
        setBusy(null);
        setError(confirm.error);
        return;
      }
      updateReceipt(order.id, {
        // Mirror the authoritative server status - a confirmed payment can
        // still be processing or failed at the vendor.
        status:
          confirm.status === "delivered" || confirm.status === "failed" || confirm.status === "processing"
            ? confirm.status
            : "paid",
        token: confirm.token,
        message: confirm.message,
        simulated: confirm.simulated,
        network: order.network,
        chainId: selectedChain.chain.id,
      });
      setLastConfirm(null);
      router.push(`/success?orderId=${order.id}`);
    } catch (e) {
      setBusy(null);
      setError(humanizeError(e));
    }
  }

  /** Re-run server-side confirmation for a payment that was already broadcast. */
  async function retryConfirm() {
    if (!lastConfirm) return;
    setBusy("confirming");
    setError(null);
    try {
      const confirm = await confirmUsdcPayment(lastConfirm);
      if (!confirm.ok) throw new Error(confirm.error);
      updateReceipt(lastConfirm.orderId, {
        status:
          confirm.status === "delivered" || confirm.status === "failed" || confirm.status === "processing"
            ? confirm.status
            : "paid",
        token: confirm.token,
        message: confirm.message,
        simulated: confirm.simulated,
        network: order.network,
        chainId: selectedChain.chain.id,
      });
      setLastConfirm(null);
      router.push(`/success?orderId=${lastConfirm.orderId}`);
    } catch (e) {
      setBusy(null);
      setError(e instanceof Error ? e.message : "Couldn't confirm the payment yet.");
    }
  }

  async function payWithCircle() {
    setBusy("circle");
    setError(null);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentMethod: "circle", orderId: order.id }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBusy(null);
        setError(data.error ?? "Circle checkout is unavailable.");
        return;
      }
      window.location.assign(data.checkoutUrl);
    } catch {
      setBusy(null);
      setError("Network error. Please try again.");
    }
  }

  async function copyReceiver() {
    if (!order.receiver) return;
    try {
      await navigator.clipboard.writeText(order.receiver);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Copy failed. Long-press or select the address to copy it manually.");
    }
  }

  return (
    <div className="flex-1 bg-paper">
      <div className="mx-auto max-w-lg px-4 py-10 sm:py-14">
        {cancelled && (
          <div className="mb-6 flex items-start gap-3 bg-sun-50 px-4 py-3.5 text-sm text-sun-800 animate-fade-in">
            <svg viewBox="0 0 24 24" className="mt-0.5 size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8v4M12 16h.01" />
            </svg>
            Payment cancelled. No charge was made.
          </div>
        )}

        {/* Order summary */}
        <div className="animate-fade-up overflow-hidden border-2 border-ink-950 bg-surface">
          <div className="border-b-2 border-ink-950 bg-night px-7 py-6 text-white">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-white/60">
                Order {order.id}
              </p>
              <span className="flex flex-wrap justify-end gap-2">
                <span
                  className={
                    isTestnet
                      ? "border-2 border-ink-950 bg-sun-300 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-night"
                      : "border-2 border-ink-950 bg-emerald-700 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-white"
                  }
                >
                  {selectedChain.label}
                </span>
                <span className="border-2 border-ink-950 bg-surface px-3 py-1 text-[11px] font-bold text-ink-950">
                  Awaiting payment
                </span>
              </span>
            </div>
            <p className="mt-4 font-mono text-4xl font-bold tracking-tight text-white">
              {formatUsd(order.usdTotal)}
              <span className="ml-2 text-sm font-semibold text-white/60">
                {isTestnet ? "test USDC" : "USDC"}
              </span>
            </p>
            <p className="mt-1 text-sm capitalize text-white/60">
              {order.service} · {order.provider} · {order.recipientLabel} {order.recipient}
            </p>
          </div>
          <div className="flex items-center justify-between px-7 py-4 text-sm">
            <span className="text-ink-500">{order.provider} top-up</span>
            <span className="font-mono font-bold text-ink-900">
              {formatLocal(order.amountLocal, order.currency)}
            </span>
          </div>
        </div>

        {/* Wallet payment */}
        <div className="mt-6 border-2 border-ink-950 bg-surface p-6 sm:p-7">
          <div className="flex items-center justify-between">
            <h1 className="font-display text-xl font-bold text-ink-900">
              Pay with your wallet
            </h1>
            <span className="grid size-10 place-items-center border-2 border-ink-950 bg-brand-50 text-ink-950">
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
                <path d="M3 10h18" />
              </svg>
            </span>
          </div>

          {/* Locked order network */}
          <p className="mt-5 text-xs font-bold uppercase tracking-widest text-ink-400">
            Pay on
          </p>
          <div
            className={
              isTestnet
                ? "mt-2.5 border-2 border-ink-950 bg-sun-50 px-4 py-3"
                : "mt-2.5 border-2 border-ink-950 bg-brand-50 px-4 py-3"
            }
          >
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-sm font-extrabold text-ink-950">
                <span
                  aria-hidden="true"
                  className={
                    isTestnet
                      ? "size-2.5 rounded-full border border-ink-950 bg-sun-500"
                      : "size-2.5 rounded-full border border-ink-950 bg-emerald-400"
                  }
                />
                {selectedChain.label}
              </span>
              <span className="font-mono text-xs font-bold text-ink-500">
                Chain {selectedChain.chain.id}
              </span>
            </div>
            <p className="mt-1 text-xs font-semibold leading-relaxed text-ink-600">
              {isTestnet ? (
                <>
                  Arc Testnet order. Pay with test USDC. No real top-up will be delivered.{" "}
                  {selectedChain.faucetUrl && (
                    <a
                      href={selectedChain.faucetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-extrabold text-brand-700 underline underline-offset-2"
                    >
                      Get test USDC
                    </a>
                  )}
                </>
              ) : (
                "Real USDC. Real delivery after on-chain confirmation."
              )}
            </p>
          </div>

          {simulatedService && (
            <p className="mt-5 border-2 border-ink-950 bg-sun-50 px-4 py-3 text-xs font-semibold leading-relaxed text-sun-800">
              {SIMULATED_DELIVERY_NOTICE}
            </p>
          )}

          {!order.receiver && (
            <p className="mt-5 border-2 border-ink-950 bg-sun-50 px-4 py-3 text-xs font-semibold leading-relaxed text-sun-800">
              Payments are not configured for this order yet, so there is nowhere safe to send USDC. Please contact support - do not send payment to any other address.
            </p>
          )}

          {/* Connect / pay */}
          <div className="mt-6 space-y-3">
            {!wallet ? (
              <>
                <button
                  type="button"
                  onClick={() => void connect()}
                  disabled={busy === "connecting"}
                  className="btn-cta flex w-full items-center justify-center gap-2 border-2 border-ink-950 bg-night px-6 py-4 text-base font-bold text-white transition-all hover:-translate-y-0.5 hover:bg-ink-800 disabled:cursor-wait disabled:opacity-70"
                >
                  {busy === "connecting" ? <Spinner /> : null}
                  {busy === "connecting" ? "Waiting for your wallet…" : "Connect wallet"}
                </button>

                {showInstallHelp && (
                  <div className="bg-sun-50 p-4 text-sm text-sun-800 animate-fade-in">
                    <p className="font-bold">No wallet extension detected.</p>
                    <p className="mt-1 leading-relaxed">
                      Install a browser wallet to pay USDC on-chain, then click{" "}
                      <strong>Connect wallet</strong> again:
                    </p>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      {WALLET_INSTALLS.map((w) => (
                        <a
                          key={w.name}
                          href={w.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-2 bg-surface px-3 py-2.5 font-bold text-ink-700 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
                        >
                          <BrandMark logo={w.iconUrl} name={w.name} short={w.name} color={w.color} size={24} />
                          <span className="text-xs">{w.name}</span>
                        </a>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => void connect()}
                      disabled={busy === "connecting"}
                      className="mt-3 text-xs font-bold text-brand-700 hover:text-brand-600"
                    >
                      I&apos;ve installed a wallet. Try again
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="flex items-center justify-between border-2 border-ink-950 bg-ink-50 px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <span className="relative flex size-2.5">
                      <span className="absolute inline-flex size-2.5 rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex size-2.5 rounded-full bg-emerald-500" />
                    </span>
                    <span className="font-mono text-sm font-bold text-ink-900">{shortenAddress(wallet.address)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setWallet(null)}
                    className="text-xs font-bold text-ink-400 transition-colors hover:text-ink-600"
                  >
                    Disconnect
                  </button>
                </div>

                {!walletMatchesChain && (
                  <div className="border-2 border-ink-950 bg-sun-50 px-4 py-3 text-xs font-semibold leading-relaxed text-sun-800">
                    <p>
                      Your wallet is on another network. This order must be paid on{" "}
                      <strong>{selectedChain.label}</strong>.
                    </p>
                    <button
                      type="button"
                      onClick={() => void switchWalletToOrderChain()}
                      disabled={busy === "switching"}
                      className="mt-2 border-2 border-ink-950 bg-night px-4 py-2 text-xs font-extrabold text-white transition-all hover:-translate-y-0.5 disabled:cursor-wait disabled:opacity-70"
                    >
                      {busy === "switching" ? "Switching..." : `Switch wallet to ${selectedChain.label}`}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void payWithWallet()}
                  disabled={!ready}
                  className={cn(
                    "flex w-full items-center justify-center gap-2 rounded-md px-6 py-4 text-base font-bold transition-all duration-300",
                    ready
                      ? "btn-cta border-2 border-ink-950 bg-night text-white hover:-translate-y-0.5 active:translate-y-0"
                      : "cursor-not-allowed border-2 border-ink-950 bg-ink-100 text-ink-400",
                  )}
                >
                  {busy === "sending" || busy === "confirming" ? <Spinner /> : null}
                  {busy === "sending" && "Waiting for your approval…"}
                  {busy === "confirming" && "Confirming on-chain…"}
                  {!busy && !lastConfirm && simulatedService && "Not available yet"}
                  {!busy &&
                    !lastConfirm &&
                    !simulatedService &&
                    `Pay ${formatUsd(order.usdTotal)} ${isTestnet ? "test USDC" : "USDC"}`}
                  {!busy && lastConfirm && "Payment sent. Check again above"}
                </button>
              </>
            )}
          </div>

          {/* Status / tx link */}
          {txHash && (
            <a
              href={(confirmChain ?? selectedChain).explorerTx(txHash)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 flex items-center justify-between border-2 border-ink-950 bg-brand-50 px-4 py-3 text-sm animate-fade-in"
            >
              <span className="flex items-center gap-2 font-bold text-brand-800">
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                Transaction submitted
              </span>
              <span className="font-mono text-xs text-brand-700 hover:underline">
                View on {selectedChain.label} explorer
              </span>
            </a>
          )}

          {error && (
            <div role="alert" className="mt-4 border-2 border-ink-950 bg-red-50 px-4 py-3 text-sm font-bold text-red-600 animate-fade-in dark:bg-red-500/15 dark:text-red-400">
              {error}
            </div>
          )}

          {lastConfirm && (
            <div className="mt-4 border-2 border-ink-950 bg-sun-50 px-4 py-3.5 text-sm text-sun-800 animate-fade-in">
              <p className="flex items-center gap-2 font-bold text-sun-900">
                <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 8v4M12 16h.01" />
                </svg>
                Payment sent. Confirming…
              </p>
              <p className="mt-1.5 leading-relaxed">
                Your USDC transfer was broadcast, but on-chain confirmation is taking longer than
                usual. If it shows as successful on the explorer, tap <strong>Check again</strong>
                and we&apos;ll finish your top-up. If it failed on-chain, start a new payment instead.
                A failed transfer sends nothing.
              </p>
              {error && <p className="mt-2 text-xs font-semibold text-sun-900/80">{error}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void retryConfirm()}
                  disabled={busy === "confirming"}
                  className="inline-flex items-center gap-1.5 border-2 border-ink-950 bg-sun-600 px-4 py-2 text-xs font-extrabold text-white transition-all hover:-translate-y-0.5 hover:bg-sun-700 disabled:cursor-wait disabled:opacity-70 dark:text-night"
                >
                  {busy === "confirming" ? <Spinner /> : null}
                  {busy === "confirming" ? "Checking…" : "Check again"}
                </button>
                <a
                  href={confirmChain?.explorerTx(lastConfirm.txHash)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="border-2 border-ink-950 bg-surface px-4 py-2 text-xs font-bold text-ink-700 shadow-sm transition-colors hover:shadow-md"
                >
                  View on {confirmChain?.label ?? "Arc"} explorer ↗
                </a>
              </div>
            </div>
          )}

          {/* Receiver */}
          <div className="mt-5 border-2 border-ink-950 bg-ink-50/70 px-4 py-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-widest text-ink-500">
                Paying to (receiver)
              </p>
              <button
                type="button"
                onClick={() => void copyReceiver()}
                disabled={!order.receiver}
                className="text-xs font-bold text-brand-700 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {copied ? "Copied!" : "Copy"}
              </button>
            </div>
            <p className="mt-1 break-all font-mono text-xs font-semibold text-ink-700">{order.receiver}</p>
          </div>
        </div>

        {/* Alternatives */}
        <div className="mt-6 space-y-3">
          {circleConfigured && !isTestnet && !simulatedService && Boolean(order.receiver) && (
            <button
              type="button"
              onClick={() => void payWithCircle()}
              disabled={busy === "circle"}
              className="flex w-full items-center justify-center gap-2 border-2 border-ink-950 bg-surface px-6 py-3.5 text-sm font-bold text-ink-950 transition-all hover:-translate-y-0.5 disabled:cursor-wait disabled:opacity-70"
            >
              {busy === "circle" ? <Spinner /> : null}
              {busy === "circle" ? "Preparing Circle checkout…" : "Or pay with Circle (hosted checkout)"}
            </button>
          )}
        </div>

        <p className="mt-6 text-center text-xs font-bold text-ink-400">
            <svg viewBox="0 0 24 24" className="inline size-3.5 -mt-0.5 mr-1" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4" y="10" width="16" height="11" rx="2" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3" />
            </svg>
            {isTestnet
              ? "Testnet payment confirmed on-chain before the receipt is issued."
              : "Payment confirmed on-chain before your top-up is delivered."}
          </p>
      </div>
    </div>
  );
}

function Spinner() {
  return (
    <svg viewBox="0 0 24 24" className="size-5 animate-spin" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
      <path d="M12 2a10 10 0 0 1 10 10" />
    </svg>
  );
}
