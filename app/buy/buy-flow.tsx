"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  COUNTRIES,
  SERVICES,
  SIMULATED_DELIVERY_NOTICE,
  getCountry,
  findBundle,
  routeStatus,
  type DeliveryReport,
  type ServiceId,
} from "@/lib/catalog";
import {
  FX_SPREAD,
  effectiveRate,
  platformFee,
  round2,
  formatLocal,
  formatUsd,
  toUsd,
} from "@/lib/fx";
import { cn, isValidPhone, isValidMeter, normalizeRecipient } from "@/lib/utils";
import { BrandMark } from "@/components/BrandMark";
import { ServiceIcon } from "@/components/ui/ServiceIcon";
import { CountryFlag } from "@/components/ui/CountryFlag";
import { saveReceipt, updateReceipt } from "@/lib/receipt-journal";
import { getUsdcChain, parseArcNetwork } from "@/lib/chains";
import { NetworkToggle, useNetworkMode } from "@/components/NetworkMode";
import {
  confirmUsdcPayment,
  connectWith,
  ensureChain,
  getDetectedWallets,
  getInjectedProvider,
  humanizeWalletError,
  NO_WALLETS,
  onWalletsChange,
  sendUsdcPayment,
  WALLET_INSTALLS,
  type DetectedWallet,
} from "@/lib/web3";

function initialService(params: URLSearchParams): ServiceId {
  const s = params.get("service");
  return SERVICES.some((x) => x.id === s) ? (s as ServiceId) : "airtime";
}

function initialCountry(params: URLSearchParams): string {
  const c = params.get("country")?.toUpperCase();
  return c && getCountry(c) ? c : "NG";
}

