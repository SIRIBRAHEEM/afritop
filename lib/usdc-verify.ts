import {
  createPublicClient,
  http,
  hexToBigInt,
  parseUnits,
  type Hash,
} from "viem";
import { ARC_SYSTEM_EMITTER, type UsdcChain } from "@/lib/chains";

// keccak256("Transfer(address,address,uint256)")
export const TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

/** The minimum shape of a receipt log we care about. */
export interface TransferLogLike {
  address: string;
  topics: readonly (string | undefined)[];
  data?: string;
}

/**
 * Picks the *ERC-20* USDC `Transfer` log out of a receipt.
 *
 * Matching the emitter address (not just topic0) is the whole point: on Arc a
 * single `transfer()` emits the 6-decimal ERC-20 log AND an 18-decimal EIP-7708
 * log from the system emitter, sharing the same topic0. Picking the wrong one
 * reads the amount 10^12 times too large.
 *
 * Pure and exported so it can be tested without touching a network.
 */
export function selectUsdcTransferLog<T extends TransferLogLike>(
  logs: readonly T[],
  usdcAddress: string,
): T | undefined {
  const target = usdcAddress.toLowerCase();
  return logs.find(
    (l) => l.address.toLowerCase() === target && l.topics[0]?.toLowerCase() === TRANSFER_TOPIC,
  );
}

/**
 * All ERC-20 USDC Transfer logs in a receipt (emitter-matched, so the
 * 18-decimal system-emitter log is never included).
 */
export function selectUsdcTransferLogs<T extends TransferLogLike>(
  logs: readonly T[],
  usdcAddress: string,
): T[] {
  const target = usdcAddress.toLowerCase();
  return logs.filter(
    (l) => l.address.toLowerCase() === target && l.topics[0]?.toLowerCase() === TRANSFER_TOPIC,
  );
}

/**
 * Total USDC (6-decimal base units) transferred to `to` across every
 * ERC-20 Transfer log in the receipt. Batched transactions can carry
 * several transfers; judging only the first log wrongly rejects them.
 * Returns null when a matching log has undecodable data.
 */
export function sumUsdcTransfersTo(
  logs: readonly TransferLogLike[],
  usdcAddress: string,
  to: string,
): { total: bigint; froms: string[] } | null {
  const wanted = to.toLowerCase();
  let total = BigInt(0);
  const froms: string[] = [];
  for (const log of selectUsdcTransferLogs(logs, usdcAddress)) {
    if (addrFromTopic(log.topics[2]) !== wanted) continue;
    if (!log.data || log.data === "0x") return null;
    try {
      total += hexToBigInt(log.data as `0x${string}`);
    } catch {
      return null;
    }
    froms.push(addrFromTopic(log.topics[1]));
  }
  return { total, froms };
}

export interface VerifyResult {
  ok: boolean;
  reason?: string;
  /** The transaction exists on-chain but reverted (receipt status 0x0).
   *  No USDC moved, so the order can be closed as failed instead of
   *  spinning in "confirming" forever. */
  txFailed?: boolean;
  value?: bigint;
  from?: string;
  to?: string;
}

function addrFromTopic(topic: string | undefined): string {
  if (!topic || topic.length < 42) return "";
  return `0x${topic.slice(26).toLowerCase()}`;
}

/**
 * Verifies that a USDC transfer happened on-chain:
 *  - transaction succeeded
 *  - a Transfer log exists on the USDC contract for this chain
 *  - the recipient matches `expectedTo`
 *  - the transferred value is >= `expectedAmount` (USD, converted to 6-decimals)
 *  - (optional) the sender matches `sender`
 *
 * Arc emits TWO `Transfer` logs per ERC-20 `transfer()`: the contract's own
 * 6-decimal log from the USDC address, and an EIP-7708 18-decimal log from the
 * system emitter (`ARC_SYSTEM_EMITTER`). We match on the emitter address, not
 * just the topic, so the 18-decimal value can never be read as a 6-decimal
 * amount - the two differ by 10^12.
 */
export async function verifyUsdcPayment(opts: {
  chain: UsdcChain;
  txHash: string;
  expectedTo: string;
  expectedAmountUsd: string;
  sender?: string;
  attempts?: number;
}): Promise<VerifyResult> {
  const rpcs = opts.chain.chain.rpcUrls.public.http;
  const attempts = opts.attempts ?? 4;
  // Distinguishes "broadcast but not visible yet" (indexing lag) from "we never
  // saw it at all", which is what a fee-below-floor drop looks like.
  let txSeen = false;

  for (const rpc of rpcs) {
    for (let i = 0; i < attempts; i++) {
      try {
        const publicClient = createPublicClient({
          chain: opts.chain.chain,
          transport: http(rpc, { retryCount: 1 }),
        });
        const receipt = await publicClient.getTransactionReceipt({ hash: opts.txHash as Hash });
        txSeen = true;

        if (receipt.status !== "success") {
          return { ok: false, txFailed: true, reason: "The transaction failed on-chain." };
        }

        // Guard against a misconfigured `usdc` address pointing at Arc's system
        // emitter, whose logs are 18-decimal.
        if (opts.chain.usdc.toLowerCase() === ARC_SYSTEM_EMITTER.toLowerCase()) {
          return {
            ok: false,
            reason: "Misconfigured USDC address: that is Arc's 18-decimal system emitter.",
          };
        }

        const logs = selectUsdcTransferLogs(receipt.logs, opts.chain.usdc);
        if (!logs.length) {
          return { ok: false, reason: "No USDC transfer found in that transaction." };
        }

        // Sum every transfer to the receiver (batched txs carry several).
        // Undecodable log data is a definitive failure, not a retryable
        // "not indexed yet" - retrying it would never succeed.
        const summed = sumUsdcTransfersTo(receipt.logs, opts.chain.usdc, opts.expectedTo);
        if (!summed) {
          return { ok: false, reason: "Couldn't read the USDC transfer in that transaction." };
        }
        const to = opts.expectedTo.toLowerCase();
        const from = summed.froms[0] ?? "";
        const value = summed.total;
        const expected = parseUnits(opts.expectedAmountUsd, 6);

        if (value === BigInt(0)) {
          return { ok: false, reason: "The payment went to the wrong address." };
        }
        if (value < expected) {
          return { ok: false, reason: "The transferred amount is below the order total." };
        }
        if (opts.sender && !summed.froms.includes(opts.sender.toLowerCase())) {
          return { ok: false, reason: "The transaction sender doesn't match the connected wallet." };
        }

        return { ok: true, value, from, to };
      } catch {
        // Transaction not indexed yet - wait briefly and retry. Arc finalizes
        // in under a second, but public RPCs can lag a moment on indexing.
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  }

  return {
    ok: false,
    reason: txSeen
      ? `Couldn't confirm the transaction on ${opts.chain.label}. It may still be settling. Wait a moment and try again.`
      : `Couldn't find that transaction on ${opts.chain.label}. It may not have been included - Arc's mempool drops any transaction whose maxFeePerGas is below 20 Gwei, and a dropped transaction never appears on-chain. Check the explorer; if it isn't there, raise the fee in your wallet and pay again.`,
  };
}
