"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { WalletLogin } from "@/components/WalletLogin";
import { NetworkToggle, useNetworkMode } from "@/components/NetworkMode";
import { cn } from "@/lib/utils";

const LINKS = [
  { href: "/buy", label: "Buy" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#countries", label: "Countries" },
  { href: "/docs", label: "Docs" },
  { href: "/transactions", label: "Transactions" },
];

export function Navbar() {
  const pathname = usePathname();
  const { isTestnet } = useNetworkMode();
  const buyHref = isTestnet ? "/buy?network=testnet" : "/buy";
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cn(
        "sticky top-0 z-50 transition-all duration-300",
        scrolled ? "glass-nav" : "border-b-2 border-transparent bg-paper",
      )}
    >
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        {/* Pause the flash animation on payment screens. */}
        <Logo animate={!pathname.startsWith("/pay")} />

        <div className="hidden items-center gap-1 md:flex">
          {LINKS.map((link) => {
            const active = link.href.startsWith("/#")
              ? false
              : pathname === link.href || pathname.startsWith(`${link.href}/`);
            return (
              <Link
                key={link.href}
                href={link.href === "/buy" ? buyHref : link.href}
                className={cn(
                  "border-b-2 border-transparent px-3 py-2 text-sm xl:px-4 font-medium text-ink-600 transition-colors hover:text-ink-950",
                  active && "border-ink-950 text-ink-950",
                )}
              >
                {link.label}
              </Link>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <ThemeToggle />
          <WalletLogin />
          <NetworkToggle className="hidden w-[152px] shrink-0 xl:grid" />
          <Link
            href={buyHref}
            className="btn-cta hidden h-9 items-center whitespace-nowrap border-2 border-ink-950 bg-night px-3.5 text-[13px] font-medium text-white transition-all hover:-translate-y-0.5 hover:bg-ink-800 sm:inline-flex"
          >
            Top up now
          </Link>

          <button
            type="button"
            aria-label="Toggle menu"
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((v) => !v)}
            className="grid size-10 place-items-center border-2 border-ink-950 text-ink-700 transition-colors hover:bg-ink-100 md:hidden"
          >
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              {open ? (
                <path d="M6 6l12 12M18 6L6 18" />
              ) : (
                <path d="M4 7h16M4 12h16M4 17h10" />
              )}
            </svg>
          </button>
        </div>
      </nav>

      {/* Mobile menu - only rendered when open so closed links stay out of the tab order */}
      {open && (
      <div id="mobile-menu" className="overflow-hidden md:hidden">
        <div className="space-y-1 border-b-2 border-ink-950 bg-paper px-4 py-3">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href === "/buy" ? buyHref : link.href}
              onClick={() => setOpen(false)}
              className="block border-2 border-ink-950 px-4 py-2.5 text-sm font-medium text-ink-700 transition-colors hover:bg-ink-100"
            >
              {link.label}
            </Link>
          ))}
          <div className="flex items-center justify-between gap-3 px-1 py-2">
            <span className="text-sm font-bold text-ink-700">Arc network</span>
            <NetworkToggle className="w-[168px] shrink-0" />
          </div>
          <Link
            href={buyHref}
            onClick={() => setOpen(false)}
            className="btn-cta mt-2 block border-2 border-ink-950 bg-night px-4 py-3 text-center text-sm font-medium text-white"
          >
            Top up now
          </Link>
        </div>
      </div>
      )}
    </header>
  );
}