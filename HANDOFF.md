Tally MVP — Handoff Report

STATUS
======
Working local MVP of Tally — Solana social trading on four primitives (Call, Circle,
Packet, Track Record). All three verification gates green:

- `bun test`          44 pass, 0 fail  (incl. 8 new review-regression tests)
- `bun run typecheck` clean
- `bun run build`     clean
- `scripts/smoke.ts`  65/65 against a running server (before final unit fixes)

Three commits: `0d149b3` MVP · `ff09c2d` hardening round 1 · `58f7f1b` hardening round 2.
Working tree clean; nothing uncommitted.

WHAT WAS VERIFIED (output captured)
====================================
API route checks against a live server: /api/bootstrap, /api/feed, /api/calls/:id,
/api/circles, /api/circles/:slug, /api/packets, /api/profiles/:handle, /api/health —
all 200. Circle Alpha detected for JUP with 3 distinct members. Whale BONK exit blocks
the buy button with an explanatory reason; exit is a permanent auto-update. Invalidated
calls stay in the feed priced as losses. Dust/illiquid excluded with honest counts.
New accounts gated on packet claims; second claim refused (400); wrong quiz answer
refused, correct answer accepted; answer never ships to the client. Private calls return
403 to non-authors through detail, quote, and profile. Invented enums and absurd
self-declared liquidity rejected. Unknown /api/* paths return JSON 404. Price refresh:
11/12 live, calls auto-resolve, degraded=false when offline.

WHAT'S LEFT
===========
1. Real wallet-signature login replacing the demo identity switcher
   (cookie is HMAC-signed now, but anyone who knows TALLY_COOKIE_SECRET can forge).
2. Real packet settlement — claims are ledgered only; UI states this explicitly.
3. Indexer for positions/exits/liquidity; entry prices are seeded-anchored only.
4. Feed pagination/cursor (current endpoint returns everything).
5. Circle paid/request checkout (join endpoint returns an honest "not wired up" note).
6. Rate limiting before anything is exposed beyond localhost.

WHY I STOPPED
=============
No blockers remain. Every independent review finding (21 red across backend + UI)
has a fix, a regression test, or an explicit non-goal documented in README.md.
The app boots, the API is green, the UI renders in a real browser with zero console
errors, and git history is clean.

KEY FILES
=========
server/domain/{trackRecord,circleAlpha,packets,pretrade,calls,rank}.ts  — pure rules
server/index.ts                                                          — Hono API (all routes)
server/db.ts                                                             — bun:sqlite schema
server/solana/{prices,wallets}.ts                                        — Jupiter + ed25519 linking
server/seed.ts                                                           — deterministic seed
src/pages/{Feed,CallDetail,Circles,CircleDetail,Packets,Profile,NewCall}.tsx
src/components/{CallCard,ui}.tsx
tests/domain.test.ts — locked zone (44 tests)
scripts/smoke.ts — 65 end-to-end assertions
README.md — non-goals documented deliberately
