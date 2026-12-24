"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  DEFAULT_ARC_NETWORK,
  getUsdcChainByNetwork,
  parseArcNetwork,
  type ArcNetwork,
  type UsdcChain,
} from "@/lib/chains";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "afritop:arc-network";

interface NetworkModeValue {
  network: ArcNetwork;
  chain: UsdcChain;
  isTestnet: boolean;
  paymentLocked: boolean;
  setNetwork: (network: ArcNetwork, options?: { force?: boolean }) => void;
  setPaymentLocked: (locked: boolean) => void;
}

const NetworkModeContext = createContext<NetworkModeValue | null>(null);

function networkFromLocation(): ArcNetwork | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  return parseArcNetwork(params.get("network"));
}

function storedNetwork(): ArcNetwork | null {
  try {
    return parseArcNetwork(window.sessionStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

function rememberNetwork(network: ArcNetwork): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, network);
  } catch {
    // Private mode or blocked storage. The URL still carries the mode.
  }
}

function reflectNetworkInUrl(network: ArcNetwork): void {
  const url = new URL(window.location.href);
  if (network === "testnet") url.searchParams.set("network", "testnet");
  else url.searchParams.delete("network");
  window.history.replaceState(window.history.state, "", url);
}

let currentNetwork: ArcNetwork | null = null;
const networkListeners = new Set<() => void>();

function getNetworkSnapshot(): ArcNetwork {
  if (currentNetwork === null) {
    currentNetwork = networkFromLocation() ?? storedNetwork() ?? DEFAULT_ARC_NETWORK;
  }
  return currentNetwork;
}

function getServerNetworkSnapshot(): ArcNetwork {
  return DEFAULT_ARC_NETWORK;
}

function setCurrentNetwork(next: ArcNetwork): void {
  currentNetwork = next;
  networkListeners.forEach((listener) => listener());
}

function subscribeNetwork(listener: () => void): () => void {
  networkListeners.add(listener);
  const onPopState = () => {
    const fromUrl = networkFromLocation();
    if (fromUrl && fromUrl !== currentNetwork) setCurrentNetwork(fromUrl);
  };
  window.addEventListener("popstate", onPopState);
  return () => {
    networkListeners.delete(listener);
    window.removeEventListener("popstate", onPopState);
  };
}

/**
 * Global Arc mode for the public mainnet/testnet toggle.
 *
 * Mainnet is always the first-load default. Testnet is remembered only for
 * the current browser session, or when a shared link carries
 * `?network=testnet`, so a returning customer is not silently left on testnet days later. While a payment is in flight the toggle locks: an order
 * keeps the network it was created on.
 */
export function NetworkModeProvider({ children }: { children: ReactNode }) {
  const network = useSyncExternalStore(
    subscribeNetwork,
    getNetworkSnapshot,
    getServerNetworkSnapshot,
  );
  const [paymentLocked, setPaymentLocked] = useState(false);

  const setNetwork = useCallback(
    (next: ArcNetwork, options?: { force?: boolean }) => {
      if (paymentLocked && !options?.force) return;
      setCurrentNetwork(next);
      rememberNetwork(next);
      reflectNetworkInUrl(next);
    },
    [paymentLocked],
  );

  const value = useMemo<NetworkModeValue>(
    () => ({
      network,
      chain: getUsdcChainByNetwork(network),
      isTestnet: network === "testnet",
      paymentLocked,
      setNetwork,
      setPaymentLocked,
    }),
    [network, paymentLocked, setNetwork],
  );

  return (
    <NetworkModeContext.Provider value={value}>{children}</NetworkModeContext.Provider>
  );
}

export function useNetworkMode(): NetworkModeValue {
  const value = useContext(NetworkModeContext);
  if (!value) throw new Error("useNetworkMode must be used inside NetworkModeProvider");
  return value;
}

export function NetworkToggle({
  variant = "compact",
  className,
}: {
  variant?: "compact" | "full";
  className?: string;
}) {
  const { network, paymentLocked, setNetwork } = useNetworkMode();
  const full = variant === "full";

  return (
    <div
      role="radiogroup"
      aria-label="Arc network"
      title={paymentLocked ? "Network is locked while this payment finishes" : "Switch Arc network"}
      className={cn(
        "grid grid-cols-2 border-2 border-ink-950 bg-surface p-1 shadow-hard-sm",
        full ? "w-full" : "w-[188px]",
        paymentLocked && "opacity-60",
        className,
      )}
    >
      {(["mainnet", "testnet"] as const).map((mode) => {
        const active = network === mode;
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            disabled={paymentLocked}
            onClick={() => setNetwork(mode)}
            onKeyDown={(e) => {
              if (paymentLocked) return;
              const modes = ["mainnet", "testnet"] as const;
              const i = modes.indexOf(mode);
              let next: (typeof modes)[number] | null = null;
              if (e.key === "ArrowRight" || e.key === "ArrowDown") next = modes[(i + 1) % 2];
              if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = modes[(i + 1) % 2];
              if (e.key === "Home") next = "mainnet";
              if (e.key === "End") next = "testnet";
              if (next) {
                e.preventDefault();
                setNetwork(next);
                const group = e.currentTarget.parentElement;
                window.requestAnimationFrame(() => {
                  group?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[modes.indexOf(next)]?.focus();
                });
              }
            }}
            className={cn(
              "flex items-center justify-center gap-1.5 px-2 font-extrabold transition-all",
              full ? "py-2.5 text-sm" : "h-[30px] text-xs",
              active && mode === "mainnet" && "bg-night text-[#e6ed0a]",
              active && mode === "testnet" && "bg-sun-300 text-night",
              !active && "text-ink-500 hover:bg-ink-50 hover:text-ink-950",
              paymentLocked ? "cursor-not-allowed" : "cursor-pointer",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-2 shrink-0 rounded-full border border-ink-950",
                mode === "mainnet" ? "bg-emerald-400" : "bg-sun-500",
                !active && "opacity-45",
              )}
            />
            {full ? (mode === "mainnet" ? "Arc Mainnet" : "Arc Testnet") : mode === "mainnet" ? "Mainnet" : "Testnet"}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Testnet warning strip under the navbar.
 *
 * The toggle itself lives in the navbar next to the top-up button. This
 * strip only appears in testnet, where it states the testnet terms before the
 * user reaches checkout. Mainnet needs no strip.
 */
export function TestnetBanner() {
  const { isTestnet, chain } = useNetworkMode();
  if (!isTestnet) return null;

  return (
    <div className="border-b-2 border-ink-950 bg-sun-300 text-night">
      <div className="mx-auto flex min-h-10 max-w-6xl flex-wrap items-center gap-x-2 gap-y-1 px-4 py-1.5 sm:px-6">
        <span
          aria-hidden="true"
          className="size-2.5 shrink-0 rounded-full border border-ink-950 bg-sun-600"
        />
        <p className="text-xs font-bold leading-tight sm:text-sm">
          <strong className="font-extrabold">Arc Testnet.</strong>{" "}
          <span className="hidden sm:inline">
            Test USDC only. No real top-up will be delivered.{" "}
          </span>
          {chain.faucetUrl && (
            <a
              href={chain.faucetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="whitespace-nowrap underline decoration-2 underline-offset-2 hover:opacity-70"
            >
              Get test USDC
            </a>
          )}
        </p>
      </div>
    </div>
  );
}
