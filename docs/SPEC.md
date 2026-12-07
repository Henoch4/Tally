# Tally — Social Trading on Solana

Source: user spec, 2026-12-07. This document is the system of record for the MVP.
If code disagrees with this file, the code is wrong (or the spec gets amended deliberately).

## Problem

Three products each solve one third of the problem and fail at the other two:

- **Social feeds (X)** — reach, but engagement ranks above truth, claims are unverifiable,
  and nobody ever posts the losing trade.
- **Trade terminals** — execution, but zero accountability and no discovery.
- **Group chats (Telegram/Discord)** — trust and density, but no record, no structure,
  and the loudest voice wins.

Tally closes the loop: information → execution → accountability → reputation → back into
information.

## Four primitives

Everything else is built from these.

### 1. Call

A post tied to a verified wallet position.

| Field | Rule |
|---|---|
| token | Solana mint address |
| entry | price at time of call |
| size band | dust / small / medium / large / whale — never an exact amount |
| timestamp | server-stamped, not client-supplied |
| thesis | **required**, minimum length. Not free-form shilling. |
| horizon | scalp / swing / long-term |
| invalidation | **required** price level |
| target | optional, powers Call packets |

**Auto-posted updates, not optional:**

- invalidation hit → call marked wrong, stays visible
- target hit → marked right
- poster reduces position → "caller reduced 40%" notice
- poster exits fully → "caller exited" notice, **cannot be disabled**
- price checks posted on a cadence while open

A call that goes wrong stays visible as wrong. This kills the "50x'd" claim problem
and the silent-abandon problem.

**Disclosure:** every call shows whether the poster still holds the token and a size band.
Large-holder posters get a delay window between their on-chain exit and when copiers'
one-tap buy is enabled (default 45 min), or at minimum a visible warning on the button.

**Paid promotion** must be tagged on-chain via the app. Untagged paid promotion is bannable.

### 2. Circle

A small group, roughly 5–150 people.

- Own feed, watchlist, internal leaderboard
- Roles: owner, mods, members
- Members see each other's circle-only calls
- **Circle Alpha:** when 3+ members independently call the same token inside a window,
  surface it as a consensus signal. Group-chat intuition, made visible and hard to fake.
- **Circle reputation:** the circle itself has a track record, so good circles attract
  members and shady ones can't hide.
- **Paid circles** allowed only with the owner's Track Record visible at the paywall.
  No hiding losses behind a subscription.

### 3. Packet

A claimable token drop into a circle or public event (the red packet).

Variants: **equal split**, **random split**, **first N**, **quiz** (claim by answering a
question about a thesis), **streak** (rewards daily activity), **call** (poster funds a
packet that pays out if the call hits target — a social bet).

Anti-abuse: minimum account age, one claim per person, packet size limits on new accounts.

Purpose: daily habit, onboarding, and reducing wallet-funding friction. Sybil farming is
handled with claim limits, not trust.

### 4. Track Record

Portable, **identity-bound** reputation built from all of a person's Calls.

- **Identity-bound, not wallet-bound.** Tied to a person (device + social + optional light
  verification). Abandoning a bad wallet resets nothing.
- **Wallet linking.** Users link all wallets they want counted. Wallets moving funds to
  linked ones get flagged.
- **Metrics beyond PnL:** hit rate, average win vs average loss, max drawdown, median
  holding time, conviction-weighted score (real size counts more than dust).
- **Filters:** tiny positions and illiquid tokens don't count — blocks wash trading and
  dust farming.
- **Time decay:** recent performance weighs more. Minimum sample size before any badge.
- **Losses are first-class:** worst calls display next to best calls.

## Tiered visibility

Every call is Public, Circle-only, or Private. Poster-controlled. Default never reveals raw
wallet addresses publicly — handle + stats only.

## Discovery

Public feed ranks by **verified quality**, not engagement: Track Record score, call
freshness, circle endorsements. Not likes.

Following a strong caller offers **mirror alerts** rather than auto-copy at first.

A **"why this is shown"** label on every recommendation.

## Execution

One-tap trade on any Call. Pre-trade card shows: caller's size band, whether they've
exited, liquidity depth, slippage. The friction is deliberate — a two-second
"this caller sold 40% an hour ago" check prevents the worst copy-dump.

**Non-custodial.** The app never holds keys and never signs. It builds a quote and hands
the transaction to the user's wallet.

## The daily loop

Open app → packet notifications from circles → Circle Alpha and calls from strong records
→ read the thesis → one-tap trade → automatic updates as the call plays out → outcome
feeds back into reputation.

## Risk register

| Risk | Handled by |
|---|---|
| Exit liquidity | disclosure, exit notices, delay window, pre-trade card |
| Gaming records | identity-bound rep, wallet linking, size/liquidity filters, time decay |
| Paid shilling | mandatory tagging, Track Record visible at paywall |
| Doxxing | tiered visibility, hidden raw wallets |
| Cold start | circles as the entry point, packets for density |
| Sybil / packet farming | claim limits, account age, one claim per person |
