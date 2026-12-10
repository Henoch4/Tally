# Tally — UI/UX Redesign Brief

**Product:** Tally — Solana social trading app (Calls, Circles, Packets, Track Record)
**Audience:** Designer delivering UI/UX for MVP refinement
**Status:** Forwardable — hand this directly to the design resource

---

## 1. Product context

Tally is a non-custodial social trading application on Solana. Users post trading calls (thesis + horizon + invalidation), join paid or free circles, claim token packets, and build an identity-bound, conviction-weighted track record.

**Core constraint:** This is a financial-grade record-keeping tool, not a casino. No engagement bait, no like counts, no flashing P&L, no fake urgency. Every element must earn its place by being useful.

**Existing stack:** React 19 + Vite + Tailwind 4, Hono API, bun:sqlite. Wallet adapter already integrated (Phantom + Solflare via `@solana/wallet-adapter-react`). Real ed25519 signature verification on the server. Seeded data in dev; real indexer + settlement on Devnet.

---

## 2. Design principles

| Principle | Meaning for the UI |
|---|---|
| One loud idea per screen | Each page has a single primary action or focal point. Nothing competes for attention. |
| Quiet precision | Dense information is allowed; visual noise is not. Hairlines over shadows. |
| Financial-grade trust | Layout should read like a ledger or terminal, not a social feed. Clean typography, aligned numbers, clear states. |
| Progressive disclosure | Secondary info (risk details, trail history, packet mechanics) is layered, not crammed above the fold. |
| Non-custodial clarity | Wallet connection state must be obvious at all times. Never imply Tally holds keys. |

---

## 3. Information architecture

```
Feed (/)           — ranked list of calls across circles + public
Call Detail (/call/:id) — thesis, trail timeline, risk caption, exit/invalidation notices
New Call (/new)    — pre-trade card: thesis, horizon, invalidation, size band, liquidity, slippage
Circles (/circles) — directory of all circles, join/paid status
Circle Detail (/c/:slug) — membership badge, leaderboard, circle-only calls
Packets (/packets) — claimable drops, status, retry on failed
Profile (/u/:handle) — identity-bound track record, conviction score, call history
Bottom nav         — Feed, Circles, Packets, Record (mobile)
```

---

## 4. Screen-by-screen deliverables

### 4.1 Feed
- **Layout:** Single-column on mobile; two-column on desktop (feed main + aside).
- **Call card:** Thesis text primary, left-aligned, never justified. Metadata chips below thesis (horizon, invalidation trigger). "Why this is shown" label as a small pill above or beside the card.
- **Aside:** Sticky on desktop, collapsible. Circles list, identity + logout.
- **Empty state:** Custom empty component with clear next step.
- **Pagination:** Cursor-based; reset on filter change.

### 4.2 Call Detail
- **Hero header:** Thesis prominent at top.
- **Call trail:** Vertical timeline below thesis. Dots + connecting line. Each update marked by type (invalidation, target, exit/reduced, update).
- **Risk caption:** Single line with optional "now" mark indicating current price vs entry.
- **Notices:** Exit / invalidation / blocked / reduced as subtle alert strips inline, not modal interruptions. Auto-posted, cannot be deleted — state this clearly.
- **No competing CTAs** on the screen.

### 4.3 New Call (pre-trade card)
- Deliberate friction: user must explicitly acknowledge exit notice, size band, liquidity, and slippage before posting.
- Invalidations and targets are required fields.
- Large-holder exit delay disclosure (45 min) visible before submit.

### 4.4 Circles directory
- List all circles with member count, paid/free status, join button or request button.
- Circle Alpha badge (3+ distinct members) visually distinct but not loud.

### 4.5 Circle Detail
- Membership badge first (paid/free, joined/pending).
- Leaderboard: simple ranked table, conviction-weighted.
- Calls from that circle only, filtered separately from global feed.
- Checkout flow: wallet address input + signature paste (to be replaced by wallet adapter connect + sign).

### 4.6 Packets
- Claim cards with equal height in grid.
- Status badges (claimed, failed, pending) top-right of each card.
- Failed claims show an inline retry button.
- Copy: "settled from each packet's escrow wallet."
- Quiz hint inline for quiz-type packets.

### 4.7 Profile
- Identity-bound (not wallet-bound) — make this distinction visible.
- Conviction score pill with eligible-call count.
- Track record: losses are first-class citizens, shown alongside gains.
- Excludes dust and illiquid positions — note this subtly.

