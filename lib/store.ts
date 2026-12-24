import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { Redis } from "@upstash/redis";
import type { ServiceId } from "@/lib/catalog";
import { ARC_MAINNET_CHAIN_ID, type ArcNetwork } from "@/lib/chains";

export type OrderStatus =
  | "pending_payment"
  | "paid"
  | "processing"
  | "delivered"
  | "failed"
  | "cancelled";

export interface Order {
  id: string;
  createdAt: string;
  status: OrderStatus;
  service: ServiceId;
  countryCode: string;
  provider: { id: string; name: string; short: string };
  recipientLabel: string; // "Phone" | "Meter no."
  recipient: string;
  amountLocal: number;
  currency: string;
  usdSubtotal: number;
  fee: number;
  usdTotal: number;
  bundle?: { size: string; validity: string };
  bundleId?: string; // catalog bundle id - how the vendor layer finds the bundle code
  token?: string; // electricity recharge token
  /** Delivery was produced by our simulated pipeline, not a real vendor. */
  simulated?: boolean;
  providerRef?: string; // reference returned by the vendor
  paymentMethod: "wallet" | "circle" | "mock";
  receiver?: string; // USDC wallet receiver address (wallet payments)
  txHash?: string; // on-chain transaction hash (wallet payments)
  /** Arc mode locked in at checkout. Legacy orders without it are mainnet. */
  network?: ArcNetwork;
  chainId?: number; // Arc chain the order must be paid on
  wallet?: string; // payer's wallet address (lowercased) - enables cloud history per wallet
  message?: string;
}

/* Storage backends
 *
 * Primary: Upstash Redis (durable, serverless - set UPSTASH_REDIS_REST_URL
 * and UPSTASH_REDIS_REST_TOKEN). This is what makes "login with your wallet"
 * history actually persist in the cloud across devices and cold starts.
 *
 * Fallback: a local JSON file (or /tmp on Vercel/Netlify, or in-memory).
 * Ephemeral on serverless platforms - only used when Redis isn't configured.
 *  */

const redis =
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL,
        token: process.env.UPSTASH_REDIS_REST_TOKEN,
      })
    : null;

const orderKey = (id: string) => `order:${id}`;
const walletKey = (address: string) => `wallet:${address.toLowerCase()}:ids`;
const ALL_ORDERS_KEY = "orders:all";

/* Redis backend (atomic per-key ops - no read-modify-write races) */

async function redisAddOrder(order: Order): Promise<Order> {
  const pipeline = redis!.pipeline();
  pipeline.set(orderKey(order.id), order);
  pipeline.rpush(ALL_ORDERS_KEY, order.id);
  await pipeline.exec();
  return order;
}

async function redisGetOrder(id: string): Promise<Order | undefined> {
  const raw = await redis!.get<Order>(orderKey(id));
  return raw ?? undefined;
}

async function redisUpdateOrder(id: string, patch: Partial<Order>): Promise<Order | undefined> {
  const order = await redisGetOrder(id);
  if (!order) return undefined;
  const updated = { ...order, ...patch };
  await redis!.set(orderKey(id), updated);
  if (patch.wallet) {
    // Index under the payer's wallet so /api/transactions can list it.
    await redis!.sadd(walletKey(patch.wallet), id);
  }
  return updated;
}

async function redisListOrders(): Promise<Order[]> {
  const ids = await redis!.lrange(ALL_ORDERS_KEY, 0, -1);
  if (!ids.length) return [];
  const pipeline = redis!.pipeline();
  for (const id of ids) pipeline.get<Order>(orderKey(id));
  const raws = await pipeline.exec<Order[]>();
  return raws.filter((r): r is Order => Boolean(r));
}

/** Orders paid for by a given wallet address (the "cloud history" source). */
export async function listOrdersByWallet(address: string): Promise<Order[]> {
  if (!address) return [];
  if (redis) {
    const ids = await redis!.smembers(walletKey(address));
    if (!ids.length) return [];
    const pipeline = redis!.pipeline();
    for (const id of ids) pipeline.get<Order>(orderKey(id));
    const raws = await pipeline.exec<Order[]>();
    return raws
      .filter((r): r is Order => Boolean(r))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  // Fallback (file store): filter in-process by wallet.
  const all = await listOrders();
  const lower = address.toLowerCase();
  return all
    .filter((o) => o.wallet?.toLowerCase() === lower)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/* File backend (fallback) */

const DATA_DIR =
  process.env.VERCEL || process.env.NETLIFY
    ? path.join(os.tmpdir(), "afritop-data")
    : path.join(process.cwd(), "data");
const ORDERS_FILE = path.join(DATA_DIR, "orders.json");

let memoryStore: Order[] | null = null;

async function ensureFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(ORDERS_FILE);
  } catch {
    await fs.writeFile(ORDERS_FILE, "[]", "utf8");
  }
}

async function readOrders(): Promise<Order[]> {
  if (memoryStore) return memoryStore;
  try {
    await ensureFile();
    const raw = await fs.readFile(ORDERS_FILE, "utf8");
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  } catch (err) {
    console.warn("[store] filesystem unavailable. Using in-memory store", err);
    memoryStore = [];
    return memoryStore;
  }
}

