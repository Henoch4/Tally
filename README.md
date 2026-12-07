# Tally

A social trading app for Solana where a call is a position, not a tweet.

Every post carries a thesis, a horizon and an invalidation level. Positions are disclosed,
exits are automatic and cannot be deleted, losses stay in the feed forever, and reputation
is bound to a person rather than a wallet — so burning a bad address resets nothing.

**Status:** working local MVP. Real schema, real rules engine, real UI, real Jupiter prices.
No funds move.

---

## Quick start

```bash
bun install
bun run seed      # ~66 calls, 10 identities, 4 circles, 6 packets
bun run dev       # API :3001 + Vite :5173
```

Open <http://localhost:5173>.

Production-ish single port:

```bash
bun run build && bun run start   # serves dist + API on :3001
```

Verify everything:

```bash
bun test                      # 36 domain tests (locked zone)
bun run scripts/smoke.ts      # 48 end-to-end API assertions against a running server
bun run typecheck
```

The demo user switcher in the left rail exists so you can test claim limits and
per-person rules as different identities. It is not authentication.

---

## The four primitives

| Primitive | What it is | Where it lives |
|---|---|---|
| **Call** | token, entry, size band, horizon, thesis, invalidation, optional target, visibility tier | `server/domain/calls.ts` |
| **Circle** | 5–150 person group with its own feed, leaderboard and reputation | `server/domain/circleAlpha.ts` |
| **Packet** | claimable token drop: equal / random / first-N / quiz / call | `server/domain/packets.ts` |
| **Track Record** | identity-bound reputation with decay, conviction weighting and sample gate | `server/domain/trackRecord.ts` |

Everything else — the pre-trade card, the ranking, the exit delay — is built from those.

---

## How the integrity rules are enforced

Each rule is a pure function with tests, not a UI convention.

| Rule | Implementation | Test |
|---|---|---|
| Dust and illiquid calls never count | `SIZE_WEIGHT.dust = 0`, `MIN_LIQUIDITY_USD` filter | `track record filters › dust…`, `illiquid…` |
| No reputation badge below sample floor | `MIN_SAMPLE = 5` → `sampleSufficient` | `no badge below the sample floor` |
| Losses are first-class | `worstCalls` returned alongside `bestCalls` | `losses are first-class` |
| Recent performance outranks stale | 45-day half-life decay per closed call | `time decay` |
| Size matters | conviction weight 0.5× small → 2× whale | `conviction weights size` |
| Alpha needs 3+ **distinct** members | per-member dedupe inside a sliding 72h window | `one member posting three times is NOT a consensus` |
| One packet claim per person | server-side, checked against `packet_claims` | `one claim per person` + smoke: second claim → 400 |
| Fresh accounts are gated | `minAccountAgeHours` per packet | smoke: new account → 400 |
| Large-holder exit blocks copies | `EXIT_DELAY_MINUTES = 45` → `buyEnabled: false` | `a whale exit 12 minutes ago blocks the buy button` |
| Paid promotion is disclosed | `paidPromotion` + required `promotionNote` | `paid promotion without a note is rejected` |
| Ranking is explainable | every feed item carries `reasons[]` | `every ranked item explains itself` |
| Wallets are not doxxed | addresses masked unless viewer is the owner | smoke: profile masking |

The tests were mutation-checked: setting `MIN_SAMPLE = 0`, `EXIT_DELAY_MINUTES = 0` and
`MAX_CLAIMS_PER_USER = 99` produced 6 targeted failures, then were reverted. A suite that
cannot fail is decoration.

---

## Architecture

```
server/
  index.ts            Hono API — every route, session cookie, price refresh
  db.ts               bun:sqlite schema, mappers, typed queries
  seed.ts             deterministic seed, entry prices anchored to the live feed
  domain/             pure rules — no DB, no framework, unit tested
    calls.ts          validation + invalidation/target resolution
    trackRecord.ts    metrics, filters, decay, drawdown
    circleAlpha.ts    consensus detection
    packets.ts        claim gates
    pretrade.ts       the "before you buy" card and the exit delay
    rank.ts           quality ranking + why-shown reasons
  solana/
    prices.ts         Jupiter Price v3 → DexScreener fallback, timeout + degrade
    wallets.ts        ed25519 nonce-signature verification (tweetnacl)
src/
  pages/              Feed, CallDetail, Circles, CircleDetail, Packets, Profile
  components/         CallCard, ui primitives
tests/domain.test.ts  locked zone
scripts/smoke.ts      end-to-end assertions against the running API
```

Stack: Bun 1.3 · `bun:sqlite` · Hono · React 19 · Vite · Tailwind 4. No auth provider, no
ORM, no state library — each would be a dependency earning nothing at this size.

---

## Non-custodial by construction

- The server holds no keys and has no signing code path.
- Linking a wallet requires an ed25519 signature over a server nonce
  (`server/solana/wallets.ts`). A forged signature is rejected — smoke-tested.
- A wallet can belong to exactly one identity. Identities are not transferable.
- One-tap trade returns a **Jupiter quote and deeplink**; the swap is signed in the user's
  own wallet. Tally never broadcasts.

---

## What is deliberately stubbed

Stated here so nobody discovers it in a demo:

- **Packet claims are ledgered, not settled on-chain.** The UI says so on every claim.
- **No indexer.** Positions and exits come from the seed or from the app's own actions, not
  from RPC. The seam is one function (`getPositionFor`), so an indexer drops in later.
- **Entry prices are seeded** (anchored to live prices at seed time). Live refresh updates
  `currentPrice` and auto-resolves calls that cross their invalidation or target.
- **No auth provider.** Session is a cookie holding an identity id, with a switcher for demo.
- **Auto-copy does not execute.** Follows produce mirror alerts; the delay and disclosure
  rules are enforced on the pre-trade card, which is where an auto-copy path would sit.

---

## Next, in order

1. Helius/webhook indexer for real positions and observed exits, replacing the seed seam.
2. Real packet settlement: escrow program or a custodial float with a published reserve.
3. Circle membership flows (invite, request approval, paid checkout with the paywall rule).
4. Feed pagination + cursor; the current endpoint returns everything.
5. Rate limiting and a real auth layer before anything is exposed beyond localhost.
