import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Order receipt",
  description: "Your Afritop top-up receipt and delivery status.",
  robots: { index: false, follow: false },
};

export default function SuccessLayout({ children }: { children: React.ReactNode }) {
  return children;
}
