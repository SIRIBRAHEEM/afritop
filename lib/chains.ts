import { defineChain, type Chain } from "viem";

/**
 * Afritop supports Arc only, in two modes:
 *
 * - mainnet: real USDC and real vendor delivery.
 * - testnet: test USDC and testnet delivery only.
 *
 * The mode is part of every order. Checkout locks it in, confirmation must
 * match it, and fulfilment branches on it before any vendor can be called.
 * A testnet payment must never become a real top-up.
 */
export type ArcNetwork = "mainnet" | "testnet";

export interface UsdcChain {
  id: "arc-mainnet" | "arc-testnet";
  network: ArcNetwork;
  isTestnet: boolean;
  chain: Chain;
  label: string;
  short: string;
  usdc: `0x${string}`; // USDC ERC-20 (6 decimals)
  explorer: string; // block explorer base URL
  explorerTx: (hash: string) => string;
  faucetUrl?: string;
  blurb: string;
}

const nativeUsdc = { name: "USDC", symbol: "USDC", decimals: 18 } as const;

/**
 * Arc mainnet. Gas is paid in USDC.
 *
 * Note on decimals: Arc's native gas token is USDC with 18 decimals, while
 * the ERC-20 interface exposes the same balance at 6 decimals.
 * `nativeCurrency` describes the native interface (18), which wallets and
 * viem use for gas and balance display. Every USDC amount Afritop moves is
 * parsed against the ERC-20 interface at 6 decimals.
 */
export const arcMainnet = defineChain({
  id: 5042,
  name: "Arc",
  nativeCurrency: nativeUsdc,
  rpcUrls: {
    default: { http: ["https://rpc.mainnet.arc.io"] },
    public: {
      http: ["https://rpc.mainnet.arc.io", "https://rpc.drpc.mainnet.arc.io"],
    },
  },
  blockExplorers: { default: { name: "ArcScan", url: "https://explorer.arc.io" } },
  testnet: false,
});

/** Arc testnet. Same USDC interface, test funds, testnet delivery. */
export const arcTestnet = defineChain({
  id: 5042002,
  name: "Arc Testnet",
  nativeCurrency: nativeUsdc,
  rpcUrls: {
    default: { http: ["https://rpc.testnet.arc.io"] },
    public: {
      http: [
        "https://rpc.testnet.arc.io",
        "https://rpc.drpc.testnet.arc.io",
        "https://rpc.blockdaemon.testnet.arc.io",
        "https://rpc.quicknode.testnet.arc.io",
      ],
    },
  },
  blockExplorers: {
    default: { name: "ArcScan Testnet", url: "https://explorer.testnet.arc.io" },
  },
  testnet: true,
});

/** Backwards-compatible name for the mainnet chain. */
export const arc = arcMainnet;

export const ARC_MAINNET_CHAIN_ID = arcMainnet.id;
export const ARC_TESTNET_CHAIN_ID = arcTestnet.id;
export const ARC_TESTNET_FAUCET_URL = "https://faucet.circle.com";

/**
 * Arc's ERC-20 USDC interface. Identical on mainnet and testnet, 6 decimals.
 * An ERC-20 `transfer()` moves the same balance the native interface shows.
 */
export const ARC_USDC = "0x3600000000000000000000000000000000000000" as const;

/**
 * Arc's EIP-7708 system emitter. Every native USDC movement, including one
 * performed through the ERC-20 interface, also emits an 18-decimal
 * `Transfer` log from this address. Because a single `transfer()` produces
 * two logs with the same topic0, verification must match on the emitter
 * address rather than the topic alone, or the 18-decimal value gets misread
 * as a 6-decimal amount (off by 10^12).
 */
export const ARC_SYSTEM_EMITTER = "0xffffFFFfFFffffffffffffffFfFFFfffFFFfFFfE" as const;

export const USDC_CHAINS: UsdcChain[] = [
  {
    id: "arc-mainnet",
    network: "mainnet",
    isTestnet: false,
    chain: arcMainnet,
    label: "Arc Mainnet",
    short: "Mainnet",
    usdc: ARC_USDC,
    explorer: "https://explorer.arc.io",
    explorerTx: (h) => `https://explorer.arc.io/tx/${h}`,
    blurb: "Real USDC. Real delivery.",
  },
  {
    id: "arc-testnet",
    network: "testnet",
    isTestnet: true,
    chain: arcTestnet,
    label: "Arc Testnet",
    short: "Testnet",
    usdc: ARC_USDC,
    explorer: "https://explorer.testnet.arc.io",
    explorerTx: (h) => `https://explorer.testnet.arc.io/tx/${h}`,
    faucetUrl: ARC_TESTNET_FAUCET_URL,
    blurb: "Test USDC on Arc Testnet.",
  },
];

