import Link from "next/link";
import { COUNTRIES, SERVICES, routeStatus } from "@/lib/catalog";
import { buildDeliveryReport } from "@/lib/delivery";
import { formatLocal } from "@/lib/fx";
import { Faq } from "@/components/Faq";
import { LiveFxRates } from "@/components/LiveFxRates";
import { PaymentNetworks } from "@/components/PaymentNetworks";
import { NumberTicker } from "@/components/ui/NumberTicker";
import { Marquee } from "@/components/ui/Marquee";
import { ServiceIcon } from "@/components/ui/ServiceIcon";
import { CountryFlag } from "@/components/ui/CountryFlag";
import { LiveDeliveriesChart } from "@/components/LiveDeliveriesChart";

// Counts derive from the catalog so they can never drift from what is
// actually on sale.
const STATS = [
  { v: COUNTRIES.length, suffix: "", l: "countries" },
  { v: COUNTRIES.reduce((n, c) => n + c.networks.length, 0), suffix: "", l: "mobile networks" },
  { v: COUNTRIES.reduce((n, c) => n + c.distributors.length, 0), suffix: "", l: "power utilities" },
  { v: SERVICES.length, suffix: "", l: "services" },
];

const STEPS = [
  {
    title: "Choose your top-up",
    text: "Pick airtime, data or electricity, then your country, network and amount.",
  },
  {
    title: "Pay with USDC",
    text: "Connect any EVM wallet and pay in stable USDC on Arc. Every payment is confirmed on-chain.",
  },
  {
    title: "Delivery sent",
    text: "After payment confirms on Arc, we send the top-up or token and save your receipt. Most deliveries land in under a minute.",
  },
];

const FEATURES = [
  {
    title: "Fast delivery",
    text: "Delivery starts as soon as your payment confirms on Arc. Most top-ups land in under a minute, subject to network and provider delays.",
  },
  {
    title: "Transparent pricing",
    text: "Face value converted at the live rate (mid-market plus a 2% exchange spread), plus a flat 1.5% platform fee with a $0.05 minimum. Every part is shown before you pay.",
  },
  {
    title: "USDC-first payments",
    text: "Settle in stable, borderless USDC straight from your own wallet on Arc, Circle's stablecoin network.",
  },
  {
    title: "Built for Africa",
    text: "Local currencies, local networks and local power companies, from Nigeria to South Africa.",
  },
];

