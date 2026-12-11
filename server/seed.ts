/**
 * Deterministic seed. Every integrity rule the app claims to enforce has at
 * least one call in here that exercises it, so the UI is never empty and a
 * reviewer can check the rule against real rows.
 */
import { cmd, db, wipe } from "./db.ts";
import { fetchPrices } from "./solana/prices.ts";
import { warmHistory } from "./solana/priceHistory.ts";
import { EXIT_DELAY_MINUTES } from "./domain/pretrade.ts";
import type { CallStatus, Horizon, SizeBand, Visibility } from "./domain/types.ts";
import { createHash, randomBytes } from "node:crypto";
import bs58 from "bs58";

const NOW = Date.now();
const H = 3_600_000;
const D = 86_400_000;

const TOKENS = {
  SOL: { mint: "So11111111111111111111111111111111111111112", name: "Solana", price: 212.4, liq: 412_000_000 },
  JUP: { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", name: "Jupiter", price: 1.12, liq: 41_000_000 },
  WIF: { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", name: "dogwifhat", price: 2.31, liq: 25_400_000 },
  BONK: { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", name: "Bonk", price: 0.0000384, liq: 61_200_000 },
  JTO: { mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL", name: "Jito", price: 3.42, liq: 18_300_000 },
  PYTH: { mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", name: "Pyth Network", price: 0.421, liq: 12_900_000 },
  RAY: { mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", name: "Raydium", price: 4.18, liq: 22_600_000 },
  ORCA: { mint: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE", name: "Orca", price: 4.02, liq: 9_400_000 },
  PENGU: { mint: "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv", name: "Pudgy Penguins", price: 0.0312, liq: 30_100_000 },
  POPCAT: { mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", name: "Popcat", price: 1.281, liq: 20_800_000 },
  MEW: { mint: "MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5", name: "cat in a dogs world", price: 0.00912, liq: 15_700_000 },
  TNSR: { mint: "TNSRxcUxoT9xBG3de7PiJyTDYu7kskLqcpddxnEJAS6", name: "Tensor", price: 0.551, liq: 6_200_000 },
} as const;

type Ticker = keyof typeof TOKENS;

/** mulberry32 — deterministic, so the seed is reproducible across resets. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(2026_12_07);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;

/**
 * Anchor entries to reality. Fabricated entry prices against a live price feed
 * produce a feed of −90% calls on the first refresh, which is a demo that lies
 * about its own data. If the network is unavailable we fall back to the table
 * and say so.
 */
const livePrices = await fetchPrices(Object.values(TOKENS).map((t) => t.mint));
const liveByMint = new Map(livePrices.map((p) => [p.mint, p.priceUsd]));

function referencePrice(ticker: Ticker): number {
  const token = TOKENS[ticker];
  return liveByMint.get(token.mint) ?? token.price;
}

function id(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

wipe();

/* ----------------------------- identities ----------------------------- */

interface SeedPerson {
  handle: string;
  name: string;
  bio: string;
  accountAgeDays: number;
  verified: boolean;
  social: string | null;
  /** 0..1 — biases outcomes so the seeded records tell different stories. */
  skill: number;
  wallets: { address: string; outflow?: boolean }[];
}

const PEOPLE: SeedPerson[] = [
  {
    handle: "nix",
    name: "Nix",
    bio: "Sold a business in 2023. Write theses, publish the exits, take the L in public.",
    accountAgeDays: 420,
    verified: true,
    social: "x.com/nixontape",
    skill: 0.72,
    wallets: [
      { address: "9AvGrqvwmnChS9YumZChSR8kVnMf5WuPtAY6fY1K3r5X", outflow: true },
      { address: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU" },
    ],
  },
  {
    handle: "solkite",
    name: "Sol Kite",
    bio: "Infra and validator economics. Six-week holds, no leverage, no memes unless the float is absurd.",
    accountAgeDays: 310,
    verified: true,
    social: null,
    skill: 0.66,
    wallets: [{ address: "HoNeYqvU1DkjZq3kYcS4mvnbmF3Yq2JvWBRf1oVYQfTg" }],
  },
  {
    handle: "mev_mia",
    name: "Mia",
    bio: "Ex-market-maker. I care about order flow, not narratives. Occasionally wrong about jitosol.",
    accountAgeDays: 280,
    verified: true,
    social: "x.com/mev_mia",
    skill: 0.63,
    wallets: [{ address: "4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T" }],
  },
  {
    handle: "quietalpha",
    name: "Quiet Alpha",
    bio: "Mostly silent. Post when the setup is asymmetric or not at all.",
    accountAgeDays: 500,
    verified: true,
    social: null,
    skill: 0.78,
    wallets: [{ address: "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1" }],
  },
  {
    handle: "bonez",
    name: "Bonez",
    bio: "Meme cartel janitor. I take profits and I admit when I ate the top.",
    accountAgeDays: 190,
    verified: false,
    social: "x.com/bonezgg",
    skill: 0.41,
    wallets: [{ address: "3x4x7Yk3GcN7ZVJ5vK5YhZ9mL8pQ2wR6tB1nF4sD7aXc" }],
  },
  {
    handle: "ruggable",
    name: "Ruggable",
    bio: "Calls only. No charts, no excuses. DYOR obviously.",
    accountAgeDays: 150,
    verified: false,
    social: null,
    skill: 0.18,
    wallets: [{ address: "8fM2sQ1xY9LpN4vK7cT3bR6wZ5jH2dG8aE1mU4oS9tWq" }],
  },
  {
    handle: "frontier",
    name: "Frontier",
    bio: "Majors and macro. Boring on purpose. If it needs a 40-tweet thread it is not a thesis.",
    accountAgeDays: 610,
    verified: true,
    social: "x.com/frontiercap",
    skill: 0.6,
    wallets: [{ address: "2xN7kQ4pV9mR6tL1cB8wZ3jH5dG2aE4oU7sY9nF1qXc" }],
  },
  {
    handle: "dusk",
    name: "Dusk",
    bio: "Small size, many calls. I like getting my name on the board.",
    accountAgeDays: 95,
    verified: false,
    social: null,
    skill: 0.35,
    wallets: [{ address: "6tR2wQ8yU4mN1cV7bL3kH9jD5sF2gA8oE4pZ6xT1nWq" }],
  },
  {
    handle: "tngl",
    name: "Tangent",
    bio: "Latency, listings, and unlocks. I read schedules for fun.",
    accountAgeDays: 240,
    verified: false,
    social: null,
    skill: 0.55,
    wallets: [{ address: "9kM4pR7tV2wZ6cN1bX8jH5dG3sF9aE2oU7yQ4nL1mTc" }],
  },
  {
    handle: "newkid",
    name: "New Kid",
    bio: "Just got here. Two calls in, learning in public.",
    accountAgeDays: 0.12,
    verified: false,
    social: null,
    skill: 0.5,
    wallets: [{ address: "4wB8nQ2yT6mZ1cV9pR3kH7jD5sF4gA2oE8uY6xL1nMc" }],
  },
];

const identities = new Map<string, { id: string; handle: string }>();

for (const p of PEOPLE) {
  const identityId = id("idt");
  identities.set(p.handle, { id: identityId, handle: p.handle });
  const createdAt = NOW - p.accountAgeDays * D;
  cmd.insertIdentity.run(identityId, p.handle, p.name, p.bio, createdAt, p.verified ? 1 : 0, p.social);

  p.wallets.forEach((w, i) => {
    // Seeded wallets are NOT verified: no signature was ever checked for them,
    // and writing a verified_at would put a lie in the column the whole
    // ownership model rests on.
    cmd.insertWallet.run(id("wal"), identityId, w.address, null, i === 0 ? 1 : 0, w.outflow ? NOW - 2 * D : null);
  });
}

const pid = (handle: string): string => identities.get(handle)!.id;

/* ------------------------------- circles ------------------------------ */

const CIRCLES = [
  {
    slug: "solana-desk",
    name: "Solana Desk",
    description:
      "The people who actually trade the Solana majors. Theses required, exits disclosed, no ticker spam.",
    owner: "nix",
    paid: false,
    price: 0,
    members: ["nix", "solkite", "mev_mia", "tngl", "quietalpha"],
    mods: ["solkite"],
  },
  {
    slug: "liquidity-club",
    name: "Liquidity Club",
    description: "Order flow, depth, and where the fills actually are. Small on purpose.",
    owner: "quietalpha",
    paid: false,
    price: 0,
    members: ["quietalpha", "mev_mia", "frontier", "dusk"],
    mods: ["mev_mia"],
  },
  {
    slug: "meme-cartel",
    name: "Meme Cartel",
    description: "High variance, honestly labelled. We post the rugs too.",
    owner: "bonez",
    paid: false,
    price: 0,
    members: ["bonez", "ruggable", "dusk", "newkid"],
    mods: ["bonez"],
  },
  {
    slug: "majors",
    name: "Majors & Macro",
    description: "SOL, JUP, JTO and the rate path. Paid, with the owner's full record at the paywall.",
    owner: "frontier",
    paid: true,
    price: 12,
    members: ["frontier", "solkite", "quietalpha", "nix"],
    mods: [],
  },
];

const circleIds = new Map<string, string>();

for (const c of CIRCLES) {
  const cid = id("cir");
  circleIds.set(c.slug, cid);
  cmd.insertCircle.run(
    cid,
    c.slug,
    c.name,
    c.description,
    pid(c.owner),
    c.slug === "majors" ? "request" : "public",
    c.slug === "majors" ? 100 : 150,
    c.paid ? 1 : 0,
    c.price,
    NOW - 120 * D,
    1,
  );
  c.members.forEach((handle, i) => {
    const role = handle === c.owner ? "owner" : c.mods.includes(handle) ? "mod" : "member";
    cmd.insertMember.run(cid, pid(handle), role, NOW - (110 - i * 3) * D);
  });
}

/* -------------------------------- calls ------------------------------- */

const THESES = {
  infra: [
    "Validator revenue is still the cleanest cash flow on chain and the market keeps pricing this as a beta proxy for SOL. Fee growth outpaces emission decay by a wide margin, and the unlock overhang clears next month. I want the position on before the schedule empties, not after.",
    "The unlock calendar is the whole trade. Ninety percent of the float that scares people is already lent out at negative rates, so the sell pressure is theoretical. If it holds this range through the date the path of least resistance is up, and if it breaks I am out at the level below.",
    "Every time this compresses against SOL it means the market has stopped paying for the fee stream. That has been wrong four times in eighteen months. I am sizing at the band I listed and I will post the exit whether or not it works.",
  ],
  infraShort: [
    "I am wrong about this one and I want the record to show it. Bought the narrative, ignored the emissions, and the float did what floats do. Cutting it here rather than pretending it is a long-term hold.",
  ],
  meme: [
    "Float is the entire argument. There are fewer holders than the market thinks and the top ten have not moved in nine days. I am not calling a narrative, I am calling an order book. Target is conservative and I will trim on the way, not all at once at the top.",
    "I got this one wrong and I am writing it down. The bid was thin, the first seller took the whole book, and I was the exit liquidity for someone else's good trade. Stop was honest, exit was honest, size was small. Moving on.",
  ],
  liquidity: [
    "Depth on the ask has been rebuilt three times this week without price moving, which almost always precedes a markup. The bid is thin below, so the invalidation is tight and the size is small. This is a position, not a religion.",
    "Rotation has been quiet for two weeks and the funding on the perp is starting to pay the wrong side. When perp pays spot holders to wait, spot tends to win. Entry here, invalidation below the range that would mean I read the funding wrong.",
  ],
  macro: [
    "Real rates are rolling over and the majors have not repriced. I do not need a narrative, I need the correlation to hold for six weeks. Size is a carve-out from the existing position, not a new risk budget.",
  ],
};

interface SeedCall {
  author: string;
  ticker: Ticker;
  /** days ago the call was made */
  ageDays: number;
  sizeBand: SizeBand;
  horizon: Horizon;
  invalidationPct: number;
  targetPct: number | null;
  status: CallStatus;
  /** realised pnl for closed calls, % */
  pnlPct?: number;
  visibility: Visibility;
  circle?: string | null;
  endorsements?: number;
  paid?: string | null;
  reducedPct?: number;
  exitedHoursAgo?: number;
  /** Override the token's default liquidity, e.g. to seed a genuinely thin book. */
  liq?: number;
  thesisKey: keyof typeof THESES;
}

const SEED_CALLS: SeedCall[] = [
  // --- Circle Alpha: three distinct Solana Desk members call JUP inside 72h ---
  { author: "nix", ticker: "JUP", ageDays: 1.4, sizeBand: "large", horizon: "swing", invalidationPct: 8, targetPct: 26, status: "open", visibility: "public", circle: "solana-desk", endorsements: 3, thesisKey: "infra" },
  { author: "solkite", ticker: "JUP", ageDays: 2.2, sizeBand: "medium", horizon: "swing", invalidationPct: 7, targetPct: 22, status: "open", visibility: "public", circle: "solana-desk", endorsements: 2, thesisKey: "infra" },
  { author: "mev_mia", ticker: "JUP", ageDays: 1.9, sizeBand: "medium", horizon: "scalp", invalidationPct: 5, targetPct: 14, status: "open", visibility: "public", circle: "solana-desk", thesisKey: "liquidity" },

  // --- Whale exit 12 minutes ago: one-tap buy must be blocked ---
  { author: "nix", ticker: "BONK", ageDays: 0.6, sizeBand: "whale", horizon: "scalp", invalidationPct: 12, targetPct: 30, status: "open", visibility: "public", circle: "solana-desk", endorsements: 4, exitedHoursAgo: 0.2, thesisKey: "meme" },

  // --- Invalidated, trail visible ---
  { author: "ruggable", ticker: "POPCAT", ageDays: 6, sizeBand: "small", horizon: "scalp", invalidationPct: 10, targetPct: 40, status: "invalidated", pnlPct: -10, visibility: "public", circle: "meme-cartel", thesisKey: "meme" },
  { author: "bonez", ticker: "MEW", ageDays: 9, sizeBand: "medium", horizon: "scalp", invalidationPct: 15, targetPct: 55, status: "invalidated", pnlPct: -15, visibility: "public", circle: "meme-cartel", thesisKey: "meme" },

  // --- Partial reduction disclosed ---
  { author: "quietalpha", ticker: "WIF", ageDays: 3.5, sizeBand: "large", horizon: "swing", invalidationPct: 12, targetPct: 35, status: "open", visibility: "public", circle: "liquidity-club", endorsements: 3, reducedPct: 40, thesisKey: "liquidity" },

  // --- Target hit ---
  { author: "quietalpha", ticker: "RAY", ageDays: 18, sizeBand: "large", horizon: "swing", invalidationPct: 9, targetPct: 28, status: "target", pnlPct: 28, visibility: "public", circle: "liquidity-club", endorsements: 2, thesisKey: "liquidity" },

  // --- Paid promotion, tagged ---
  { author: "dusk", ticker: "PENGU", ageDays: 1.1, sizeBand: "medium", horizon: "scalp", invalidationPct: 11, targetPct: 33, status: "open", visibility: "public", paid: "Promoted by the project's growth team. Fee disclosed, position unchanged.", thesisKey: "meme" },

  // --- Illiquid: never counts toward a record ---
  { author: "tngl", ticker: "TNSR", ageDays: 11, sizeBand: "medium", horizon: "swing", invalidationPct: 13, targetPct: 30, status: "invalidated", pnlPct: -13, visibility: "public", liq: 18_000, thesisKey: "infraShort" },

  // --- Dust: never counts ---
  { author: "dusk", ticker: "BONK", ageDays: 4, sizeBand: "dust", horizon: "scalp", invalidationPct: 20, targetPct: 60, status: "target", pnlPct: 60, visibility: "public", thesisKey: "meme" },
  { author: "dusk", ticker: "MEW", ageDays: 7, sizeBand: "dust", horizon: "scalp", invalidationPct: 20, targetPct: 50, status: "target", pnlPct: 50, visibility: "public", thesisKey: "meme" },

  // --- Circle-only call (Insufficient sample author) ---
  { author: "newkid", ticker: "JTO", ageDays: 0.1, sizeBand: "small", horizon: "swing", invalidationPct: 10, targetPct: 20, status: "open", visibility: "circle", circle: "meme-cartel", thesisKey: "infra" },
  { author: "newkid", ticker: "ORCA", ageDays: 0.05, sizeBand: "small", horizon: "swing", invalidationPct: 9, targetPct: 18, status: "open", visibility: "public", thesisKey: "infra" },

  // --- Macro / majors ---
  { author: "frontier", ticker: "SOL", ageDays: 5, sizeBand: "whale", horizon: "long", invalidationPct: 15, targetPct: 45, status: "open", visibility: "public", circle: "majors", endorsements: 5, thesisKey: "macro" },
  { author: "solkite", ticker: "JTO", ageDays: 14, sizeBand: "medium", horizon: "swing", invalidationPct: 10, targetPct: 24, status: "target", pnlPct: 24, visibility: "public", circle: "majors", thesisKey: "infra" },
  { author: "nix", ticker: "PYTH", ageDays: 25, sizeBand: "medium", horizon: "swing", invalidationPct: 12, targetPct: 30, status: "target", pnlPct: 31, visibility: "public", endorsements: 1, thesisKey: "infra" },
  { author: "nix", ticker: "ORCA", ageDays: 34, sizeBand: "small", horizon: "swing", invalidationPct: 11, targetPct: 26, status: "invalidated", pnlPct: -11, visibility: "public", thesisKey: "infraShort" },
  { author: "mev_mia", ticker: "RAY", ageDays: 42, sizeBand: "medium", horizon: "swing", invalidationPct: 9, targetPct: 22, status: "target", pnlPct: 19, visibility: "public", thesisKey: "liquidity" },
  { author: "quietalpha", ticker: "SOL", ageDays: 55, sizeBand: "large", horizon: "long", invalidationPct: 18, targetPct: 50, status: "target", pnlPct: 44, visibility: "public", thesisKey: "macro" },
];

/** Filler so records have enough sample size to be meaningful. */
const FILLER_AUTHORS = ["nix", "quietalpha", "solkite", "mev_mia", "frontier", "bonez", "ruggable", "tngl"];
const FILLER_TICKERS: Ticker[] = ["SOL", "JUP", "JTO", "RAY", "PYTH", "WIF", "BONK", "ORCA", "PENGU"];
const FILLER_THESIS: (keyof typeof THESES)[] = ["infra", "infraShort", "meme", "liquidity", "macro"];

const SKILL = new Map(PEOPLE.map((p) => [p.handle, p.skill]));
const HORIZON_POOL: Horizon[] = ["scalp", "swing", "swing", "long"];
const BAND_POOL: SizeBand[] = ["small", "medium", "medium", "large"];

const filler: SeedCall[] = [];
for (let i = 0; i < 46; i++) {
  const author = pick(FILLER_AUTHORS);
  const ticker = pick(FILLER_TICKERS);
  const ageDays = 3 + rand() * 120;
  const skill = SKILL.get(author) ?? 0.5;
  // Better authors win more often, but nobody is perfect — losses stay visible.
  const win = rand() < skill;
  const magnitude = 4 + rand() * (win ? 38 : 14);
  filler.push({
    author,
    ticker,
    ageDays,
    sizeBand: pick(BAND_POOL),
    horizon: pick(HORIZON_POOL),
    invalidationPct: 6 + Math.round(rand() * 8),
    targetPct: 12 + Math.round(rand() * 30),
    status: win ? (rand() < 0.7 ? "target" : "closed") : "invalidated",
    pnlPct: win ? magnitude : -magnitude,
    visibility: "public",
    thesisKey: pick(FILLER_THESIS),
  });
}

const ALL_CALLS = [...SEED_CALLS, ...filler];

function thesis(key: keyof typeof THESES): string {
  return pick(THESES[key] ?? THESES.infra);
}

for (const c of ALL_CALLS) {
  const token = TOKENS[c.ticker];
  const entryAt = NOW - c.ageDays * D;
  // Entries sit within a few percent of the real reference price, so a live
  // refresh produces believable deltas instead of nonsense.
  const entry = referencePrice(c.ticker) * (0.97 + rand() * 0.06);
  const invalidation = entry * (1 - c.invalidationPct / 100);
  const target = c.targetPct != null ? entry * (1 + c.targetPct / 100) : null;

  let exitPrice: number | null = null;
  let closedAt: number | null = null;
  let current = entry;

  if (c.status === "target") {
    exitPrice = entry * (1 + (c.pnlPct ?? c.targetPct ?? 10) / 100);
    closedAt = entryAt + (c.ageDays * D * 0.55);
    current = exitPrice;
  } else if (c.status === "invalidated") {
    exitPrice = entry * (1 + (c.pnlPct ?? -c.invalidationPct) / 100);
    closedAt = entryAt + (c.ageDays * D * 0.4);
    current = exitPrice;
  } else if (c.status === "closed") {
    exitPrice = entry * (1 + (c.pnlPct ?? 0) / 100);
    closedAt = entryAt + (c.ageDays * D * 0.6);
    current = exitPrice;
  } else {
    // Open: current price wanders inside the invalidation/target corridor.
    const drift = (rand() - 0.45) * (c.invalidationPct / 100 + (c.targetPct ?? 20) / 100) * 0.6;
    current = entry * (1 + drift);
  }

  const callId = id("cal");
  const exitedAt = c.exitedHoursAgo != null ? NOW - c.exitedHoursAgo * H : null;

  cmd.insertCall.run(
    callId,
    pid(c.author),
    token.mint,
    c.ticker,
    token.name,
    entry,
    entryAt,
    c.sizeBand,
    c.horizon,
    thesis(c.thesisKey),
    invalidation,
    target,
    c.visibility,
    c.circle ? circleIds.get(c.circle)! : null,
    c.paid ? 1 : 0,
    c.paid ?? null,
    c.status,
    current,
    exitedAt,
    c.reducedPct ?? 0,
    c.liq ?? token.liq,
    exitPrice,
    closedAt,
    c.endorsements ?? 0,
    entryAt,
    1,
  );

  cmd.insertUpdate.run(
    id("upd"),
    callId,
    "thesis-update",
    `Call opened: ${c.sizeBand} ${c.ticker} position, ${c.horizon} horizon, invalidation $${invalidation.toPrecision(4)}.`,
    entry,
    1,
    entryAt,
  );

  if (c.status === "invalidated") {
    cmd.insertUpdate.run(
      id("upd"),
      callId,
      "invalidation",
      `Invalidation hit at $${exitPrice!.toPrecision(4)}. This call was wrong; it stays visible.`,
      exitPrice,
      1,
      closedAt!,
    );
  }
  if (c.status === "target") {
    cmd.insertUpdate.run(
      id("upd"),
      callId,
      "target",
      `Target reached at $${exitPrice!.toPrecision(4)}.`,
      exitPrice,
      1,
      closedAt!,
    );
  }
  if (c.reducedPct) {
    cmd.insertUpdate.run(
      id("upd"),
      callId,
      "reduced",
      `Caller reduced the position by ${c.reducedPct}%. Copies are still enabled; the notice is permanent.`,
      current,
      1,
      NOW - 20 * H,
    );
  }
  if (exitedAt) {
    cmd.insertUpdate.run(
      id("upd"),
      callId,
      "exited",
      `Caller exited the full position ${c.exitedHoursAgo! * 60 | 0} minutes ago. One-tap copies are delayed for ${EXIT_DELAY_MINUTES} minutes on large and whale positions.`,
      current,
      1,
      exitedAt,
    );
  }
}

/* ------------------------------- packets ------------------------------ */

const PACKETS = [
  {
    creator: "nix",
    circle: "solana-desk",
    kind: "quiz",
    title: "Read the JUP thesis, then claim",
    token: "JUP",
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    total: 250,
    slots: 10,
    rules: {
      question: "In the JUP call, what is the position's invalidation level expressed as — a price, a percentage, or a date?",
      answer: "percentage",
      minAccountAgeHours: 24,
    },
    expiresInH: 60,
  },
  {
    creator: "bonez",
    circle: "meme-cartel",
    kind: "random",
    title: "Cartel lottery — random split",
    token: "BONK",
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    total: 900,
    slots: 25,
    rules: { minAccountAgeHours: 24 },
    expiresInH: 30,
  },
  {
    creator: "quietalpha",
    circle: "liquidity-club",
    kind: "call",
    title: "Call packet — pays out if WIF holds the range",
    token: "WIF",
    mint: null,
    total: 400,
    slots: 8,
    rules: { minAccountAgeHours: 72 },
    expiresInH: 96,
  },
  {
    creator: "frontier",
    circle: "majors",
    kind: "equal",
    title: "Macro desk drop",
    token: "SOL",
    mint: "So11111111111111111111111111111111111111112",
    total: 60,
    slots: 12,
    rules: { minAccountAgeHours: 168, maxClaimsPerUser: 1 },
    expiresInH: 120,
  },
  {
    creator: "solkite",
    circle: "solana-desk",
    kind: "first-n",
    title: "First 15 to open the app",
    token: "JTO",
    mint: null,
    total: 150,
    slots: 15,
    rules: { minAccountAgeHours: 24 },
    expiresInH: 12,
  },
  {
    creator: "dusk",
    circle: "meme-cartel",
    kind: "equal",
    title: "Welcome packet (new accounts welcome)",
    token: "MEW",
    mint: null,
    total: 80,
    slots: 20,
    rules: { minAccountAgeHours: 1 },
    expiresInH: 48,
  },
];

for (const p of PACKETS) {
  // Each packet gets its own escrow wallet for non-custodial settlement.
  // The creator funds this wallet when creating the packet; claimers sign
  // transfers from escrow to their own wallet.
  const escrow = bs58.encode(randomBytes(32));
  cmd.insertPacket.run(
    id("pkt"),
    pid(p.creator),
    circleIds.get(p.circle)!,
    p.kind,
    p.title,
    p.token,
    p.mint, // token_mint — real mints for SOL/JUP packets; others null (settlement disabled)
    9, // decimals
    escrow, // escrow_address — non-custodial escrow wallet
    p.total,
    p.total, // deposited_amount — seed pre-funds the escrow for each packet
    0, // total_sent
    p.slots,
    0,
    JSON.stringify(p.rules),
    NOW + p.expiresInH * H,
    NOW - 6 * H,
    1, // is_demo
  );
}

/* ---------------------------- price history --------------------------- */

/**
 * Backfill real hourly closes so charts have a series to draw. This runs in the
 * background: the free candle API allows a handful of calls per window, so
 * awaiting a dozen of them here would hold the demo's first paint hostage for
 * minutes. Cards say "No price history yet" and fill in as the queue drains.
 *
 * Nothing is fabricated to fill the gap — an empty chart is honest.
 */
const historyMints = [...new Set(Object.values(TOKENS).map((t) => t.mint))];
warmHistory(historyMints);

/* ------------------------------- tokens ------------------------------ */

const TOKENS_SEED = [
  { mint: "So11111111111111111111111111111111111111112", symbol: "SOL", decimals: 9 },
  { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", symbol: "JUP", decimals: 9 },
];

for (const t of TOKENS_SEED) {
  cmd.insertToken.run(id("tok"), t.mint, t.symbol, t.decimals, 1, 0, Date.now());
}

/* ------------------------------- follows ------------------------------ */

for (const [follower, followee] of [
  ["newkid", "nix"],
  ["newkid", "quietalpha"],
  ["dusk", "bonez"],
  ["tngl", "quietalpha"],
  ["bonez", "nix"],
  ["ruggable", "bonez"],
]) {
  cmd.insertFollow.run(pid(follower!), pid(followee!), 1, NOW - 5 * D);
}

const counts = {
  identities: (db.query("SELECT COUNT(*) n FROM identities").get() as any).n,
  circles: (db.query("SELECT COUNT(*) n FROM circles").get() as any).n,
  calls: (db.query("SELECT COUNT(*) n FROM calls").get() as any).n,
  updates: (db.query("SELECT COUNT(*) n FROM call_updates").get() as any).n,
  packets: (db.query("SELECT COUNT(*) n FROM packets").get() as any).n,
  pricePoints: (db.query("SELECT COUNT(*) n FROM price_history").get() as any).n,
};

console.log("seeded:", counts);
console.log(`price history: backfilling ${historyMints.length} mints in the background`);
console.log(
  `entry prices anchored to live feed for ${livePrices.length}/${Object.keys(TOKENS).length} tokens${
    livePrices.length === 0 ? " — OFFLINE, using fallback table" : ""
  }`,
);
