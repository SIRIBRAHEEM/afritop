import type { Metadata } from "next";

export const metadata: Metadata = { title: "Terms of service" };

const SECTIONS = [
  {
    title: "1. The service",
    body: "Afritop lets you buy airtime, data bundles and prepaid electricity tokens for supported African countries, paying in USDC from your own wallet on Arc Mainnet. Arc Testnet uses test USDC, which has no value, and no real airtime, data or electricity is issued.",
  },
  {
    title: "2. Eligibility and recipient details",
    body: "You must be at least 18 years old and legally able to enter into binding contracts. Check every phone and meter number before paying. A top-up sent to a wrong number or meter usually cannot be reversed.",
  },
  {
    title: "3. Prices, fees and payment",
    body: "Totals are shown before you approve payment. Local prices are converted at the live rate with a 2% exchange spread, plus a 1.5% platform fee with a $0.05 minimum. If the server price changes before payment, checkout stops and asks you to review the new total. Mainnet USDC lands in the Afritop receiver wallet and is verified on-chain before delivery.",
  },
  {
    title: "4. Delivery and availability",
    body: "Delivery depends on vending partners and network operators and usually lands in under a minute, but delays can happen. Routes without a live partner are blocked before mainnet payment where possible. If a paid mainnet order cannot be delivered, it is marked failed for refund review instead of being shown as delivered.",
  },
  {
    title: "5. Refunds",
    body: "Delivered top-ups and issued electricity tokens are final. If payment confirmed but delivery failed, contact support with your order ID and transaction hash so the payment can be reviewed for a refund to the paying wallet. A transaction that failed on-chain moved no USDC and needs no refund.",
  },
  {
    title: "6. Contact",
    body: "Questions? Email ibramzzzy@gmail.com with your order ID and transaction hash where relevant.",
  },
];

export default function TermsPage() {
  return (
    <div className="flex-1 bg-paper">
      <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6 sm:py-16">
        <p className="text-sm font-bold uppercase tracking-widest text-brand-600">Legal</p>
        <h1 className="mt-2 font-display text-h2 font-semibold text-ink-900">Terms of service</h1>
        <p className="mt-2 text-sm text-ink-500">Last updated: December 2026</p>

        <div className="mt-8 space-y-4">
          {SECTIONS.map((s) => (
            <section key={s.title} className="border-2 border-ink-950 bg-surface p-6 sm:p-7">
              <h2 className="font-display text-lg font-bold text-ink-900">{s.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-500">{s.body}</p>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