export function BuyFlow({
  paymentsEnabled: mainnetPaymentsEnabled,
  testnetPaymentsEnabled,
  delivery,
}: {
  paymentsEnabled: boolean;
  testnetPaymentsEnabled: boolean;
  delivery: DeliveryReport;
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const {
    network,
    chain: payChain,
    isTestnet,
    setNetwork,
    setPaymentLocked,
  } = useNetworkMode();
  const paymentsEnabled = isTestnet ? testnetPaymentsEnabled : mainnetPaymentsEnabled;
  const cancelled = searchParams.get("cancelled") === "1";

  // A shared testnet link can land here through client-side navigation, after
  // the provider has already mounted. Honour its network parameter.
  useEffect(() => {
    const linkedNetwork = parseArcNetwork(searchParams.get("network"));
    if (linkedNetwork && linkedNetwork !== network) setNetwork(linkedNetwork);
  }, [network, searchParams, setNetwork]);

  // Deep links like /buy?service=data&country=gh preselect the form.
  const [service, setService] = useState<ServiceId>(() => initialService(searchParams));
  const [countryCode, setCountryCode] = useState(() => initialCountry(searchParams));
  const [providerId, setProviderId] = useState<string>(() => {
    const c = getCountry(initialCountry(searchParams))!;
    return initialService(searchParams) === "electricity" ? c.distributors[0].id : c.networks[0].id;
  });
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [quick, setQuick] = useState<number | undefined>();
  const [bundleId, setBundleId] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [payStage, setPayStage] = useState<string | null>(null);
  // Set once the wallet has broadcast a USDC transfer that the server hasn't
  // confirmed yet - powers the "payment sent, still confirming" recovery UI.
  const [txRef, setTxRef] = useState<{
    orderId: string;
    txHash: string;
    chainId: number;
    sender: string;
  } | null>(null);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const walletModalRef = useRef<HTMLDivElement | null>(null);
  const walletReturnFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!walletModalOpen) return;
    walletReturnFocus.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const first = walletModalRef.current?.querySelector<HTMLButtonElement>("button");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWalletModalOpen(false);
      if (e.key !== "Tab" || !walletModalRef.current) return;
      const focusables = Array.from(
        walletModalRef.current.querySelectorAll<HTMLButtonElement>("button:not([disabled])"),
      );
      if (!focusables.length) return;
      const firstEl = focusables[0];
      const lastEl = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
      walletReturnFocus.current?.focus?.();
    };
  }, [walletModalOpen]);
  const [walletHelp, setWalletHelp] = useState(false);

  // Once a payment starts, the mode cannot change under the order.
  useEffect(() => {
    setPaymentLocked(loading || Boolean(txRef));
    return () => setPaymentLocked(false);
  }, [loading, setPaymentLocked, txRef]);

  // Live FX rates - the same numbers /api/checkout charges at, so the summary
  // shown here can never drift from the price the server computes.
  const [rates, setRates] = useState<Record<string, number> | null>(null);
  const [ratesError, setRatesError] = useState(false);

  const loadRates = useCallback(async () => {
    try {
      const r = await fetch("/api/fx-rates");
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.rates) {
        setRatesError(true);
        return;
      }
      setRatesError(false);
      setRates(data.rates);
    } catch {
      setRatesError(true);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    const refresh = window.setInterval(() => {
      if (alive) void loadRates();
    }, 60_000);
    fetch("/api/fx-rates")
      .then(async (r) => ({ ok: r.ok, data: await r.json().catch(() => ({})) }))
      .then(({ ok, data }) => {
        if (!alive) return;
        if (!ok || !data.rates) {
          setRatesError(true);
          return;
        }
        setRates(data.rates);
      })
      .catch(() => {
        if (alive) setRatesError(true);
      });
    return () => {
      alive = false;
      window.clearInterval(refresh);
    };
  }, [loadRates]);

  // EIP-6963 wallet discovery - re-renders when a wallet extension announces itself.
  const wallets = useSyncExternalStore(onWalletsChange, getDetectedWallets, () => NO_WALLETS);

  // The selected Arc mode comes from the global toggle. Payments are refused
  // server-side when no receiver is configured for that mode; the matching
  // enabled flag mirrors that here.
  const country = useMemo(() => getCountry(countryCode)!, [countryCode]);
  const providers = useMemo(
    () => (service === "electricity" ? country.distributors : country.networks),
    [service, country],
  );
  const provider = useMemo(
    () => providers.find((p) => p.id === providerId) ?? providers[0],
    [providers, providerId],
  );

  const bundle = useMemo(
    () => (service === "data" ? findBundle(country, providerId, bundleId ?? "") : undefined),
    [service, country, providerId, bundleId],
  );

  const recipientValid =
    service === "electricity"
      ? isValidMeter(recipient)
      : isValidPhone(country.phonePrefix, recipient, country.phoneDigits);

  const amountLocal =
    service === "data" ? bundle?.price ?? NaN : Number(amount);

  const amountValid =
    service === "data"
      ? Boolean(bundle)
      : Number.isFinite(amountLocal) &&
        (service === "airtime"
          ? amountLocal >= country.minAirtime && amountLocal <= country.maxAirtime
          : amountLocal >= country.minElectricity && amountLocal <= country.maxElectricity);

  /**
   * The order quote: null until live rates load, and null when this currency
   * can't be priced. Nothing downstream may charge without it, so a currency
   * we can't price shows no total instead of a plausible-looking guess.
   */
  const quote = useMemo(() => {
    // No total for an invalid amount: quoting $0.05 (the fee floor) for an
    // empty or out-of-range form reads as a real price.
    if (!rates || !Number.isFinite(amountLocal) || !amountValid) return null;
    const subtotal = toUsd(amountLocal, country.currency, rates);
    if (subtotal === null) return null;
    const fee = platformFee(subtotal);
    return { subtotal, fee, total: round2(subtotal + fee) };
  }, [rates, amountLocal, amountValid, country.currency]);

  const simulatedService =
    !isTestnet && routeStatus(delivery, service, country.code) === "simulated";

  const ready =
    recipientValid &&
    amountValid &&
    Boolean(provider) &&
    quote !== null &&
    paymentsEnabled &&
    !simulatedService;

  const step = ready ? 3 : recipientValid && amountValid ? 2 : 1;

  function selectCountry(code: string) {
    setCountryCode(code);
    const c = getCountry(code)!;
    setProviderId(service === "electricity" ? c.distributors[0].id : c.networks[0].id);
    setBundleId(undefined);
    setRecipient("");
    // Amounts are in local currency - carrying NGN 1000 into Ghana as
    // GHS 1000 would silently reprice the order by ~100x.
    setAmount("");
    setQuick(undefined);
  }

  function selectService(s: ServiceId) {
    setService(s);
    setBundleId(undefined);
    setProviderId(
      s === "electricity" ? country.distributors[0].id : country.networks[0].id,
    );
    // A phone number must never carry over as a meter number (or the
    // other way round) - clear both fields on a service switch.
    setRecipient("");
    setAmount("");
    setQuick(undefined);
  }

  function pickQuick(v: number) {
    setQuick(v);
    setAmount(String(v));
  }

  /** Click handler - the wallet popup fires immediately, then payment completes inline. */
  async function handlePay() {
    if (!ready || !quote) return;
    setError(null);
    setWalletHelp(false);
    // Several wallets installed? Let the user pick one - the modal opens
    // synchronously on this click, so there's no popup-blocker delay.
    if (getDetectedWallets().length > 1) {
      setLoading(false);
      setPayStage(null);
      setWalletModalOpen(true);
      return;
    }
    await runWalletPayment();
  }

  async function runWalletPayment(chosen?: DetectedWallet) {
    if (!quote) return;
    setLoading(true);
    setPayStage("Connecting your wallet…");
    setError(null);
    try {
      // 1) Wallet popup immediately - before any network request.
      const eth = chosen?.provider ?? getDetectedWallets()[0]?.provider ?? getInjectedProvider();
      if (!eth) {
        setLoading(false);
        setPayStage(null);
        setWalletHelp(true);
        return;
      }
      const conn = await connectWith(eth);

      // 2) Make sure we're on Arc (adds the chain to the wallet if needed).
      setPayStage(`Switching to ${payChain.label}…`);
      await ensureChain(eth, payChain.chain);

      // 3) Create the order server-side.
      setPayStage("Creating your order…");
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          network,
          service,
          countryCode,
          providerId: provider!.id,
          recipient,
          amount: service === "data" ? undefined : amountLocal,
          bundleId: service === "data" ? bundleId : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Something went wrong. Please try again.");
      }
      if (data.network !== network || data.chainId !== payChain.chain.id) {
        throw new Error(
          "The order was created on a different Arc network. No payment was sent. Refresh and try again.",
        );
      }
      // Pay the server-priced total, never a stale client quote. If the
      // price moved while the form sat open, stop before money moves.
      const serverTotal = Number(data.usdTotal);
      if (!Number.isFinite(serverTotal) || serverTotal <= 0) {
        throw new Error("The order total could not be confirmed. No payment was sent. Refresh and try again.");
      }
      if (Math.abs(serverTotal - quote.total) > 0.01) {
        void loadRates();
        throw new Error(
          `The price changed to $${serverTotal.toFixed(2)} while you were checking out. No payment was sent. Review the new total and pay again.`,
        );
      }
      const payTotal = serverTotal;
      const paySubtotal = Number(data.usdSubtotal) || quote.subtotal;
      const payFee = Number(data.fee) || quote.fee;

      // 4) Send the exact USDC amount on-chain.
      setPayStage("Sending USDC…");
      const { txHash } = await sendUsdcPayment({
        provider: eth,
        chain: payChain.chain,
        token: payChain.usdc,
        to: data.receiver,
        amountUsd: payTotal,
        address: conn.address,
      });

      // Mirror the payment into the local receipt journal immediately - the
      // server store is ephemeral, so the receipt & history must not depend on it.
      saveReceipt({
        id: data.orderId,
        createdAt: new Date().toISOString(),
        // Broadcast is not paid: the transfer can still fail on-chain.
        // Only the server confirmation may move this to paid/delivered.
        status: "pending_payment",
        service,
        countryCode,
        providerId: provider!.id,
        providerShort: provider!.short,
        providerName: provider!.name,
        recipientLabel: service === "electricity" ? "Meter no." : "Phone",
        recipient,
        amountLocal,
        currency: country.currency,
        usdTotal: payTotal,
        bundle: bundle ? { size: bundle.size, validity: bundle.validity } : undefined,
        txHash,
        network,
        chainId: payChain.chain.id,
        simulated: isTestnet,
      });

      // 5) Server-side on-chain verification + fulfillment (authoritative). The
      // order payload lets the server rebuild the order if its ephemeral store
      // lost it (serverless instances don't share the file-backed store).
      setPayStage("Confirming on-chain…");
      const confirm = await confirmUsdcPayment({
        orderId: data.orderId,
        txHash,
        chainId: payChain.chain.id,
        sender: conn.address,
        order: {
          id: data.orderId,
          createdAt: new Date().toISOString(),
          service,
          countryCode,
          providerId: provider!.id,
          providerShort: provider!.short,
          providerName: provider!.name,
          recipientLabel: service === "electricity" ? "Meter no." : "Phone",
          recipient: normalizeRecipient(service, country.phonePrefix, recipient),
          amountLocal,
          currency: country.currency,
          usdSubtotal: paySubtotal,
          fee: payFee,
          usdTotal: payTotal,
          bundle: bundle ? { size: bundle.size, validity: bundle.validity } : undefined,
          bundleId: service === "data" ? bundleId : undefined,
          network,
          chainId: payChain.chain.id,
        },
      });
      if (!confirm.ok) {
        // Broadcast-but-unconfirmed -> recovery panel with Check again (never pay
        // twice). Definitive failures (tx reverted, wrong receiver…) show as a
        // plain error instead, so re-paying is safe and immediate.
        if (confirm.retryable) {
          setTxRef({ orderId: data.orderId, txHash, chainId: payChain.chain.id, sender: conn.address });
        } else {
          // Definitive failure (e.g. the tx reverted on-chain) - reflect it.
          updateReceipt(data.orderId, { status: "failed" });
        }
        setError(confirm.error);
        setLoading(false);
        setPayStage(null);
        return;
      }
      updateReceipt(data.orderId, {
        // Mirror the authoritative server status - a confirmed payment can
        // still be processing or failed at the vendor.
        status:
          confirm.status === "delivered" || confirm.status === "failed" || confirm.status === "processing"
            ? confirm.status
            : "paid",
        token: confirm.token,
        message: confirm.message,
        simulated: confirm.simulated,
        network,
        chainId: payChain.chain.id,
      });
      setTxRef(null);
      router.push(`/success?orderId=${data.orderId}`);
    } catch (e) {
      setError(humanizeWalletError(e));
      setLoading(false);
      setPayStage(null);
    }
  }

  /** Re-run server-side confirmation for a payment that was already broadcast. */
  async function retryConfirm() {
    if (!txRef) return;
    setLoading(true);
    setPayStage("Confirming on-chain…");
    setError(null);
    try {
      const confirm = await confirmUsdcPayment(txRef);
      if (!confirm.ok) throw new Error(confirm.error);
      updateReceipt(txRef.orderId, {
        status:
          confirm.status === "delivered" || confirm.status === "failed" || confirm.status === "processing"
            ? confirm.status
            : "paid",
        token: confirm.token,
        message: confirm.message,
        simulated: confirm.simulated,
        network: getUsdcChain(txRef.chainId)?.network ?? network,
        chainId: txRef.chainId,
      });
      setTxRef(null);
      router.push(`/success?orderId=${txRef.orderId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't confirm the payment yet.");
      setLoading(false);
      setPayStage(null);
    }
  }

  const phonePlaceholder =
    country.code === "NG" ? "801 234 5678" : country.code === "GH" ? "24 123 4567" : country.code === "KE" ? "712 345 678" : "82 123 4567";

  return (
    <div className="relative bg-paper">
      {/* Liquid blobs clipped to the page - keeps the sticky summary working */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <span
          className="liquid-blob"
          style={{ background: "radial-gradient(circle, rgba(47,107,255,0.8), rgba(47,107,255,0.15))", width: 380, height: 380, left: -130, top: 120, opacity: 0.22 }}
        />
        <span
          className="liquid-blob"
          style={{ background: "radial-gradient(circle, rgba(255,93,143,0.75), rgba(255,93,143,0.14))", width: 340, height: 340, right: -120, top: "40%", opacity: 0.2, animationDelay: "9s" }}
        />
      </div>
      <div className="relative mx-auto max-w-6xl px-4 py-10 pb-28 sm:px-6 sm:py-14 lg:pb-14">
        <div className="animate-fade-up">
          <p className="text-sm font-bold uppercase tracking-widest text-brand-600">
            {isTestnet ? "Arc Testnet" : "Buy top-up"}
          </p>
          <h1 className="mt-2 font-display text-h2 font-semibold text-ink-900">
            {isTestnet ? "Try the full flow, free" : "What are we topping up?"}
          </h1>
          <p className="mt-2 text-ink-500">
            {isTestnet
              ? "Pick a service and pay with test USDC on Arc Testnet. No real top-up is sent."
              : "Pick a service, enter the details, pay in USDC and it lands in seconds."}
          </p>
        </div>

        {cancelled && (
          <div className="mt-6 flex items-start gap-3 border-2 border-ink-950 bg-sun-50 px-4 py-3.5 text-sm text-sun-800 animate-fade-in">
            <svg viewBox="0 0 24 24" className="mt-0.5 size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8v4M12 16h.01" />
            </svg>
            Payment cancelled. No charge was made and your order is still waiting.
          </div>
        )}

        {/* Stepper */}
        <ol className="mt-8 flex items-center gap-2 sm:gap-3">
          {[
            { n: 1, label: "Service" },
            { n: 2, label: "Details" },
            { n: 3, label: "Pay" },
          ].map((s, i) => (
            <li key={s.n} className="flex items-center gap-2 sm:gap-3">
              <span
                className={cn(
                  "grid size-8 place-items-center text-xs font-extrabold transition-all duration-300",
                    step >= s.n
                      ? "btn-cta border-2 border-ink-950 bg-night text-[#e6ed0a] shadow-hard-sm"
                      : "border-2 border-ink-950 bg-ink-100 text-ink-400",
                )}
              >
                {step > s.n ? <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg> : s.n}
              </span>
              <span
                className={cn(
                  "hidden text-sm font-bold sm:block",
                  step >= s.n ? "text-ink-950" : "text-ink-400",
                )}
              >
                {s.label}
              </span>
              {i < 2 && <span className={cn("h-px w-8 sm:w-14", step > s.n ? "bg-brand-500" : "bg-ink-200")} />}
            </li>
          ))}
        </ol>

        <div className="mt-10 grid gap-10 lg:grid-cols-[1.5fr_1fr]">
          {/* Form */}
          <div className="space-y-10">
            {/* Service */}
            <section>
              <SectionTitle n={1} title="Choose a service" done />
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {SERVICES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => selectService(s.id)}
                    aria-pressed={service === s.id}
                    className={cn(
                      "relative flex items-center gap-3 p-4 text-left transition-all duration-200 hover:-translate-y-0.5",
                      service === s.id ? "glass-strong" : "glass",
                    )}
                  >
                    {service === s.id && <SelectedCheck />}
                    <span
                      className={cn(
                        "grid size-11 shrink-0 place-items-center text-ink-950 transition-all duration-300",
                        service === s.id ? "bg-brand-50 border-2 border-ink-950" : "bg-ink-100 border-2 border-ink-950",
                      )}
                    >
                      <ServiceIcon id={s.id} className="size-6" />
                    </span>
                    <span>
                      <span className="block text-sm font-extrabold text-ink-900">{s.label}</span>
                      <span className="block text-xs text-ink-400">{s.tagline}</span>
                      {(isTestnet || routeStatus(delivery, s.id, country.code) === "simulated") && (
                        <span className="mt-1 inline-block border border-ink-950 bg-sun-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sun-800">
                          {isTestnet ? "Testnet delivery" : "Simulated delivery"}
                        </span>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </section>

            {/* Country */}
            <section>
              <SectionTitle n={2} title="Choose a country" done />
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {COUNTRIES.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => selectCountry(c.code)}
                    aria-pressed={countryCode === c.code}
                    className={cn(
                      "relative p-4 text-center transition-all duration-200 hover:-translate-y-0.5",
                      countryCode === c.code ? "glass-strong" : "glass",
                    )}
                  >
                    {countryCode === c.code && <SelectedCheck />}
                    <span className="mx-auto block w-fit origin-center transition-transform duration-300 group-hover:scale-110">
                      <CountryFlag country={c} className="h-9 w-12 border-2 border-ink-950" />
                    </span>
                    <span className="mt-1.5 block text-sm font-extrabold text-ink-900">{c.name}</span>
                    <span className="block text-xs font-bold text-ink-500">{c.currency}</span>
                  </button>
                ))}
              </div>
            </section>

            {/* Provider */}
            <section>
              <SectionTitle
                n={3}
                title={service === "electricity" ? "Choose your power utility" : "Choose your network"}
                done={Boolean(provider)}
              />
              <div className="mt-4 flex flex-wrap gap-2.5">
                {providers.map((p) => {
                  const active = provider?.id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setProviderId(p.id)}
                      aria-pressed={active}
                      className={cn(
                        "flex items-center gap-2 py-2.5 pl-3.5 pr-5 text-sm font-bold text-ink-700 transition-all duration-200",
                        active ? "glass-strong text-ink-950" : "glass",
                      )}
                    >
                      <BrandMark logo={p.logo} name={p.name} short={p.short} color={p.color} size={28} />
                      {active && <CheckMark className="text-ink-950" />}
                      {p.short}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Recipient */}
            <section>
              <SectionTitle n={4} title={service === "electricity" ? "Meter number" : "Phone number"} done={recipientValid} />
              <div className="mt-4">
                <div
                  className={cn(
                    "flex items-stretch overflow-hidden bg-surface shadow-sm transition-all duration-200",
                    recipientValid
                      ? "ring-2 ring-brand-400 shadow-md"
                      : recipient
                        ? "ring-2 ring-red-500"
                        : "focus-within:ring-2 focus-within:ring-brand-400 focus-within:shadow-md",
                  )}
                >
                  {service !== "electricity" && (
                    <span className="flex items-center gap-1.5 bg-ink-50 px-4 font-mono text-sm font-bold text-ink-600">
                      {country.phonePrefix}
                    </span>
                  )}
                  <input
                    type="text"
                    inputMode={service === "electricity" ? "numeric" : "tel"}
                    autoComplete={service === "electricity" ? "off" : "tel-national"}
                    aria-label={service === "electricity" ? "Meter number" : "Phone number"}
                    aria-invalid={recipient.length > 0 && !recipientValid}
                    aria-describedby={recipient && !recipientValid ? "recipient-error" : undefined}
                    value={recipient}
                    onChange={(e) => setRecipient(e.target.value)}
                    placeholder={service === "electricity" ? "e.g. 46230198765" : phonePlaceholder}
                    className="w-full bg-transparent px-4 py-3.5 text-base font-semibold text-ink-900 outline-none placeholder:text-ink-300"
                  />
                  <span className="flex items-center px-4">
                    {recipientValid ? (
                      <svg viewBox="0 0 24 24" className="size-5 text-brand-500" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    ) : recipient ? (
                      <svg viewBox="0 0 24 24" className="size-5 text-red-500 dark:text-red-400" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 8v4M12 16h.01" />
                      </svg>
                    ) : null}
                  </span>
                </div>
                {recipient && !recipientValid && (
                  <p id="recipient-error" role="alert" className="mt-2 text-xs font-semibold text-red-500 dark:text-red-400">
                    {service === "electricity"
                      ? "Enter a valid meter number (6-20 digits)."
                      : `Enter a valid ${country.name} number with ${country.phoneDigits} digits after ${country.phonePrefix}, e.g. ${phonePlaceholder}.`}
                  </p>
                )}
              </div>
            </section>

            {/* Amount / Bundle */}
            <section>
              <SectionTitle n={5} title={service === "data" ? "Pick a bundle" : "Amount"} done={amountValid} />
              {service === "data" ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {(country.bundles[providerId] ?? []).map((b) => {
                    const active = bundleId === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setBundleId(b.id)}
                        aria-pressed={active}
                        className={cn(
                          "relative flex items-center justify-between p-4 text-left transition-all duration-200 hover:-translate-y-0.5",
                          active ? "glass-strong" : "glass",
                        )}
                      >
                        {active && <SelectedCheck />}
                        <span>
                          <span className="block text-base font-extrabold text-ink-900">{b.size}</span>
                          <span className="block text-xs text-ink-400">{b.validity}</span>
                        </span>
                        <span className="pr-1 font-mono text-sm font-bold text-brand-700">
                          {formatLocal(b.price, country.currency)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-4">
                  <div className="flex flex-wrap gap-2.5">
                    {(service === "airtime" ? country.quickAirtime : country.quickElectricity).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => pickQuick(v)}
                        aria-pressed={quick === v}
                        className={cn(
                          "inline-flex items-center gap-1.5 px-4 py-2 font-mono text-sm font-bold shadow-sm transition-all duration-200",
                          quick === v
                            ? "bg-paper text-ink-950 border-2 border-ink-950 shadow-hard"
                            : "border-2 border-ink-950 bg-surface text-ink-600 shadow-hard-sm hover:shadow-hard",
                        )}
                      >
                        {quick === v && <CheckMark className="text-ink-950" />}
                        {formatLocal(v, country.currency)}
                      </button>
                    ))}
                  </div>
                  <div className="mt-3 flex items-center gap-3">
                    <span className="font-mono text-lg font-bold text-ink-900">{country.currencySymbol}</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      aria-label="Custom amount"
                      aria-invalid={amount.length > 0 && !amountValid}
                      aria-describedby={amount.length > 0 && !amountValid ? "amount-error" : undefined}
                      value={amount}
                      onChange={(e) => {
                        setAmount(e.target.value);
                        setQuick(undefined);
                      }}
                      placeholder="Custom amount"
                      className="w-full max-w-xs bg-surface px-4 py-3 text-base font-bold text-ink-900 shadow-sm outline-none transition-all placeholder:font-semibold placeholder:text-ink-300 focus:ring-2 focus:ring-brand-400 focus:shadow-md"
                    />
                  </div>
                  <p className="mt-2 text-xs font-medium text-ink-500">
                    {service === "airtime"
                      ? `Between ${formatLocal(country.minAirtime, country.currency)} and ${formatLocal(country.maxAirtime, country.currency)}`
                      : `Between ${formatLocal(country.minElectricity, country.currency)} and ${formatLocal(country.maxElectricity, country.currency)}`}
                  </p>
                  {!Number.isFinite(amountLocal) && amount.length > 0 && (
                    <p id="amount-error" role="alert" className="mt-2 text-xs font-semibold text-red-500 dark:text-red-400">Enter a valid amount.</p>
                  )}
                  {Number.isFinite(amountLocal) && amount.length > 0 && !amountValid && (
                    <p id="amount-error" role="alert" className="mt-2 text-xs font-semibold text-red-500 dark:text-red-400">
                      {service === "airtime"
                        ? `Range: ${formatLocal(country.minAirtime, country.currency)} - ${formatLocal(country.maxAirtime, country.currency)}`
                        : `Range: ${formatLocal(country.minElectricity, country.currency)} - ${formatLocal(country.maxElectricity, country.currency)}`}
                    </p>
                  )}
                </div>
              )}
            </section>
          </div>

          {/* Summary */}
          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="glass-strong p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-bold uppercase tracking-widest text-ink-400">Order summary</h2>
                <span
                  className={
                    isTestnet
                      ? "border-2 border-ink-950 bg-sun-300 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-night"
                      : "border-2 border-ink-950 bg-emerald-700 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-white shadow-hard-sm"
                  }
                >
                  {isTestnet ? "Testnet" : "Live"}
                </span>
              </div>
              <p className="mb-2 mt-4 text-xs font-extrabold uppercase tracking-widest text-ink-500">
                Arc network
              </p>
              <NetworkToggle variant="full" />
              {isTestnet && (
                <p className="mt-3 border-2 border-ink-950 bg-sun-50 px-3 py-2.5 text-xs font-semibold leading-relaxed text-sun-800">
                  Arc Testnet: pay with test USDC and get your receipt. No real
                  airtime, data or electricity will be delivered.{" "}
                  {payChain.faucetUrl && (
                    <a
                      href={payChain.faucetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-extrabold underline underline-offset-2"
                    >
                      Get test USDC
                    </a>
                  )}
                </p>
              )}

              <div className="mt-4 space-y-3 text-sm">
                <Row label="Network" value={payChain.label} />
                <Row
                  label="Service"
                  icon={<ServiceIcon id={service} className="size-4" />}
                  value={SERVICES.find((s) => s.id === service)!.label}
                />
                <Row
                  label="Country"
                  icon={<CountryFlag country={country} className="h-4 w-6" />}
                  value={country.name}
                />
                {provider && <Row label="Provider" value={provider.short} />}
                {recipient.length > 0 && (
                  <Row
                    label={service === "electricity" ? "Meter" : "Phone"}
                    value={normalizeRecipient(service, country.phonePrefix, recipient)}
                    mono
                  />
                )}
                {bundle && <Row label="Bundle" value={`${bundle.size} · ${bundle.validity}`} />}
                {Number.isFinite(amountLocal) && amountValid && (
                  <Row
                    label="Amount"
                    value={formatLocal(amountLocal, country.currency)}
                    mono
                    strong
                  />
                )}
              </div>

              <div className="mt-5 space-y-2 pt-4 text-sm">
                <Row label="Subtotal" value={quote ? formatUsd(quote.subtotal) : "-"} mono />
                <Row label="Platform fee (1.5%)" value={quote ? formatUsd(quote.fee) : "-"} mono />
                <div className="flex items-center justify-between pt-2">
                  <span className="font-display text-lg font-bold text-ink-900">Total</span>
                  <span className="font-mono text-xl font-extrabold text-brand-700">
                    {quote ? formatUsd(quote.total) : "-"}
                  </span>
                </div>
                <p className="pt-1 text-xs font-medium leading-relaxed text-ink-500">
                  {rates ? (
                    <>
                      {isTestnet ? "Charged in test USDC" : "Charged in USDC"} · live rate 1 USD ≈{" "}
                      <span className="font-mono font-bold text-ink-600">
                        {effectiveRate(rates[country.currency] ?? 0).toLocaleString("en-US", {
                          maximumFractionDigits: country.currency === "NGN" ? 0 : 2,
                        })}{" "}
                        {country.currency}
                      </span>{" "}
                      (mid-market + {(FX_SPREAD * 100).toFixed(0)}%)
                    </>
                  ) : ratesError ? (
                    <>
                      Live exchange rates are unavailable right now, so we can&apos;t quote a price.{" "}
                      <button
                        type="button"
                        onClick={() => void loadRates()}
                        className="font-bold text-brand-700 underline underline-offset-2 hover:text-brand-600"
                      >
                        Retry rates
                      </button>
                    </>
                  ) : (
                    "Loading the live exchange rate…"
                  )}
                </p>
              </div>

              {txRef && (
                <div className="mt-4 border-2 border-ink-950 bg-sun-50 px-4 py-3.5 text-sm text-sun-800 animate-fade-in">
                  <p className="flex items-center gap-2 font-bold text-sun-900">
                    <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 8v4M12 16h.01" />
                    </svg>
                    Payment sent. Confirming…
                  </p>
                  <p className="mt-1.5 leading-relaxed">
                    Your USDC transfer was broadcast, but we haven&apos;t confirmed it on-chain yet. If
                    it shows as successful on the explorer, tap <strong>Check again</strong> and
                    we&apos;ll finish your top-up. If it failed on-chain, start a new payment instead.
                    A failed transfer sends nothing.
                  </p>
                  {error && <p className="mt-2 text-xs font-semibold text-sun-900/80">{error}</p>}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void retryConfirm()}
                      disabled={loading}
                      className="inline-flex items-center gap-1.5 bg-sun-600 px-4 py-2 text-xs font-extrabold text-white transition-all hover:-translate-y-0.5 hover:bg-sun-700 disabled:cursor-wait disabled:opacity-70 dark:text-night"
                    >
                      {loading ? <Spinner /> : null}
                      {loading ? "Checking…" : "Check again"}
                    </button>
                    <a
                      href={(getUsdcChain(txRef.chainId) ?? payChain).explorerTx(txRef.txHash)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="bg-surface px-4 py-2 text-xs font-bold text-ink-700 shadow-sm transition-colors hover:shadow-md"
                    >
                      View on ArcScan ↗
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setTxRef(null);
                        setError(null);
                      }}
                      className="px-2 py-2 text-xs font-bold text-ink-500 underline-offset-2 transition-colors hover:text-ink-700 hover:underline"
                    >
                      New payment instead
                    </button>
                  </div>
                </div>
              )}

              {error && !txRef && (
                <div className="mt-4 border-2 border-ink-950 bg-red-50 px-4 py-3 text-sm font-bold text-red-600 animate-fade-in dark:bg-red-500/15 dark:text-red-400">
                  {error}
                </div>
              )}

              {walletHelp && (
                <div className="mt-4 border-2 border-ink-950 bg-sun-50 px-4 py-3 text-xs leading-relaxed text-sun-800 animate-fade-in">
                  <p className="font-bold">No wallet extension detected.</p>
                  <p className="mt-1">
                    Install a browser wallet to pay USDC on-chain, then click pay again:
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {WALLET_INSTALLS.map((w) => (
                      <a
                        key={w.name}
                        href={w.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 bg-surface px-3 py-1.5 font-bold text-ink-700 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
                      >
                        <BrandMark logo={w.iconUrl} name={w.name} short={w.name} color={w.color} size={22} />
                        <span className="text-xs font-bold">{w.name}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {!paymentsEnabled && (
                <div className="mt-4 border-2 border-ink-950 bg-red-50 px-4 py-3 text-sm font-semibold leading-relaxed text-red-700 animate-fade-in dark:bg-red-500/15 dark:text-red-400">
                  <p className="font-bold">Payments are temporarily unavailable.</p>
                  <p className="mt-1">
                    We can&apos;t take USDC on {payChain.label} at the moment, so checkout is
                    disabled. Please try again later.
                  </p>
                </div>
              )}

              {simulatedService && paymentsEnabled && (
                <p className="mt-4 border-2 border-ink-950 bg-sun-50 px-4 py-3 text-xs font-semibold leading-relaxed text-sun-800">
                  {SIMULATED_DELIVERY_NOTICE}
                </p>
              )}

              <button
                type="button"
                disabled={!ready || loading || Boolean(txRef)}
                onClick={handlePay}
                className={cn(
                  "mt-5 flex w-full items-center justify-center gap-2 px-6 py-4 text-base font-extrabold transition-all duration-300",
                  ready && !loading && !txRef
                    ? "btn-cta border-2 border-ink-950 bg-night text-white hover:-translate-y-0.5 hover:bg-ink-800 active:translate-y-0"
                    : "cursor-not-allowed border-2 border-ink-950 bg-ink-100 text-ink-400",
                )}
              >
                {loading ? (
                  <>
                    <Spinner /> {payStage ?? "Preparing checkout…"}
                  </>
                ) : ready && quote && !txRef ? (
                  <>Pay {formatUsd(quote.total)} {isTestnet ? "test USDC" : "with USDC"}</>
                ) : txRef ? (
                  "Payment sent. Check again above"
                ) : !paymentsEnabled ? (
                  "Payments are unavailable right now"
                ) : simulatedService ? (
                  "Not available yet"
                ) : recipientValid && amountValid && !quote ? (
                  "Waiting for a live price…"
                ) : (
                  "Complete the details to pay"
                )}
              </button>

              <p className="mt-3 flex items-center justify-center gap-1.5 text-xs font-bold text-ink-500">
                <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <rect x="4" y="10" width="16" height="11" rx="2" />
                  <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                </svg>
                {isTestnet ? "Testnet checkout · test USDC on Arc Testnet" : "Secure checkout · USDC on Arc Mainnet"}
              </p>
            </div>

            {!ready && (
              <p className="mt-4 border-2 border-ink-950 bg-ink-50 px-4 py-3 text-xs leading-relaxed text-ink-400">
                {step === 1
                  ? "Tell us what to top up and the amount above. Your total appears here."
                  : "Finish the recipient and amount fields above to unlock checkout."}
              </p>
            )}
          </aside>
        </div>
      </div>

      {/* Mobile sticky pay bar - mirrors the summary Pay button so checkout
          is reachable without scrolling past all five sections. */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-ink-950 bg-surface px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
        <div className="flex items-center gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-widest text-ink-400">Total</p>
            <p className="truncate font-display text-lg font-bold text-ink-950">
              {quote ? `${formatUsd(quote.total)} ${isTestnet ? "test USDC" : "USDC"}` : "-"}
            </p>
          </div>
          <button
            type="button"
            disabled={!ready || loading || Boolean(txRef)}
            onClick={handlePay}
            className={cn(
              "flex flex-1 items-center justify-center gap-2 px-4 py-3.5 text-sm font-extrabold transition-all",
              ready && !loading && !txRef
                ? "btn-cta border-2 border-ink-950 bg-night text-white"
                : "cursor-not-allowed border-2 border-ink-950 bg-ink-100 text-ink-400",
            )}
          >
            {loading ? (
              <>
                <Spinner /> {payStage ?? "Preparing…"}
              </>
            ) : ready && quote && !txRef ? (
              <>Pay {formatUsd(quote.total)}{isTestnet ? " test USDC" : ""}</>
            ) : simulatedService ? (
              "Not available yet"
            ) : (
              "Complete details to pay"
            )}
          </button>
        </div>
      </div>

      {/* Wallet chooser - shown when several wallets are installed */}
      {walletModalOpen && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
          onClick={() => setWalletModalOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setWalletModalOpen(false);
          }}
        >
          <div
            ref={walletModalRef}
            role="dialog"
            aria-modal="true"
            aria-label="Choose a wallet"
            className="w-full max-w-sm border-2 border-ink-950 bg-surface p-6 animate-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-ink-900">Choose a wallet</h3>
              <button
                type="button"
                onClick={() => setWalletModalOpen(false)}
                className="grid size-8 place-items-center border-2 border-ink-950 text-ink-400 transition-colors hover:bg-ink-100 hover:text-ink-950"
                aria-label="Close"
              >
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="mt-4 space-y-2">
              {wallets.length === 0 && (
                <p className="bg-ink-50 px-4 py-3 text-xs text-ink-500">
                  No wallets detected yet. Open your wallet extension and try again.
                </p>
              )}
              {wallets.map((w) => (
                <button
                  key={w.uuid}
                  type="button"
                  onClick={() => {
                    setWalletModalOpen(false);
                    void runWalletPayment(w);
                  }}
                  className="flex w-full items-center gap-3 border-2 border-ink-950 bg-surface px-4 py-3 text-left transition-all hover:-translate-y-0.5"
                >
                  <BrandMark logo={w.icon} name={w.name} short={w.name} color="#E7E5DF" size={32} />
                  <span className="text-sm font-extrabold text-ink-950">{w.name}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Small check icon used inside selection markers. */
function CheckMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("size-3.5", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="3.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/** Corner sticker that marks a card as selected - night tile with a lime check. */
function SelectedCheck() {
  return (
    <span className="absolute -right-1.5 -top-1.5 z-10 grid size-6 place-items-center border-2 border-ink-950 bg-night text-sun-300">
      <CheckMark className="size-3" />
    </span>
  );
}

function SectionTitle({ n, title, done }: { n: number; title: string; done?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span
        className={cn(
          "grid size-7 place-items-center text-xs font-extrabold",
          done ? "bg-brand-600 text-white dark:text-night" : "bg-ink-100 text-ink-400",
        )}
      >                {done ? <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg> : n}
      </span>
      <h2 className="font-display text-xl font-bold tracking-tight text-ink-900">{title}</h2>
    </div>
  );
}

function Row({
  label,
  value,
  mono,
  strong,
  icon,
}: {
  label: string;
  value: string;
  mono?: boolean;
  strong?: boolean;
  icon?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-ink-500">{label}</span>
      <span
        className={cn(
          "flex items-center justify-end gap-2 text-right font-semibold text-ink-900",
          mono && "font-mono",
          strong && "text-base font-extrabold text-brand-700",
        )}
      >
        {icon}
        <span>{value}</span>
      </span>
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


