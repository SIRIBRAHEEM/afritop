"use client";

import { NetworkToggle, useNetworkMode } from "@/components/NetworkMode";

/**
 * Homepage network card. It follows the same global toggle as checkout, so
 * the chain ID, RPC and explorer shown here always match the selected mode.
 */
export function ArcNetworkCard() {
  const { chain, isTestnet } = useNetworkMode();
  const rpc = chain.chain.rpcUrls.default.http[0].replace("https://", "");

  return (
    <div className="relative overflow-hidden border-2 border-ink-950 bg-night p-7 text-white">
      <span
        className="liquid-blob"
        style={{
          background:
            "radial-gradient(circle, rgba(230,237,10,0.85), rgba(230,237,10,0.08))",
          width: 280,
          height: 280,
          right: -80,
          top: -80,
          opacity: 0.5,
        }}
        aria-hidden="true"
      />
      <div className="relative">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-xl font-bold text-white">Arc by Circle</h3>
          <span
            className={
              isTestnet
                ? "border-2 border-ink-950 bg-sun-300 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-night"
                : "border-2 border-ink-950 bg-emerald-700 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-white shadow-hard-sm"
            }
          >
            {isTestnet ? "Arc Testnet" : "Arc Mainnet"}
          </span>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-white/70">
          {isTestnet
            ? "Try the complete Afritop flow with test USDC on Arc Testnet. No real top-up is sent."
            : "A stablecoin-native L1 built by Circle with sub-second finality. Gas is paid in USDC."}
        </p>

        <div className="mt-5 max-w-sm">
          <NetworkToggle variant="full" />
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center border-2 border-ink-950 bg-surface px-3 py-1.5 font-mono text-xs font-bold text-ink-950">
            {isTestnet ? "Test USDC" : "USDC"}
          </span>
          <span className="inline-flex items-center border-2 border-ink-950 bg-surface px-3 py-1.5 font-mono text-xs font-bold text-ink-950">
            Chain ID {chain.chain.id}
          </span>
          <span className="inline-flex items-center border-2 border-ink-950 bg-surface px-3 py-1.5 font-mono text-xs font-bold text-ink-950">
            RPC {rpc}
          </span>
          <a
            href={chain.explorer}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center border-2 border-ink-950 bg-surface px-3 py-1.5 font-mono text-xs font-bold text-ink-950 transition-all hover:-translate-y-0.5"
          >
            {chain.explorer.replace("https://", "")}
          </a>
          {chain.faucetUrl && (
            <a
              href={chain.faucetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center border-2 border-ink-950 bg-sun-300 px-3 py-1.5 font-mono text-xs font-extrabold text-night transition-all hover:-translate-y-0.5"
            >
              Get test USDC
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
