# Afritop

Buy airtime, data bundles and prepaid electricity for Africa, paid in USDC from your own wallet. Right now that covers Nigeria, Ghana, Kenya and South Africa.

Payments settle on [Arc](https://docs.arc.io), Circle's stablecoin L1, and every transfer is verified on-chain before we deliver anything. Delivery runs through a small vendor layer (`lib/vendors`): [Reloadly](https://developers.reloadly.com) for airtime and data across all four countries and [VTPass](https://vtpass.com/documentation) for Nigerian prepaid electricity. [Africa's Talking](https://developers.africastalking.com) remains only as a temporary airtime fallback until Reloadly is live. See [what's real](#whats-real-whats-simulated).

Stack: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, viem.

## Getting started

```bash
npm install
cp .env.example .env.local
npm run dev
```

> **Arc Mainnet moves real money.** The public toggle also offers Arc
> Arc Testnet: test USDC, testnet delivery, and no vendor calls.
> Mainnet is the default. The app refuses to create a payable order unless
> a receiver is configured for the selected mode.

## Network

| Mode | Chain ID | RPC | Explorer | Delivery |
| --- | --- | --- | --- | --- |
| Arc Mainnet (default) | `5042` | `https://rpc.mainnet.arc.io` | [explorer.arc.io](https://explorer.arc.io) | Real vendor delivery |
| Arc Testnet | `5042002` | `https://rpc.testnet.arc.io` | [explorer.testnet.arc.io](https://explorer.testnet.arc.io) | Test USDC only |

USDC is `0x3600...0000` on both networks, through the ERC-20 interface at
6 decimals. Gas is paid in USDC through the native interface at 18 decimals.
Test USDC is available from [faucet.circle.com](https://faucet.circle.com).
A testnet link can be shared as `/buy?network=testnet`.

## How a payment works

1. Build a top-up in the Buy flow.
2. Hit **Pay with USDC**. Your wallet pops up right away, no redirect. Have several wallets installed? A picker lets you choose (EIP-6963). No wallet at all? The page tells you where to get one.
3. The app asks your wallet to switch to the selected Arc network (it adds the network if it is not there yet), then sends the exact USDC amount to the receiver.
4. Checkout locks the order to mainnet or testnet. We verify the transfer on that same chain (`/api/confirm-usdc`), checking recipient, amount and sender against public RPCs.
5. Mainnet orders go to the vendor layer. Testnet orders return a labelled simulated receipt and never call a vendor.

### Two decimals, two log streams

Arc's USDC has a native interface (18 decimals, used for gas) and an ERC-20 interface (6 decimals, `0x3600…`), sharing one balance. Two consequences that the code depends on:

- Every USDC amount we move is parsed against the **ERC-20 interface at 6 decimals**. Never mix the two - raw values are off by 10¹².
- A single `transfer()` emits **two** `Transfer` logs with the same topic0: the ERC-20 contract's 6-decimal log, and an [EIP-7708](https://docs.arc.io/arc/references/usdc-system-events) 18-decimal log from the system emitter `0xffff…FfE`. `lib/usdc-verify.ts` therefore matches on the **emitter address**, not just the topic. Matching on the topic alone would read the amount 10¹² times too large.

Also worth knowing: Arc's mempool silently drops any transaction whose `maxFeePerGas` is below **20 Gwei**. A dropped transaction produces no error receipt and never appears in a block, which is why verification distinguishes "not indexed yet" from "never seen at all".

## Environment variables

Copy `.env.example` into Vercel -> Project -> Settings -> Environment Variables. Everything marked required fails closed: without it the app refuses orders rather than taking money it can't deliver against.

| Variable | What it's for |
| --- | --- |
| `USDC_RECEIVER` | **Required.** Your EVM address for receiving mainnet USDC. Use a dedicated ops wallet. While unset, no mainnet order is payable. |
| `USDC_RECEIVER_TESTNET` | Optional separate receiver for testnet payments. When unset, testnet reuses `USDC_RECEIVER`; order records still keep the modes separate. |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | **Required.** Durable order store. The serverless filesystem is ephemeral, and the one-transaction-per-order replay guard reads from this store - without it a consumed `txHash` can be forgotten and replayed. |
| `AUTH_SECRET` | **Required.** Any long random string (`openssl rand -hex 32`). Signs the wallet session cookie. |
| `AT_API_KEY` / `AT_USERNAME` | **Temporary airtime fallback** - used only when Reloadly isn't configured. Delete once Reloadly is live (and remove `lib/africastalking.ts`). Without any airtime vendor, top-ups are refused - never credited as a simulation. |
| `AT_ENV` | `live` for production airtime, `sandbox` for testing. |
| `RELOADLY_CLIENT_ID` / `RELOADLY_CLIENT_SECRET` | **Airtime + data, all four countries.** Credentials from your Reloadly account. |
| `RELOADLY_ENV` | `live` for production. Anything else uses Reloadly's sandbox, which issues **fake** top-ups. |
| `RELOADLY_OPERATOR_IDS` / `RELOADLY_BUNDLES` | JSON operator/bundle ids from your Reloadly account (see `lib/vendors/codes.ts`). |
| `VTPASS_API_KEY` / `VTPASS_SECRET_KEY` | **Nigerian electricity.** VTPass debits *your* prefunded VTPass wallet, not the customer - keep it funded. |
| `VTPASS_ENV` | `live` for production; anything else uses the sandbox. |
| `VTPASS_FALLBACK_PHONE` / `VTPASS_SERVICE_IDS` | The contact phone VTPass requires on a vend, and JSON DISCO service ids. |
| `AFRITOP_REQUIRE_REAL_DELIVERY` | On by default: refuses any service with no live partner instead of taking real USDC for a simulated top-up. Set `false` only for local testing, never in production. |
| `CIRCLE_API_KEY` / `CIRCLE_ENV` / `CIRCLE_WEBHOOK_SECRET` | Optional mainnet hosted checkout. Leave unset for wallet payment only. Testnet never uses it. |
| `NEXT_PUBLIC_APP_URL` | Public base URL used for redirects. |

### Getting the vendor IDs

The `RELOADLY_OPERATOR_IDS`, `RELOADLY_BUNDLES` and `VTPASS_SERVICE_IDS` values are specific to your provider account. Two read-only scripts fetch the provider's reference data and print the exact JSON to paste into Vercel:

```bash
RELOADLY_CLIENT_ID=… RELOADLY_CLIENT_SECRET=… npm run explore:reloadly
VTPASS_API_KEY=… VTPASS_PUBLIC_KEY=… npm run explore:vtpass
```

Both only GET provider data - they never top up or vend. Review anything the Reloadly script marks `REVIEW` (data-bundle sizes vary per operator).

## What's real, what's simulated

- **Payments:** on-chain USDC verification (`/api/confirm-usdc`) via public RPCs on the Arc network locked into the order.
- **Airtime & data:** real through Reloadly across Nigeria, Ghana, Kenya and South Africa when live credentials and operator IDs are configured. Without a live vendor the order is refused before payment. Africa's Talking is only a temporary airtime fallback until Reloadly credentials are live.
- **Electricity:** real through VTPass in Nigeria when live keys and a funded wallet are configured (prepaid meter tokens). Ghana, Kenya and South Africa stay on the labelled simulated pipeline - Hubtel never documents where its prepaid token is returned, and Reloadly's bill payment API returns no token at all.
- **Arc Testnet:** every route can be tried with test USDC. Receipts and history are badged as testnet, public stats exclude testnet orders, and fulfilment branches before vendor resolution so no vendor is called.
- **Simulated mainnet routes:** any (country, service) with no live partner is labelled before payment and flagged `simulated: true`. Mainnet airtime is never simulated: with no vendor it fails so it can be refunded.
- **Exchange rates:** live, from the free ExchangeRate-API feed (open.er-api.com), with a 2% spread on top of mid-market. `lib/fx-rates.ts` serves a 5-minute cache, keeps serving the last good rates for up to 30 minutes during an outage, then **fails closed** (503) rather than pricing real orders off older rates.

## Ordering and safety model

- **Fail closed on payments.** `paymentReceiver(network)` returns `null` unless the receiver for that mode is a valid, spendable address. `/api/checkout` and `/api/confirm-usdc` return 503 in that case, and the UI disables the pay button. The testnet build fell back to a burn address; that fallback is gone, because on mainnet it destroys funds.
- **Fulfillment only follows verified payment.** `/api/confirm-usdc` checks the on-chain transfer before anything is delivered. There is no client-callable path that fulfils an order without payment.
- **A delivery we can't perform is a failure, not a success.** If airtime delivery isn't configured, the order is marked `failed` so it surfaces for a refund instead of being silently credited.
- **One transaction pays for one order.** A replay guard rejects a `txHash` already used by another order on the same Arc chain.
- **Network lock.** Checkout stores `network` and `chainId`. Confirmation rejects a transaction from the other Arc network, and fulfilment treats any testnet-marked order as simulated even if live vendors are configured.

## Project layout

```
app/
  page.tsx                    # landing page
  buy/                        # page.tsx (server: payment gate) + buy-flow.tsx (client)
  pay/[orderId]/              # connect wallet, pay USDC, confirm
  success/                    # receipt, electricity token, on-chain link
  transactions/               # order history, synced per wallet
  docs/                       # in-app documentation
  api/
    checkout/                 # validate and persist an order
    confirm-usdc/             # verify the transfer on-chain, then fulfil
    transactions/             # the signed-in wallet's history
    webhook/                  # Circle webhook, HMAC verified
    auth/                     # wallet sign-in and session endpoints
    stats/                    # delivery counts for the homepage chart
    fx-rates/                 # live USD to local-currency rates
lib/
  catalog.ts                  # countries, networks, distributors, bundles, delivery report types
  delivery.ts                 # server-computed live/simulated map, handed to client components
  vendors/                    # vending partners behind one interface
    index.ts                  #   registry + resolveVendor/canDeliver
    reloadly.ts               #   airtime + data (all countries)
    vtpass.ts                 #   Nigerian electricity
    codes.ts                  #   operator/service/bundle ids from env
  chains.ts                   # Arc mainnet/testnet config, USDC, receivers, payment guard
  usdc-verify.ts              # on-chain transfer verification (viem)
  africastalking.ts           # airtime client (fallback)
  circle.ts                   # optional Circle hosted checkout (deferred)
  fulfill.ts                  # payment to delivery pipeline
  fx.ts / fx-rates.ts         # pricing maths and the live rate feed
  store.ts                    # order store: Redis, then JSON file, then memory
components/
  PayPanel.tsx                # wallet connect / switch / pay / confirm UI
tests/                        # focused tests for the money paths
```

## Development

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm test            # vitest - payment guard, FX pricing, log selection
npm run build
```

## Notes

- Order history uses Upstash Redis. The JSON-file and in-memory fallbacks still exist for local development, but they are ephemeral on serverless hosts and must not be relied on in production - the replay guard depends on durable storage.
- Receipts are also saved in the browser, so they survive even when the server store comes up empty. Signing in with your wallet ties your history to an address instead of a device.
