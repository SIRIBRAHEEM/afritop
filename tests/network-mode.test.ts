import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Order } from "@/lib/store";

const RECEIVER = "0x1111111111111111111111111111111111111111";
const TESTNET_RECEIVER = "0x2222222222222222222222222222222222222222";
const SENDER = "0x3333333333333333333333333333333333333333";
const TX_HASH = `0x${"a".repeat(64)}`;

const state = vi.hoisted(() => ({
  orders: new Map<string, Order>(),
  claimTxHash: vi.fn(async () => true),
  vendorVend: vi.fn(async () => ({
    delivered: true,
    ref: "vendor-ref",
    message: "Delivered by vendor.",
  })),
  verifyUsdcPayment: vi.fn(async () => ({ ok: true as const })),
}));

vi.mock("@/lib/store", () => ({
  addOrder: vi.fn(async (order: Order) => {
    state.orders.set(order.id, order);
    return order;
  }),
  getOrder: vi.fn(async (id: string) => state.orders.get(id)),
  updateOrder: vi.fn(async (id: string, patch: Partial<Order>) => {
    const current = state.orders.get(id);
    if (!current) return undefined;
    const updated = { ...current, ...patch };
    state.orders.set(id, updated);
    return updated;
  }),
  listOrders: vi.fn(async () => [...state.orders.values()]),
  claimTxHash: state.claimTxHash,
  claimFulfillment: vi.fn(async () => true),
  releaseFulfillment: vi.fn(async () => undefined),
  durableStoreRequired: vi.fn(() => false),
}));

vi.mock("@/lib/vendors", () => ({
  resolveVendor: vi.fn(() => ({ id: "test-vendor", vend: state.vendorVend })),
  canDeliver: vi.fn(() => false),
  strictDelivery: vi.fn(() => true),
}));

vi.mock("@/lib/vendors/codes", () => ({
  reloadlyBundle: vi.fn(() => undefined),
  vtpassServiceId: vi.fn(() => undefined),
}));

vi.mock("@/lib/vendors/reloadly", () => ({
  isReloadlyConfigured: vi.fn(() => false),
}));

vi.mock("@/lib/vendors/vtpass", () => ({
  isVtpassConfigured: vi.fn(() => false),
}));

vi.mock("@/lib/fx-rates", () => ({
  getFxRates: vi.fn(async () => ({
    rates: { NGN: 1500, GHS: 12, KES: 130, ZAR: 18 },
    source: "live" as const,
    fetchedAt: Date.now(),
  })),
  getPublicRates: vi.fn(async () => null),
}));

vi.mock("@/lib/circle", () => ({
  createCheckoutSession: vi.fn(async () => null),
  isCircleConfigured: vi.fn(() => false),
}));

vi.mock("@/lib/usdc-verify", () => ({
  verifyUsdcPayment: state.verifyUsdcPayment,
}));

import {
  ARC_MAINNET_CHAIN_ID,
  ARC_TESTNET_CHAIN_ID,
  getUsdcChainByNetwork,
  orderNetwork,
  parseArcNetwork,
  paymentReceiver,
} from "@/lib/chains";
import { POST as checkout } from "@/app/api/checkout/route";
import { POST as confirmUsdc } from "@/app/api/confirm-usdc/route";
import { GET as stats } from "@/app/api/stats/route";
import { recreateOrderFromClient } from "@/lib/order-recovery";

const originalReceiver = process.env.USDC_RECEIVER;
const originalTestnetReceiver = process.env.USDC_RECEIVER_TESTNET;

function order(overrides: Partial<Order> = {}): Order {
  return {
    id: "AT-TESTNETORDER1",
    createdAt: new Date().toISOString(),
    status: "pending_payment",
    service: "airtime",
    countryCode: "NG",
    provider: { id: "mtn", name: "MTN Nigeria", short: "MTN" },
    recipientLabel: "Phone",
    recipient: "+2348012345678",
    amountLocal: 1000,
    currency: "NGN",
    usdSubtotal: 0.65,
    fee: 0.05,
    usdTotal: 0.7,
    paymentMethod: "wallet",
    receiver: RECEIVER,
    network: "testnet",
    chainId: ARC_TESTNET_CHAIN_ID,
    ...overrides,
  };
}

function postJson(body: unknown): Request {
  return new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  state.orders.clear();
  state.claimTxHash.mockClear();
  state.claimTxHash.mockResolvedValue(true);
  state.vendorVend.mockClear();
  state.verifyUsdcPayment.mockClear();
  state.verifyUsdcPayment.mockResolvedValue({ ok: true });
  process.env.USDC_RECEIVER = RECEIVER;
  delete process.env.USDC_RECEIVER_TESTNET;
});