async function writeOrders(orders: Order[]): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(ORDERS_FILE, JSON.stringify(orders, null, 2), "utf8");
  } catch (err) {
    console.warn("[store] filesystem unavailable. Keeping orders in memory", err);
    memoryStore = orders;
  }
}

/** In-process mutex so concurrent file-store requests can't clobber each other. */
let lock: Promise<unknown> = Promise.resolve();
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = lock.then(fn, fn);
  lock = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/* Public API (auto-routes to Redis when configured) */

export function addOrder(order: Order): Promise<Order> {
  if (redis) return redisAddOrder(order);
  return withLock(async () => {
    const orders = await readOrders();
    orders.unshift(order);
    await writeOrders(orders);
    return order;
  });
}

export function getOrder(id: string): Promise<Order | undefined> {
  if (redis) return redisGetOrder(id);
  return withLock(async () => {
    const orders = await readOrders();
    return orders.find((o) => o.id === id);
  });
}

export function updateOrder(id: string, patch: Partial<Order>): Promise<Order | undefined> {
  if (redis) return redisUpdateOrder(id, patch);
  return withLock(async () => {
    const orders = await readOrders();
    const idx = orders.findIndex((o) => o.id === id);
    if (idx === -1) return undefined;
    orders[idx] = { ...orders[idx], ...patch };
    await writeOrders(orders);
    return orders[idx];
  });
}

export function listOrders(): Promise<Order[]> {
  if (redis) return redisListOrders();
  return withLock(async () => readOrders());
}

/**
 * Whether the durable store is configured. In production the money routes
 * refuse orders without it: the file/memory fallbacks are per-instance on
 * serverless hosts, so orders and the tx replay guard would evaporate
 * between requests. Local development keeps the fallbacks.
 */
export function storeReady(): boolean {
  return redis !== null;
}

export function durableStoreRequired(): boolean {
  return process.env.NODE_ENV === "production" && !storeReady();
}

/* Atomic claims (replay guard + single fulfilment)
 *
 * Redis path uses SET NX so exactly one caller wins. The file/memory
 * fallback uses the in-process lock plus an in-process claim set, which
 * is correct for a single local process only - another reason production
 * requires Redis (see durableStoreRequired).
 */

const localTxClaims = new Map<string, string>();
const localFulfillClaims = new Map<string, number>();
const FULFILL_LOCK_TTL_MS = 120_000;

/**
 * Claim a txHash for one order on one Arc chain. Returns false when the
 * hash was already claimed by a different order on that chain. Hashes are
 * compared lowercased, so case variants cannot bypass the guard. The chain
 * is part of the key because mainnet and testnet are separate ledgers.
 */
export async function claimTxHash(
  txHash: string,
  orderId: string,
  chainId: number = ARC_MAINNET_CHAIN_ID,
): Promise<boolean> {
  const hash = txHash.toLowerCase();
  const claimKey = `${chainId}:${hash}`;
  if (redis) {
    // Orders created before the network toggle used an unscoped key. Honour
    // that claim too, so deploying the toggle cannot reopen a spent mainnet
    // transaction for a second order.
    if (chainId === ARC_MAINNET_CHAIN_ID) {
      const legacyOwner = await redis!.get<string>(`tx:${hash}`);
      if (legacyOwner && legacyOwner !== orderId) return false;
    }
    const key = `tx:${claimKey}`;
    const set = await redis!.set(key, orderId, { nx: true });
    if (set === "OK") return true;
    const owner = await redis!.get<string>(key);
    return owner === orderId;
  }
  return withLock(async () => {
    const owner = localTxClaims.get(claimKey);
    if (owner && owner !== orderId) return false;
    const orders = await readOrders();
    const used = orders.some(
      (o) =>
        o.id !== orderId &&
        o.txHash?.toLowerCase() === hash &&
        (o.chainId ?? ARC_MAINNET_CHAIN_ID) === chainId,
    );
    if (used) return false;
    localTxClaims.set(claimKey, orderId);
    return true;
  });
}

/**
 * Claim the right to fulfil an order, so concurrent confirm/webhook calls
 * cannot vend twice. The claim expires after a TTL so a crashed process
 * cannot lock an order forever. Always pair with releaseFulfillment.
 */
export async function claimFulfillment(orderId: string): Promise<boolean> {
  if (redis) {
    const set = await redis!.set(`fulfill-lock:${orderId}`, "1", {
      nx: true,
      ex: Math.floor(FULFILL_LOCK_TTL_MS / 1000),
    });
    return set === "OK";
  }
  const now = Date.now();
  const held = localFulfillClaims.get(orderId);
  if (held && now - held < FULFILL_LOCK_TTL_MS) return false;
  localFulfillClaims.set(orderId, now);
  return true;
}

export async function releaseFulfillment(orderId: string): Promise<void> {
  if (redis) {
    await redis!.del(`fulfill-lock:${orderId}`).catch(() => undefined);
    return;
  }
  localFulfillClaims.delete(orderId);
}
