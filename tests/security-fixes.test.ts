import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeMeter, normalizeRecipient, uid } from "@/lib/utils";
import { sumUsdcTransfersTo, TRANSFER_TOPIC } from "@/lib/usdc-verify";
import { ARC_SYSTEM_EMITTER, ARC_USDC } from "@/lib/chains";

const savedOrders: unknown[] = [];
vi.mock("@/lib/store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/store")>();
  return {
    ...actual,
    addOrder: vi.fn(async (order: unknown) => {
      savedOrders.push(order);
      return order;
    }),
  };
});

vi.mock("@/lib/fx-rates", () => ({
  getFxRates: vi.fn(async () => ({
    rates: { NGN: 1500, GHS: 12, KES: 130, ZAR: 18 },
    source: "live" as const,
    fetchedAt: Date.now(),
  })),
  getPublicRates: vi.fn(async () => null),
}));

import { recreateOrderFromClient } from "@/lib/order-recovery";
import { canDeliver } from "@/lib/vendors";

const MANAGED = [
  "USDC_RECEIVER",
  "RELOADLY_CLIENT_ID",
  "RELOADLY_CLIENT_SECRET",
  "RELOADLY_ENV",
  "VTPASS_API_KEY",
  "VTPASS_SECRET_KEY",
  "VTPASS_FALLBACK_PHONE",
  "VTPASS_SERVICE_IDS",
  "VTPASS_ENV",
  "AT_API_KEY",
  "AT_USERNAME",
  "AT_ENV",
  "AFRITOP_REQUIRE_REAL_DELIVERY",
];
const original = new Map(MANAGED.map((k) => [k, process.env[k]]));

afterEach(() => {
  vi.unstubAllEnvs();
  for (const k of MANAGED) {
    const v = original.get(k);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  savedOrders.length = 0;
});

function clearVendors(): void {
  for (const k of MANAGED) delete process.env[k];
  process.env.USDC_RECEIVER = "0x1111111111111111111111111111111111111111";
  // These tests exercise repricing, not the delivery gate (covered in
  // vendors.test.ts). Strict delivery is on by default now, so opt out
  // here to let simulated routes through the recovery path.
  process.env.AFRITOP_REQUIRE_REAL_DELIVERY = "false";
}

describe("uid", () => {
  it("generates long unguessable ids with no timestamp prefix", () => {
    const ids = new Set(Array.from({ length: 200 }, () => uid("AT")));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^AT-[A-Z2-9]{16}$/);
  });
});

describe("normalizeRecipient", () => {
  it("keeps meter numbers as digits only (no phone prefix, no zero strip)", () => {
    expect(normalizeMeter("0451 234-5678")).toBe("04512345678");
    expect(normalizeRecipient("electricity", "+234", "04512345678")).toBe("04512345678");
  });

  it("still normalizes phones to international format", () => {
    expect(normalizeRecipient("airtime", "+234", "0801 234 5678")).toBe("+2348012345678");
  });
});

function transferLog(to: string, from: string, valueHex: string, emitter: string = ARC_USDC) {
  const topic = (addr: string) => `0x${"0".repeat(24)}${addr.slice(2).toLowerCase()}`;
  return { address: emitter, topics: [TRANSFER_TOPIC, topic(from), topic(to)], data: valueHex };
}

describe("sumUsdcTransfersTo", () => {
  const receiver = "0x2222222222222222222222222222222222222222";
  const sender = "0x3333333333333333333333333333333333333333";

  it("sums batched transfers to the receiver", () => {
    const logs = [
      transferLog(receiver, sender, "0x0f4240"), // 1.0 USDC
      transferLog(receiver, sender, "0x07a120"), // 0.5 USDC
      transferLog("0x4444444444444444444444444444444444444444", sender, "0x0f4240"),
    ];
    const summed = sumUsdcTransfersTo(logs, ARC_USDC, receiver);
    expect(summed?.total).toBe(BigInt(1_500_000));
    expect(summed?.froms).toEqual([sender, sender]);
  });

  it("never counts the 18-decimal system emitter log", () => {
    const logs = [
      transferLog(receiver, sender, "0x0f4240"),
      transferLog(receiver, sender, "0x0de0b6b3a7640000", ARC_SYSTEM_EMITTER),
    ];
    const summed = sumUsdcTransfersTo(logs, ARC_USDC, receiver);
    expect(summed?.total).toBe(BigInt(1_000_000));
  });

  it("returns null on undecodable data instead of throwing", () => {
    const logs = [transferLog(receiver, sender, "0x")];
    expect(sumUsdcTransfersTo(logs, ARC_USDC, receiver)).toBeNull();
  });
});

describe("production sandbox gate", () => {
  it("sandbox vendor credentials do not count as live in production", () => {
    clearVendors();
    vi.stubEnv("NODE_ENV", "production");
    process.env.RELOADLY_CLIENT_ID = "id";
    process.env.RELOADLY_CLIENT_SECRET = "secret";
    // RELOADLY_ENV unset means sandbox.
    expect(canDeliver("airtime", "NG")).toBe(false);
    process.env.RELOADLY_ENV = "live";
    expect(canDeliver("airtime", "NG")).toBe(true);
  });

  it("sandbox stays available outside production for local testing", () => {
    clearVendors();
    process.env.RELOADLY_CLIENT_ID = "id";
    process.env.RELOADLY_CLIENT_SECRET = "secret";
    expect(canDeliver("airtime", "NG")).toBe(true);
  });
});

describe("recreateOrderFromClient repricing", () => {
  const base = {
    id: "AT-TESTORDER1",
    service: "electricity",
    countryCode: "GH",
    providerId: "ecg",
    providerName: "Forged Name",
    providerShort: "FAKE",
    recipient: "04512345678",
    amountLocal: 100,
    currency: "GHS",
    usdTotal: 8.63,
  };

  it("rebuilds a valid order with catalog provider and meter intact", async () => {
    clearVendors();
    const order = await recreateOrderFromClient(base.id, { ...base });
    expect(order).toBeDefined();
    expect(order?.recipient).toBe("04512345678");
    expect(order?.provider.id).toBe("ecg");
    expect(order?.provider.name).not.toBe("Forged Name");
    expect(order?.usdTotal).toBe(8.63);
  });

  it("rejects a forged tiny total for a large face value", async () => {
    clearVendors();
    const order = await recreateOrderFromClient(base.id, {
      ...base,
      amountLocal: 10000,
      usdTotal: 0.05,
    });
    expect(order).toBeUndefined();
    expect(savedOrders).toHaveLength(0);
  });

  it("rejects face values above the catalog maximum", async () => {
    clearVendors();
    const order = await recreateOrderFromClient(base.id, {
      ...base,
      amountLocal: 999999,
      usdTotal: 8.63,
    });
    expect(order).toBeUndefined();
  });

  it("rejects unknown providers and bad meters", async () => {
    clearVendors();
    expect(
      await recreateOrderFromClient(base.id, { ...base, providerId: "nope" }),
    ).toBeUndefined();
    expect(
      await recreateOrderFromClient(base.id, { ...base, recipient: "12" }),
    ).toBeUndefined();
  });
});
