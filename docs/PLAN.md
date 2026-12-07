# MVP build plan

Deliverable: a running local app, not a mock. Real schema, real rules engine, real UI,
seeded with plausible data so every screen is populated.

## Stack

| Layer | Choice | Why |
|---|---|---|
| Runtime | Bun 1.3 | `bun:sqlite` and `bun test` are built in — no native build on Windows |
| DB | SQLite (`bun:sqlite`) | one file, real SQL, zero ops |
| API | Hono | tiny, typed, runs on Bun without adapters |
| UI | React 19 + Vite + Tailwind 4 | fast dev loop, no framework overhead |
| Prices | Jupiter Price API v3, DexScreener fallback | public, no key |
| Quotes | Jupiter Swap quote API | public, no key |
| Wallet link | ed25519 signature verify (`tweetnacl` + `bs58`) | genuinely non-custodial |

## Non-goals for the MVP (stated, not forgotten)

- No real token transfers, no packet funding on-chain. Packet claims are ledgered in SQLite
  and marked `simulated: true`.
- No indexer. Positions are seeded / modelled, not read from RPC. The interface to a real
  indexer is one function (`getPositionFor`) so it can be swapped later.
- No auth provider. Identity is a device-scoped session cookie + optional wallet signature.
- No auto-copy execution. Rules and delay gates are enforced in the pre-trade card.

## Vertical slices

Each slice is done when it is visible in the running app, not when the file exists.

**S1 — schema + seed.** Tables for identity, wallets, calls, call updates, follows,
circles, members, packets, claims. Seed ~12 identities, 4 circles, ~60 calls across open /
won / invalidated / exited states, 6 packets. Acceptance: `bun run seed` then a query
returns populated track records with at least one banner-worthy sample size and one
insufficient-sample record.

**S2 — rules engine.** Pure functions, unit tested:
- `computeTrackRecord` — hit rate, avg win, avg loss, max drawdown, median hold,
  conviction-weighted score, time decay, sample gate, filters
- `evaluateCall` — invalidation / target / open
- `detectCircleAlpha` — 3+ distinct members, same token, inside window
- `canClaimPacket` — age, one-per-person, caps
- `buildPreTradeCard` — exit notice, reduction, liquidity, slippage, buy-blocked window
- `rankFeed` — quality ordering + "why shown" reason

Acceptance: `bun test` green, including tests that *fail* if the sample gate or the
one-claim-per-person rule is removed.

**S3 — API.** Feed, call detail, create call, circle list/detail, packet claim, profile,
follow toggle, pre-trade card, live price/quote proxy with graceful degradation.

**S4 — UI.** Feed, call detail, circles, circle detail, packets, profile, trade surface.
Dark, data-dense, tabular numerals, hairlines, one accent. Exit notices and invalidation
states are never visually quiet.

**S5 — verify.** Server boots, every route returns 200, seeded data renders, tests green,
independent review pass, and a written handoff.

## Locked zone

`tests/` and `docs/SPEC.md` are not edited to make something pass. If a test is wrong,
that goes to the human.
