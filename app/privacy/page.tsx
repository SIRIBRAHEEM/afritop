import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy policy" };

const SECTIONS = [
  {
    title: "What we collect",
    body: "We collect the phone or meter number you enter, the service and amount you buy, your wallet address when you pay or sign in, the Arc transaction hash, order status and delivery result. We never see or store your wallet keys, seed phrase or card details.",
  },
  {
    title: "How we use it",
    body: "Your details are used to price the order, verify payment on Arc, send the top-up or electricity token, show receipts and transaction history, prevent replay of the same transaction, and handle support or refund reviews.",
  },
  {
    title: "Sharing and processors",
    body: "We share only what a vending partner needs to complete an order, such as the recipient number, amount and provider. Partners can include Reloadly, VTPass and Africa's Talking, depending on the route. Hosting and storage providers such as Vercel and Upstash process order data for us. If Circle hosted checkout is enabled and you choose it, Circle processes that checkout. We do not sell your data.",
  },
  {
    title: "Cookies and device storage",
    body: "Wallet sign-in uses a session cookie. Receipts, theme, network mode and chart cache may be stored in your browser so history and preferences survive reloads. Clearing browser storage removes the local copies, but server order records may remain for accounting, support and fraud prevention.",
  },
  {
    title: "Retention and your choices",
    body: "Order records are kept as long as needed for delivery, refunds, accounting and security. You can email us to ask what order data is tied to your wallet or to request deletion where the law allows it. Public blockchain transactions cannot be deleted by Afritop.",
  },
  {
    title: "Contact",
    body: "Privacy questions? Email ibramzzzy@gmail.com.",
  },
];

export default function PrivacyPage() {
  return (
    <div className="flex-1 bg-paper">
      <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6 sm:py-16">
        <p className="text-sm font-bold uppercase tracking-widest text-brand-600">Legal</p>
        <h1 className="mt-2 font-display text-h2 font-semibold text-ink-900">Privacy policy</h1>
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