### 4.8 Bottom navigation (mobile only)
- Four items: Feed, Circles, Packets, Record.
- SVG icons, consistent size (18px).
- Active state indicated by fill or color shift (designer's choice).
- No more than four items ever.

---

## 5. Component library deliverables

| Component | Required variants / notes |
|---|---|
| **CallCard** | Default, compact, circle-specific. Thesis first, metadata second. Horizon + invalidation as chips. |
| **RiskBar** | Thin horizontal 0–100 bar. Optional caption row. Optional "now" tick mark. No load animation. |
| **CallTrail** | Vertical timeline. Dot types: invalidation, target, exit/reduced, update. 1px connecting line. |
| **ScoreBadge** | Pill-shaped, conviction score 0–100. Shows eligible-call count. |
| **WalletConnect** | Connected state shows truncated address + disconnect. Disconnected state shows connect trigger. Opens wallet list modal (Phantom, Solflare, Backpack). |
| **Alert strip** | Inline notices for exit/invalidation/blocked/reduced. Non-dismissible (auto-posted, cannot be deleted). |
| **Empty state** | Reusable component with illustration or icon + primary CTA. |
| **Skip link** | Keyboard-visible anchor to main content (`main id="main"`). |
| **Focus trap** | Modals and checkout dialogs must trap focus and restore on close. Escape closes. |
| **NavLink** | Sets `aria-current="page"` automatically; no static `aria-current` in markup. |

---

## 6. Typography & spacing (principles only, no values)

- **Typeface:** Single geometric or neo-grotesk sans-serif for UI. Tabular numerals for all monetary / score / percentage data so columns align vertically.
- **Hierarchy:** Three heading levels max. Body text left-aligned. Captions smaller, tighter leading.
- **Spacing:** Consistent 4px-based grid. Controls one size (36–40px touch target). Data rows uniform height. Hairline dividers (1px) instead of heavy drop shadows.
- **Density:** High information density on desktop; comfortable touch targets on mobile.

---

## 7. Interaction & motion

- Page load: fade-in only.
- Modals / dialogs: slide-up. Escape closes. Focus restored to trigger on close.
- Hover states: subtle border color shift only. No scale, no lift, no glow.
- No auto-playing counters, marquee tickers, bouncy springs, or confetti.
- Loading states: skeleton or spinner, not layout shift.
- Failed states: inline retry where applicable (packet claims).

---

## 8. Accessibility requirements

- Skip to content link at top of every page.
- `main id="main"` landmark present.
- All form controls have visible labels (`htmlFor` / `id` pairing).
- Error messages use `aria-live="polite"`.
- `aria-current="page"` managed by NavLink component, not hardcoded.
- Focus-visible styles on all interactive elements.
- Color must never be the sole means of conveying state (use icons, patterns, or text labels alongside).
- Touch targets minimum 44px.

---

## 9. Technical constraints for the designer

- Design in Figma (or equivalent) and export assets as SVG.
- Tailwind 4 utility classes are the implementation language — design tokens should map cleanly to spacing, typography, and border scales.
- React 19 + Vite. Components are functional with hooks.
- Wallet adapter modals are headless; designer provides the visual treatment for the wallet list and connected state.
- No dark mode required in this phase (light surface default).
- Mobile-first responsive; desktop breaks at `md` and `lg`.

---

## 10. Anti-patterns — do not include

- Neon gradients, glows, or confetti
- Like hearts, fire emojis, trending badges
- Fake urgency copy ("Only 3 spots left!")
- Dark mode by default
- Auto-playing number animations
- Hover-scale on cards
- Engagement metrics (likes, shares, comments)

---

## 11. Deliverables checklist for designer

- [ ] Figma file with all screens listed in Section 4
- [ ] Component library (Section 5) with variants documented
- [ ] Typography scale and spacing scale defined (no color values required from me — I will apply my own palette)
- [ ] Mobile + desktop breakpoints for each screen
- [ ] Interaction notes for modals, focus traps, skip links
- [ ] Asset export: SVG icons for bottom nav and NavIcon set
- [ ] Handoff notes for developer (component mapping to existing React structure)

---

## 12. Immediate priority (if designer can only start with one)

**Feed card + CallCard restyle.** These are the most frequently viewed surfaces. Get the hierarchy right here (thesis first, metadata second, RiskBar below, "why shown" pill visible) and the rest of the app follows.

---

*End of brief. Questions on product logic → refer to `docs/SPEC.md` (locked zone). Questions on existing component structure → refer to `src/components/ui.tsx`, `src/pages/`, `src/App.tsx`.*