afterEach(() => {
  if (originalReceiver === undefined) delete process.env.USDC_RECEIVER;
  else process.env.USDC_RECEIVER = originalReceiver;
  if (originalTestnetReceiver === undefined) delete process.env.USDC_RECEIVER_TESTNET;
  else process.env.USDC_RECEIVER_TESTNET = originalTestnetReceiver;
});

describe("Arc network model", () => {
  it("defines mainnet and testnet with separate chains, RPCs and explorers", () => {
    const mainnet = getUsdcChainByNetwork("mainnet");
    const testnet = getUsdcChainByNetwork("testnet");

    expect(mainnet.chain.id).toBe(5042);
    expect(mainnet.chain.rpcUrls.default.http[0]).toBe("https://rpc.mainnet.arc.io");
    expect(mainnet.explorer).toBe("https://explorer.arc.io");
    expect(testnet.chain.id).toBe(5042002);
    expect(testnet.chain.rpcUrls.default.http[0]).toBe("https://rpc.testnet.arc.io");
    expect(testnet.explorer).toBe("https://explorer.testnet.arc.io");
    expect(testnet.usdc).toBe(mainnet.usdc);
  });

  it("parses only the two public modes", () => {
    expect(parseArcNetwork("mainnet")).toBe("mainnet");
    expect(parseArcNetwork("testnet")).toBe("testnet");
    expect(parseArcNetwork("ethereum")).toBeNull();
    expect(parseArcNetwork(undefined)).toBeNull();
  });

  it("fails safe toward testnet if an order record disagrees with itself", () => {
    expect(orderNetwork({ network: "mainnet", chainId: ARC_TESTNET_CHAIN_ID })).toBe(
      "testnet",
    );
    expect(orderNetwork({ network: "testnet", chainId: ARC_MAINNET_CHAIN_ID })).toBe(
      "testnet",
    );
    expect(orderNetwork({})).toBe("mainnet");
  });

  it("supports a separate testnet receiver and fails closed on a bad one", () => {
    expect(paymentReceiver("testnet")).toBe(RECEIVER);
    process.env.USDC_RECEIVER_TESTNET = TESTNET_RECEIVER;
    expect(paymentReceiver("testnet")).toBe(TESTNET_RECEIVER);
    expect(paymentReceiver("mainnet")).toBe(RECEIVER);
    process.env.USDC_RECEIVER_TESTNET = "not-an-address";
    expect(paymentReceiver("testnet")).toBeNull();
  });
});

describe("checkout network lock", () => {
  const body = {
    service: "airtime",
    countryCode: "NG",
    providerId: "mtn",
    recipient: "8012345678",
    amount: 1000,
  };

  it("creates a testnet order even when no live vendor is configured", async () => {
    const res = await checkout(postJson({ ...body, network: "testnet" }));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.network).toBe("testnet");
    expect(data.chainId).toBe(ARC_TESTNET_CHAIN_ID);
    // The client pays this server-priced total, never its own stale quote.
    expect(data.usdTotal).toBeGreaterThan(0);
    expect(data.usdTotal).toBe(state.orders.get(data.orderId)?.usdTotal);
    expect(state.orders.get(data.orderId)).toMatchObject({
      network: "testnet",
      chainId: ARC_TESTNET_CHAIN_ID,
      status: "pending_payment",
    });
  });

  it("still refuses the same mainnet airtime order with no live vendor", async () => {
    const res = await checkout(postJson({ ...body, network: "mainnet" }));

    expect(res.status).toBe(503);
    expect(state.orders.size).toBe(0);
  });

  it("rejects unknown networks and Circle checkout for testnet", async () => {
    expect((await checkout(postJson({ ...body, network: "base" }))).status).toBe(400);
    expect(
      (
        await checkout(
          postJson({ ...body, network: "testnet", paymentMethod: "circle" }),
        )
      ).status,
    ).toBe(400);
    expect(state.orders.size).toBe(0);
  });

  it("refuses to reuse a pending mainnet order whose route went dark", async () => {
    const existing = order({
      id: "AT-MAINNETPENDING1",
      network: "mainnet",
      chainId: ARC_MAINNET_CHAIN_ID,
    });
    state.orders.set(existing.id, existing);

    const res = await checkout(postJson({ orderId: existing.id, network: "mainnet" }));

    expect(res.status).toBe(503);
  });

  it("cannot relabel a pending order by reusing it on the other network", async () => {
    const existing = order();
    state.orders.set(existing.id, existing);

    const res = await checkout(
      postJson({ orderId: existing.id, network: "mainnet" }),
    );

    expect(res.status).toBe(409);
    expect(state.orders.get(existing.id)?.network).toBe("testnet");
  });
});