export default function Home() {
  const ng = COUNTRIES.find((c) => c.code === "NG")!;
  // Which services actually deliver for real right now (decided on the server).
  const delivery = buildDeliveryReport();

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden border-b-2 border-ink-950 bg-paper">
        {/* Liquid blobs drifting behind the hero glass */}
        <span
          className="liquid-blob"
          style={{ background: "radial-gradient(circle, rgba(47,107,255,0.9), rgba(47,107,255,0.2))", width: 420, height: 420, left: -140, top: -80, opacity: 0.32 }}
          aria-hidden="true"
        />
        <span
          className="liquid-blob"
          style={{ background: "radial-gradient(circle, rgba(255,93,143,0.85), rgba(255,93,143,0.16))", width: 380, height: 380, right: -120, top: 60, opacity: 0.26, animationDelay: "8s" }}
          aria-hidden="true"
        />
        <span
          className="liquid-blob"
          style={{ background: "radial-gradient(circle, rgba(139,92,246,0.8), rgba(139,92,246,0.15))", width: 340, height: 340, left: "38%", top: "55%", opacity: 0.22, animationDelay: "15s" }}
          aria-hidden="true"
        />
        <div className="relative mx-auto max-w-6xl px-4 pb-14 pt-14 sm:px-6 lg:pb-16 lg:pt-20">
          <div className="grid items-end gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:gap-14">
            {/* Big monospace headline - left */}
            <div className="animate-fade-up">
              <span className="inline-flex items-center gap-2 border-2 border-ink-950 bg-brand-50 px-3.5 py-1.5 text-xs font-medium text-brand-700">
                <span className="relative flex size-2">
                  <span className="animate-ping-slow absolute inline-flex size-2 bg-ink-950" />
                  <span className="relative inline-flex size-2 bg-ink-950" />
                </span>
                Nigeria · Ghana · Kenya · South Africa
              </span>

              <h1 className="mt-7 font-display text-hero font-semibold text-ink-950">
                The fastest way to top up Africa,{" "}
                <span className="text-ink-700">in seconds.</span>
              </h1>
            </div>

            {/* Supporting paragraph + black CTA - right */}
            <div className="animate-fade-up lg:pb-2" style={{ animationDelay: "120ms" }}>
              <p className="text-lg leading-relaxed text-ink-500">
                Buy airtime, data bundles and prepaid electricity for Nigeria, Ghana,
                Kenya and South Africa. Pay in USDC from your own wallet and it lands
                in seconds.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link
                  href="/buy"
                  className="btn-cta inline-flex items-center justify-center gap-2 border-2 border-ink-950 bg-night px-7 py-3.5 text-base font-medium text-white transition-all hover:-translate-y-0.5 hover:bg-ink-800"
                >
                  Top up now
                  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </Link>
                <a
                  href="#how-it-works"
                  className="inline-flex items-center justify-center gap-2 border-2 border-ink-950 bg-surface px-7 py-3.5 text-base font-medium text-ink-950 transition-all hover:-translate-y-0.5 hover:bg-brand-50"
                >
                  See how it works
                </a>
              </div>

              <dl className="mt-12 grid grid-cols-2 gap-x-8 gap-y-7 sm:grid-cols-4">
                {STATS.map((s) => (
                  <div key={s.l}>
                    <dt className="font-display text-3xl font-bold text-ink-950 sm:text-4xl">
                      <NumberTicker
                        value={s.v}
                        suffix={s.suffix}
                      />
                    </dt>
                    <dd className="mt-1 text-xs font-medium leading-snug text-ink-500 sm:text-sm">{s.l}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>

          {/* Product preview panel */}
          <div className="mt-14 animate-fade-up lg:mt-20" style={{ animationDelay: "200ms" }}>
            <div className="glass overflow-hidden">
              {/* Browser chrome bar */}
              <div className="flex items-center gap-3 border-b-2 border-ink-950 bg-paper px-4 py-3">
                <span className="flex flex-col gap-1" aria-hidden="true">
                  <span className="block h-0.5 w-4 bg-ink-950" />
                  <span className="block h-0.5 w-4 bg-ink-950" />
                  <span className="block h-0.5 w-4 bg-ink-950" />
                </span>
                {/* lime pill input bar */}
                <div className="flex h-8 flex-1 items-center gap-2 border-2 border-ink-950 bg-paper px-3">
                  <span className="grid size-4 place-items-center border-2 border-ink-950 bg-surface" aria-hidden="true">
                    <svg viewBox="0 0 24 24" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="m21 21-4.3-4.3M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16z" /></svg>
                  </span>
                  <span className="hidden font-mono text-xs font-bold text-ink-950 sm:block">afritop.vercel.app / buy</span>
                </div>
                <span className="border-2 border-ink-950 bg-sun-50 px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-ink-950">
                  Sample preview
                </span>
                <span className="grid size-8 place-items-center border-2 border-ink-950 bg-surface text-ink-950" aria-hidden="true">
                  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 4v6h6M23 20v-6h-6M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4-4.64 4.36A9 9 0 0 1 3.51 15" /></svg>
                </span>
                <span className="grid size-8 place-items-center border-2 border-ink-950 bg-surface text-ink-950" aria-hidden="true">
                  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </span>
                <span className="grid size-8 place-items-center border-2 border-ink-950 bg-night text-white" aria-hidden="true">
                  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M12 1v4m0 14v4M4.2 4.2l2.8 2.8m10 10 2.8 2.8M1 12h4m14 0h4M4.2 19.8l2.8-2.8m10-10 2.8-2.8" /></svg>
                </span>
              </div>

              <div className="grid md:grid-cols-[210px_1fr]">
                {/* Sidebar - sample navigation labels */}
                <aside className="hidden border-r-2 border-ink-950 bg-paper p-4 md:block" aria-hidden="true">
                  <div className="space-y-2 text-xs font-bold text-ink-950">
                    <span className="block border-2 border-ink-950 bg-surface px-2.5 py-1.5">Buy airtime</span>
                    <span className="block px-2.5 py-1.5 text-ink-500">Data bundles</span>
                    <span className="block px-2.5 py-1.5 text-ink-500">Electricity</span>
                    <span className="block px-2.5 py-1.5 text-ink-500">Transactions</span>
                  </div>
                  <div className="mt-6 border-t-2 border-ink-950 pt-4 text-xs font-bold text-ink-500">
                    <span className="block px-2.5 py-1">Docs</span>
                    <span className="block px-2.5 py-1">Support</span>
                  </div>
                </aside>

                {/* Main panel */}
                <div className="p-5 sm:p-6">
                  {/* Tab bar - active white pill, rest text on dark bar */}
                  <div aria-hidden="true" className="flex items-center gap-2 border-2 border-ink-950 bg-night px-3 py-2">
                    {/* Active tab - white pill with FIXED dark text: ink-950 flips
                        to white in dark mode, which would make this white-on-white. */}
                    <span className="rounded-full bg-white px-4 py-1.5 text-xs font-bold text-[#0a0a0a]">Airtime</span>
                    <span className="px-3 py-1.5 text-xs font-medium text-white/75">Data</span>
                    <span className="px-3 py-1.5 text-xs font-medium text-white/75">Electricity</span>
                  </div>

                  <div className="mt-5 grid gap-5 lg:grid-cols-[1.25fr_1fr]">
                    {/* Live deliveries chart - polls /api/stats for REAL on-site
                        transactions. bg-surface (not bg-paper): in light mode
                        paper is lime, which would swallow the lime area fill. */}
                    <div className="border-2 border-ink-950 bg-surface p-4">
                      <LiveDeliveriesChart />
                    </div>

                    {/* Sample receipt card */}
                    <div aria-hidden="true" className="border-2 border-ink-950 bg-surface p-5">
                      <div className="flex items-center justify-between">
                        <span className="grid size-9 place-items-center border-2 border-ink-950 bg-brand-50 text-ink-950">
                          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M22 2 11 13" /><path d="M22 2 15 22l-5-8-5-8L2 15" />
                          </svg>
                        </span>
                        <span className="border-2 border-ink-950 bg-paper px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-ink-950">Airtime</span>
                      </div>
                      <p className="mt-4 text-sm font-medium text-ink-700">MTN Nigeria</p>
                      <p className="mt-0.5 font-display text-3xl font-bold text-ink-950">
                        ₦500<span className="ml-2 text-sm font-medium text-ink-500">top-up</span>
                      </p>
                      <p className="mt-0.5 text-xs text-ink-500">to +234 801 234 5678</p>

                      <div className="btn-cta mt-4 flex items-center justify-center gap-2 border-2 border-ink-950 bg-night py-3 text-sm font-medium text-white">
                        Pay with USDC
                        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 12h14M13 6l6 6-6 6" />
                        </svg>
                      </div>
                      <div className="mt-3 flex items-center justify-between border-2 border-ink-950 bg-brand-50 px-3.5 py-2.5">
                        <span className="text-xs font-bold text-ink-950">Delivered</span>
                        <span className="flex items-center gap-1.5 text-xs font-extrabold text-ink-950">
                          <span className="grid size-4 place-items-center bg-night text-white">
                            <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M20 6 9 17l-5-5" />
                            </svg>
                          </span>
                          9 seconds
                        </span>
                      </div>
                      <p className="mt-3 text-center font-mono text-xs font-bold text-ink-500">
                        Paid in USDC · <span className="text-ink-950">$0.37</span>
                      </p>
                    </div>
                  </div>

                  {/* Secondary receipt cards - ECG + Safaricom */}
                  <div aria-hidden="true" className="mt-5 grid grid-cols-2 gap-4">
                    <div className="border-2 border-ink-950 bg-surface p-4">
                      <p className="text-[11px] font-bold uppercase tracking-widest text-ink-500">Electricity · ECG</p>
                      <p className="mt-1 font-mono text-sm font-bold tracking-widest text-ink-950">4623-9182-…</p>
                      <p className="mt-1 text-[11px] font-medium text-ink-500">GH₵ 100 prepaid token</p>
                    </div>
                    <div className="border-2 border-ink-950 bg-surface p-4">
                      <p className="text-[11px] font-bold uppercase tracking-widest text-ink-500">Data · Safaricom</p>
                      <p className="mt-1 text-sm font-bold text-ink-950">5 GB · KSh 750</p>
                      <p className="mt-1 text-[11px] font-medium text-ink-500">30 days validity</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Trust marquee */}
      <section className="border-b-2 border-ink-950 bg-paper py-6">
        <Marquee speed={32} className="mx-auto max-w-6xl">
          <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-widest text-ink-500">
            <span className="size-2 bg-ink-950" /> Airtime, data and electricity
          </span>
          <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-widest text-ink-500">
            <span className="size-2 bg-ink-950" /> USDC payments on Arc by Circle
          </span>
          <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-widest text-ink-500">
            <span className="size-2 bg-ink-950" /> 4 countries &amp; growing
          </span>
          <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-widest text-ink-500">
            <span className="size-2 bg-ink-950" /> On-chain verified
          </span>
          <span className="flex items-center gap-2 text-xs font-medium uppercase tracking-widest text-ink-500">
            <span className="size-2 bg-ink-950" /> {COUNTRIES.reduce((n, c) => n + c.networks.length, 0)} mobile networks
          </span>
        </Marquee>
      </section>

      {/* Services */}
      <section id="services" className="relative overflow-hidden border-b-2 border-ink-950 bg-paper py-20 sm:py-24">
        <span
          className="liquid-blob"
          style={{ background: "radial-gradient(circle, rgba(16,185,129,0.8), rgba(16,185,129,0.16))", width: 320, height: 320, right: -100, top: 80, opacity: 0.2, animationDelay: "5s" }}
          aria-hidden="true"
        />
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-2xl">
              <p className="text-sm font-medium uppercase tracking-widest text-ink-500">What you can buy</p>
              <h2 className="mt-3 font-display text-h2 font-semibold text-ink-950">
                Everything your phone &amp; home need
              </h2>
            </div>
            <p className="max-w-xs text-sm leading-relaxed text-ink-500">
              Three services, one checkout. Pick what you need and we handle the rest.
            </p>
          </div>

          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {SERVICES.map((s, i) => (
              <Link
                key={s.id}
                href={`/buy?service=${s.id}`}
                className="group relative block h-full glass p-7 transition-all duration-200 hover:-translate-y-1"
              >
                <span className="absolute right-6 top-5 font-display text-3xl text-brand-500 transition-colors group-hover:text-brand-400">
                  0{i + 1}
                </span>
                <span className="grid size-14 place-items-center border-2 border-ink-950 bg-paper text-ink-950 transition-all duration-300 group-hover:-rotate-6 group-hover:scale-110 group-hover:shadow-[0_0_0_3px_rgba(230,237,10,0.45)]">
                  <span className="animate-icon-bob">
                    <ServiceIcon id={s.id} className="size-7" />
                  </span>
                </span>
                <h3 className="mt-6 font-display text-2xl font-bold text-ink-950">{s.label}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-500">{s.tagline}</p>
                {routeStatus(delivery, s.id, "NG") === "simulated" && (
                  <span className="mt-3 inline-block border border-ink-950 bg-sun-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sun-800">
                    Coming soon in Nigeria
                  </span>
                )}
                <div className="mt-6 flex items-center justify-between pt-4 text-sm">
                  <span className="font-medium text-ink-950">
                    {s.id === "airtime" && `from ${formatLocal(ng.minAirtime, "NGN")}`}
                    {s.id === "data" && `from ${formatLocal(Math.min(...Object.values(ng.bundles).flat().map((b) => b.price)), "NGN")}`}
                    {s.id === "electricity" && `from ${formatLocal(ng.minElectricity, "NGN")}`}
                  </span>
                  <span className="flex items-center gap-1 font-medium text-ink-500 transition-colors group-hover:text-ink-950">
                    Buy
                    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12h14M13 6l6 6-6 6" />
                    </svg>
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="relative overflow-hidden scroll-mt-20 border-b-2 border-ink-950 bg-paper py-20 sm:py-24">
        <span
          className="liquid-blob"
          style={{ background: "radial-gradient(circle, rgba(255,176,32,0.85), rgba(255,176,32,0.18))", width: 300, height: 300, left: -110, bottom: -60, opacity: 0.24, animationDelay: "10s" }}
          aria-hidden="true"
        />
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-medium uppercase tracking-widest text-ink-500">How it works</p>
            <h2 className="mt-3 font-display text-3xl font-semibold text-ink-950 sm:text-5xl">
              Top-up in three quick steps
            </h2>
            <p className="mt-4 text-lg text-ink-500">
              Choose, pay in USDC, and track delivery from your receipt.
            </p>
          </div>

          <div className="relative mt-14 grid gap-10 sm:grid-cols-3 sm:gap-8">
            <div
              className="absolute left-[16.6%] right-[16.6%] top-7 hidden h-px bg-ink-950 sm:block"
              aria-hidden="true"
            />
            {STEPS.map((step, i) => (
              <div key={step.title} className="relative text-center">
                <span className="relative z-10 mx-auto grid size-14 place-items-center border-2 border-ink-950 bg-surface font-display text-xl font-bold text-ink-950">
                  {i + 1}
                </span>
                <h3 className="mt-6 font-display text-xl font-bold text-ink-950">{step.title}</h3>
                <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-ink-500">{step.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Countries */}
      <section id="countries" className="relative overflow-hidden scroll-mt-20 border-b-2 border-ink-950 bg-paper py-20 sm:py-24">
        <span
          className="liquid-blob"
          style={{ background: "radial-gradient(circle, rgba(139,92,246,0.8), rgba(139,92,246,0.16))", width: 340, height: 340, right: -120, top: 40, opacity: 0.2, animationDelay: "12s" }}
          aria-hidden="true"
        />
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <p className="text-sm font-medium uppercase tracking-widest text-ink-500">Coverage</p>
              <h2 className="mt-3 font-display text-h2 font-semibold text-ink-950">
                Four countries, one wallet
              </h2>
            </div>
            <p className="max-w-xs text-sm text-ink-500">
              Local networks and power utilities, priced in local currency and paid in USDC.
            </p>
          </div>

          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {COUNTRIES.map((c) => (
              <Link
                key={c.code}
                href={`/buy?country=${c.code.toLowerCase()}`}
                className="group glass p-6 transition-all duration-200 hover:-translate-y-1"
              >
                <div className="flex items-center justify-between">
                  <span className="block origin-left transition-transform duration-300 group-hover:-rotate-2 group-hover:scale-110">
                    <span className="block origin-center group-hover:animate-[flag-wave_0.8s_ease-in-out]">
                      <CountryFlag country={c} className="h-12 w-16 border-2 border-ink-950" />
                    </span>
                  </span>
                  <span className="border-2 border-ink-950 bg-paper px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-ink-950">
                    {c.currency}
                  </span>
                </div>
                <h3 className="mt-5 font-display text-xl font-bold text-ink-950">{c.name}</h3>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {c.networks.map((n) => (
                    <span key={n.id} className="border-2 border-ink-950 bg-paper px-2.5 py-1 text-[11px] font-bold text-ink-950">
                      {n.short}
                    </span>
                  ))}
                </div>
                <p className="mt-4 pt-3 text-xs text-ink-500">
                  {c.distributors.length} {c.distributors.length === 1 ? "power utility" : "power utilities"} ·{" "}
                  {c.networks.length} networks
                </p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Supported payment networks */}
      <PaymentNetworks />

      {/* Why Afritop */}
      <section id="pricing" className="relative overflow-hidden scroll-mt-20 border-b-2 border-ink-950 bg-paper py-20 sm:py-24">
        <span
          className="liquid-blob"
          style={{ background: "radial-gradient(circle, rgba(47,107,255,0.85), rgba(47,107,255,0.16))", width: 320, height: 320, left: -110, top: "30%", opacity: 0.2, animationDelay: "3s" }}
          aria-hidden="true"
        />
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-sm font-medium uppercase tracking-widest text-ink-500">Why Afritop</p>
            <h2 className="mt-3 font-display text-3xl font-semibold text-ink-950 sm:text-5xl">
              Honest pricing, zero surprises
            </h2>
          </div>

          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map((f) => (
              <div
                key={f.title}
                className="glass h-full p-6 transition-all duration-200 hover:-translate-y-1"
              >
                <span className="btn-cta grid size-11 place-items-center border-2 border-ink-950 bg-night text-white">
                  <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </span>
                <h3 className="mt-5 font-display text-lg font-bold text-ink-950">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-500">{f.text}</p>
              </div>
            ))}
          </div>

          {/* FX transparency - live rates */}
          <div className="glass mt-10 flex flex-col items-center justify-between gap-6 p-8 sm:flex-row">
            <div>
              <h3 className="font-display text-xl font-bold text-ink-950">Live exchange rates</h3>
              <p className="mt-1 text-sm text-ink-500">
                Checkout rates (mid-market plus 2% spread), refreshed every 60 seconds. The rate shown here is the rate you pay, before the 1.5% platform fee.
              </p>
            </div>
            <LiveFxRates />
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="scroll-mt-20 border-b-2 border-ink-950 bg-paper py-20 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-medium uppercase tracking-widest text-ink-500">FAQ</p>
            <h2 className="mt-3 font-display text-3xl font-semibold text-ink-950 sm:text-5xl">
              Questions, answered
            </h2>
            <p className="mt-4 text-lg text-ink-500">
              Everything you need to know about topping up with Afritop.
            </p>
          </div>
          <div className="mt-12">
            <Faq />
          </div>
          <div className="mt-8 text-center">
            <Link
              href="/docs"
              className="inline-flex items-center gap-2 border-2 border-ink-950 bg-surface px-5 py-2.5 text-sm font-bold text-ink-950 transition-all hover:-translate-y-0.5 hover:bg-brand-50"
            >
              Read the full documentation
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </Link>
          </div>
        </div>
      </section>

      {/* CTA */}
      {/* py-20 sm:py-24 - matches every other section so the night panel
          floats with breathing room instead of butting into the section
          divider above it (the "black line"). */}
      <section className="relative overflow-hidden bg-paper px-4 py-20 sm:px-6 sm:py-24">
        <div className="relative mx-auto max-w-6xl overflow-hidden border-2 border-ink-950 bg-night px-5 py-16 text-center text-white sm:px-12 sm:py-20">
          {/* Liquid glow blobs inside the night panel */}
          <span
            className="liquid-blob"
            style={{ background: "radial-gradient(circle, rgba(230,237,10,0.9), rgba(230,237,10,0.1))", width: 420, height: 420, left: -160, top: -120, opacity: 0.5 }}
            aria-hidden="true"
          />
          <span
            className="liquid-blob"
            style={{ background: "radial-gradient(circle, rgba(47,107,255,0.8), rgba(47,107,255,0.1))", width: 360, height: 360, right: -140, bottom: -120, opacity: 0.45, animationDelay: "9s" }}
            aria-hidden="true"
          />
          {/* Lime top accent strip - crisp flat edge on the night panel. */}
          <div className="absolute inset-x-0 top-0 h-1.5 bg-sun-300" aria-hidden="true" />
          {/* Corner bolts - echo the flash-bolt logo mark, on-brand in both themes. */}
          <svg viewBox="0 0 24 24" className="absolute left-4 top-4 size-3.5 text-sun-300 sm:left-6 sm:top-6" fill="currentColor" aria-hidden="true">
            <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />
          </svg>
          <svg viewBox="0 0 24 24" className="absolute right-4 top-4 size-3.5 text-sun-300 sm:right-6 sm:top-6" fill="currentColor" aria-hidden="true">
            <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />
          </svg>
          <div className="relative">
            <span className="mx-auto grid size-16 place-items-center border-2 border-ink-950 bg-surface text-ink-950">
              <svg viewBox="0 0 24 24" className="size-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />
              </svg>
            </span>
            <h2 className="mx-auto mt-6 max-w-2xl font-display text-h2 font-semibold">
              Your phone is low.{" "}
              <span className="text-sun-300">Your meter is running.</span>
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-white/70">
              Pay in USDC from your own wallet and track the top-up from your receipt.
            </p>
            <Link
              href="/buy"
              className="mt-8 inline-flex items-center gap-2 border-2 border-ink-950 bg-surface px-8 py-4 text-base font-bold text-ink-950 transition-all hover:-translate-y-0.5 hover:bg-brand-50"
            >
              Start your first top-up
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}