export const DEFAULT_ARC_NETWORK: ArcNetwork = "mainnet";

export function getUsdcChain(chainId: number): UsdcChain | undefined {
  return USDC_CHAINS.find((c) => c.chain.id === chainId);
}

export function getUsdcChainByNetwork(network: ArcNetwork): UsdcChain {
  return USDC_CHAINS.find((c) => c.network === network) ?? USDC_CHAINS[0];
}

export function parseArcNetwork(value: unknown): ArcNetwork | null {
  if (value === "mainnet" || value === "arc-mainnet" || value === ARC_MAINNET_CHAIN_ID) {
    return "mainnet";
  }
  if (value === "testnet" || value === "arc-testnet" || value === ARC_TESTNET_CHAIN_ID) {
    return "testnet";
  }
  return null;
}

export function networkForChainId(chainId: number | undefined): ArcNetwork | null {
  if (chainId === ARC_MAINNET_CHAIN_ID) return "mainnet";
  if (chainId === ARC_TESTNET_CHAIN_ID) return "testnet";
  return null;
}

/**
 * Resolve an order's mode, failing safe toward testnet.
 *
 * New orders carry both `network` and `chainId`, and checkout keeps them in
 * agreement. If a damaged or legacy record ever disagrees, treating it as
 * testnet delivery never uses a real vendor call.
 */
export function orderNetwork(order: {
  network?: ArcNetwork;
  chainId?: number;
}): ArcNetwork {
  if (order.network === "testnet" || order.chainId === ARC_TESTNET_CHAIN_ID) {
    return "testnet";
  }
  return "mainnet";
}

export function isTestnetOrder(order: {
  network?: ArcNetwork;
  chainId?: number;
}): boolean {
  return orderNetwork(order) === "testnet";
}

export function explorerTxUrl(hash: string, chainId?: number): string {
  const chain = chainId ? getUsdcChain(chainId) : undefined;
  return (chain ?? USDC_CHAINS[0]).explorerTx(hash);
}

/*
 * Payment destination (fail closed).
 *
 * There is deliberately no fallback address. An unset or malformed receiver
 * disables payments for that mode instead of quietly sending funds nowhere.
 * Testnet may use a separate receiver through `USDC_RECEIVER_TESTNET`; when
 * that is unset it reuses `USDC_RECEIVER`, because the same EVM address is
 * valid on both Arc networks and the order record keeps the modes separate.
 */

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const BURN_ADDRESS = "0x000000000000000000000000000000000000dEaD";

function validReceiver(value: string | undefined): `0x${string}` | null {
  const env = value?.trim();
  if (!env || !/^0x[a-fA-F0-9]{40}$/.test(env)) return null;
  const lower = env.toLowerCase();
  if (lower === ZERO_ADDRESS || lower === BURN_ADDRESS.toLowerCase()) return null;
  return env as `0x${string}`;
}

/**
 * The address that receives USDC for a mode, or `null` when payments are not
 * configured. Callers must treat `null` as "refuse the order", never as a
 * default.
 */
export function paymentReceiver(
  network: ArcNetwork = DEFAULT_ARC_NETWORK,
): `0x${string}` | null {
  if (network === "testnet") {
    const testnetReceiver = process.env.USDC_RECEIVER_TESTNET;
    // An explicitly configured but invalid testnet receiver fails closed.
    // Only an unset value falls back to the mainnet receiver address.
    if (testnetReceiver?.trim()) return validReceiver(testnetReceiver);
    return validReceiver(process.env.USDC_RECEIVER);
  }
  return validReceiver(process.env.USDC_RECEIVER);
}

/**
 * Whether this deployment can accept payments in a mode. Server-side only:
 * it reads `process.env`, so pass the result down as a prop rather than
 * calling it from a client component.
 */
export function paymentsEnabled(
  network: ArcNetwork = DEFAULT_ARC_NETWORK,
): boolean {
  return paymentReceiver(network) !== null;
}

/** Minimal ERC-20 transfer ABI, all we need to move USDC. */
export const ERC20_TRANSFER_ABI = [
  {
    name: "transfer",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;
