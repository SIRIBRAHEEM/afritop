"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { effectiveRate } from "@/lib/fx";

const CURRENCIES: { code: string; symbol: string; label: string }[] = [
  { code: "NGN", symbol: "₦", label: "Nigeria" },
  { code: "GHS", symbol: "GH₵", label: "Ghana" },
  { code: "KES", symbol: "KSh", label: "Kenya" },
  { code: "ZAR", symbol: "R", label: "South Africa" },
];

/**
 * Animated number that transitions smoothly between values.
 */
function AnimatedRate({
  value,
  decimals = 1,
}: {
  value: number;
  decimals?: number;
}) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const display = React.useRef(value);
  const raf = React.useRef(0);

  React.useEffect(() => {
    const from = display.current;
    const to = value;
    const duration = 800;
    let start: number | null = null;

    function tick(t: number) {
      if (!start) start = t;
      const p = Math.min((t - start) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      const current = from + (to - from) * eased;
      display.current = current;
      if (ref.current) {
        ref.current.textContent = current.toLocaleString("en-US", {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        });
      }
      if (p < 1) raf.current = requestAnimationFrame(tick);
    }

    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [value, decimals]);

  return (
    <span ref={ref} className="tabular-nums">
      {value.toLocaleString("en-US", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}
    </span>
  );
}

export function LiveFxRates() {
  const [rates, setRates] = React.useState<Record<string, number> | null>(null);
  const [error, setError] = React.useState(false);
  const [lastUpdated, setLastUpdated] = React.useState<Date | null>(null);
  const mountedRef = React.useRef(true);

  // Initial load - runs once on mount.
  React.useEffect(() => {
    mountedRef.current = true;
    fetch("/api/fx-rates")
      .then(async (r) => ({ ok: r.ok, data: await r.json().catch(() => ({})) }))
      .then(({ ok, data }) => {
        if (!mountedRef.current) return;
        // The route fails closed when it can't source a trustworthy rate. Show
        // those as unavailable instead of leaving the skeleton up forever.
        if (!ok || !data.rates) {
          setRates({});
          setError(true);
          return;
        }
        setRates(data.rates);
        setLastUpdated(new Date());
      })
      .catch(() => {
        if (mountedRef.current) {
          setRates({});
          setError(true);
        }
      });
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Poll every 60 seconds - uses a ref so we never call setState in the effect.
  const pollRef = React.useRef<ReturnType<typeof setInterval>>(undefined);
  React.useEffect(() => {
    async function poll() {
      try {
        const res = await fetch("/api/fx-rates");
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.rates) {
          setRates(data.rates);
          setLastUpdated(new Date());
          setError(false);
        } else {
          // Keep the last good numbers on screen, but flag them as not live.
          setError(true);
        }
      } catch {
        setError(true);
      }
    }
    pollRef.current = setInterval(poll, 60_000);
    return () => clearInterval(pollRef.current);
  }, []);

  // Show the rate customers are actually charged at (mid-market minus
  // our 2% spread - see lib/fx), not the raw mid-market rate. Showing
  // mid-market here while checkout charges the spread rate reads as a
  // hidden margin.
  const rateEntries = CURRENCIES.map((c) => ({
    code: c.code,
    symbol: c.symbol,
    label: c.label,
    rate: rates?.[c.code] ? effectiveRate(rates[c.code]) : 0,
  }));
  const anyRate = rateEntries.some((e) => e.rate > 0);

  return (
    <div className="flex flex-wrap gap-2.5">
      {!rates ? (
        // Skeleton placeholders - keep the currency code as real text so
        // the chip never reads as a blank "-> $1" before rates load.
        CURRENCIES.map((c) => (
          <span
            key={c.code}
            className="inline-flex items-center gap-1 border-2 border-ink-950 bg-paper px-4 py-2 font-mono text-sm text-ink-950"
            role="img"
            aria-label={`Loading ${c.label} rate`}
          >
            $1 = {c.symbol}
            <span className="inline-block h-4 w-14 animate-pulse bg-ink-200" aria-hidden="true" />
          </span>
        ))
      ) : !anyRate ? (
        <span className="inline-flex items-center border-2 border-ink-950 bg-paper px-4 py-2 font-mono text-sm text-ink-950">
          Live rates unavailable right now. Checkout will show your exact total before you pay.
        </span>
      ) : (
        <>
          {rateEntries.map((entry) => (
            <span
              key={entry.code}
              className="group relative border-2 border-ink-950 bg-paper px-4 py-2 font-mono text-sm text-ink-950 transition-all duration-200 hover:-translate-y-0.5"
              role="img"
              aria-label={
                entry.rate > 0
                  ? `1 US dollar equals ${entry.rate} ${entry.code} (${entry.label})`
                  : `${entry.label} rate unavailable`
              }
            >
              $1 = {entry.symbol}
              {entry.rate > 0 ? (
                <AnimatedRate value={entry.rate} decimals={entry.code === "NGN" ? 0 : 1} />
              ) : (
                "-"
              )}{" "}
              <span className="text-ink-500">{entry.code}</span>

              {/* Live dot indicator */}
              <span
                className={cn(
                  "absolute -right-1 -top-1 size-2 rounded-full ring-2 ring-paper",
                  error ? "bg-red-400" : "bg-emerald-400",
                )}
                title={
                  error
                    ? "Rate feed unavailable - showing the last known rates"
                    : lastUpdated
                      ? `Updated ${lastUpdated.toLocaleTimeString()}`
                      : "Loading..."
                }
              />
            </span>
          ))}
          {error && (
            <span className="inline-flex items-center border-2 border-ink-950 bg-paper px-3 py-2 text-xs font-bold text-red-600 dark:text-red-400">
              Rates may be stale
            </span>
          )}
        </>
      )}
    </div>
  );
}