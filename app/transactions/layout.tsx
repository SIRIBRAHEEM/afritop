import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Transactions",
  description: "Your Afritop top-up history on this device and in your wallet account.",
};

export default function TransactionsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