describe("confirmation network lock", () => {
  it("rejects a testnet transaction for a mainnet order before verification", async () => {
    const existing = order({
      id: "AT-MAINNETORDER1",
      network: "mainnet",
      chainId: ARC_MAINNET_CHAIN_ID,
    });
    state.orders.set(existing.id, existing);

    const res = await confirmUsdc(
      postJson({
        orderId: existing.id,
        txHash: TX_HASH,
        chainId: ARC_TESTNET_CHAIN_ID,
        sender: SENDER,
      }),
    );

    expect(res.status).toBe(422);
    expect(state.verifyUsdcPayment).not.toHaveBeenCalled();
    expect(state.vendorVend).not.toHaveBeenCalled();
  });

  it("rejects a mainnet transaction for a testnet order", async () => {
    const existing = order();
    state.orders.set(existing.id, existing);

    const res = await confirmUsdc(
      postJson({
        orderId: existing.id,
        txHash: TX_HASH,
        chainId: ARC_MAINNET_CHAIN_ID,
        sender: SENDER,
      }),
    );

    expect(res.status).toBe(422);
    expect(state.verifyUsdcPayment).not.toHaveBeenCalled();
    expect(state.vendorVend).not.toHaveBeenCalled();
  });

  it("confirms testnet as simulated delivery and never calls the vendor", async () => {
    const existing = order();
    state.orders.set(existing.id, existing);

    const res = await confirmUsdc(
      postJson({
        orderId: existing.id,
        txHash: TX_HASH,
        chainId: ARC_TESTNET_CHAIN_ID,
        sender: SENDER,
      }),
    );
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.order).toMatchObject({
      status: "delivered",
      simulated: true,
      network: "testnet",
      chainId: ARC_TESTNET_CHAIN_ID,
    });
    expect(data.order.message).toContain("Delivered on Arc Testnet");
    expect(state.claimTxHash).toHaveBeenCalledWith(
      TX_HASH,
      existing.id,
      ARC_TESTNET_CHAIN_ID,
    );
    expect(state.vendorVend).not.toHaveBeenCalled();
  });

  it("still calls the vendor for a confirmed mainnet order", async () => {
    const existing = order({
      id: "AT-MAINNETORDER2",
      network: "mainnet",
      chainId: ARC_MAINNET_CHAIN_ID,
    });
    state.orders.set(existing.id, existing);

    const res = await confirmUsdc(
      postJson({
        orderId: existing.id,
        txHash: TX_HASH,
        chainId: ARC_MAINNET_CHAIN_ID,
        sender: SENDER,
      }),
    );
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.order).toMatchObject({ status: "delivered", simulated: false });
    expect(state.vendorVend).toHaveBeenCalledTimes(1);
  });
});

describe("recovery and public stats", () => {
  it("recovers a testnet order only for the matching chain", async () => {
    const clientOrder = {
      id: "AT-RECOVEREDTEST1",
      service: "airtime",
      countryCode: "NG",
      providerId: "mtn",
      recipient: "8012345678",
      amountLocal: 1000,
      usdTotal: 0.7,
      network: "testnet",
      chainId: ARC_TESTNET_CHAIN_ID,
    };

    const recovered = await recreateOrderFromClient(
      clientOrder.id,
      clientOrder,
      "testnet",
    );
    expect(recovered).toMatchObject({
      network: "testnet",
      chainId: ARC_TESTNET_CHAIN_ID,
    });

    const mismatched = await recreateOrderFromClient(
      "AT-RECOVEREDTEST2",
      { ...clientOrder, id: "AT-RECOVEREDTEST2" },
      "mainnet",
    );
    expect(mismatched).toBeUndefined();
  });

  it("excludes testnet deliveries from public stats", async () => {
    state.orders.set(
      "AT-MAINNETDONE1",
      order({
        id: "AT-MAINNETDONE1",
        status: "delivered",
        simulated: false,
        network: "mainnet",
        chainId: ARC_MAINNET_CHAIN_ID,
      }),
    );
    state.orders.set(
      "AT-TESTNETDONE1",
      order({ id: "AT-TESTNETDONE1", status: "delivered", simulated: true }),
    );

    const res = await stats();
    const data = await res.json();

    expect(data.allTime).toBe(1);
    expect(data.weekTotal).toBe(1);
  });

  it("buckets deliveries by UTC calendar day", async () => {
    const yesterday = new Date();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    yesterday.setUTCHours(23, 30, 0, 0);
    state.orders.set(
      "AT-YESTERDAY1",
      order({
        id: "AT-YESTERDAY1",
        status: "delivered",
        simulated: false,
        network: "mainnet",
        chainId: ARC_MAINNET_CHAIN_ID,
        createdAt: yesterday.toISOString(),
      }),
    );

    const data = await (await stats()).json();

    expect(data.buckets[5]).toBe(1);
    expect(data.buckets[6]).toBe(0);
  });
});
