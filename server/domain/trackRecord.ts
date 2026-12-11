import type { Call, SizeBand } from "./types.ts";

/* ------------------------------------------------------------------ *
 * Tunables. Named constants so the UI can explain the rules it applies.
 * ------------------------------------------------------------------ */

/** Dust never counts. This is the anti-wash-trading floor. */
export const SIZE_WEIGHT: Record<SizeBand, number> = {
  dust: 0,
  small: 0.5,
  medium: 1,
  large: 1.5,
  whale: 2,
};

/** Illiquid tokens never count — blocks dust farming on tokens you control. */
export const MIN_LIQUIDITY_USD = 50_000;

/** No badge before this many eligible closed calls. */
export const MIN_SAMPLE = 5;

/** Recent performance weighs more; 45-day half-life. */
export const DECAY_HALF_LIFE_DAYS = 45;

const DAY_MS = 86_400_000;

export interface ExcludedCounts {
  dust: number;
  illiquid: number;
  open: number;
}

export interface ScoredCall {
  call: Call;
  pnlPct: number;
  weight: number;
  decay: number;
}

export interface TrackRecord {
  eligibleCalls: number;
  hits: number;
  misses: number;
  hitRate: number | null;
  avgWinPct: number | null;
  avgLossPct: number | null;
  maxDrawdownPct: number;
  medianHoldHours: number | null;
  /** 0–100, centered on 50. Conviction + recency weighted. */
  score: number | null;
  sampleSufficient: boolean;
  excluded: ExcludedCounts;
  bestCalls: ScoredCall[];
  worstCalls: ScoredCall[];
}

const EMPTY: TrackRecord = {
  eligibleCalls: 0,
  hits: 0,
  misses: 0,
  hitRate: null,
  avgWinPct: null,
  avgLossPct: null,
  maxDrawdownPct: 0,
  medianHoldHours: null,
  score: null,
  sampleSufficient: false,
  excluded: { dust: 0, illiquid: 0, open: 0 },
  bestCalls: [],
  worstCalls: [],
};

function pnlOf(call: Call): number {
  const exit = call.exitPriceUsd ?? call.currentPriceUsd;
  if (!call.entryPriceUsd) return 0;
  return ((exit - call.entryPriceUsd) / call.entryPriceUsd) * 100;
}

function decayOf(call: Call, now: number): number {
  const closedAt = call.closedAt ?? call.entryAt;
  const ageDays = Math.max(0, (now - closedAt) / DAY_MS);
  return Math.pow(0.5, ageDays / DECAY_HALF_LIFE_DAYS);
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const a = sorted[mid - 1] ?? 0;
  const b = sorted[mid] ?? 0;
  return (a + b) / 2;
}

/**
 * Max drawdown over the sequence of realised calls, compounded in
 * chronological order. Starts at 100. Deliberately simple and explainable —
 * a user can recompute it by hand from the call list.
 */
function maxDrawdownPct(ordered: { pnlPct: number }[]): number {
  let equity = 100;
  let peak = 100;
  let worst = 0;
  for (const { pnlPct } of ordered) {
    equity *= 1 + pnlPct / 100;
    if (equity > peak) peak = equity;
    if (peak > 0) {
      const dd = ((peak - equity) / peak) * 100;
      if (dd > worst) worst = dd;
    }
  }
  return Math.round(worst * 10) / 10;
}

/**
 * Build a track record from a person's calls.
 *
 * Ordering of the filters matters and is intentional:
 *   1. open calls are excluded (nothing realised yet)
 *   2. private calls are excluded (not part of the public record)
 *   3. dust is excluded (anti-gaming)
 *   4. illiquid tokens are excluded (anti-gaming)
 * Only then are metrics computed, so the excluded counts are honest and
 * displayable next to the score.
 */
export function computeTrackRecord(calls: Call[], now: number = Date.now()): TrackRecord {
  if (calls.length === 0) return { ...EMPTY };

  const excluded: ExcludedCounts = { dust: 0, illiquid: 0, open: 0 };
  const eligible: Call[] = [];

  for (const call of calls) {
    if (call.status === "open") {
      excluded.open++;
      continue;
    }
    // Private calls are only ever visible to the author; they never feed a
    // public or circle-verifiable track record.
    if (call.visibility === "private") {
      continue;
    }
    // `> 0` rather than `=== 0`: an unknown band would otherwise get weight
    // undefined, turn totalWeight into NaN, and poison the entire score.
    if (!(SIZE_WEIGHT[call.sizeBand] > 0)) {
      excluded.dust++;
      continue;
    }
    if (call.liquidityUsd < MIN_LIQUIDITY_USD) {
      excluded.illiquid++;
      continue;
    }
    eligible.push(call);
  }

  if (eligible.length === 0) {
    return { ...EMPTY, excluded };
  }

  const chronological = [...eligible].sort((a, b) => (a.closedAt ?? a.entryAt) - (b.closedAt ?? b.entryAt));

  const scored: ScoredCall[] = chronological.map((call) => ({
    call,
    pnlPct: pnlOf(call),
    weight: SIZE_WEIGHT[call.sizeBand],
    decay: decayOf(call, now),
  }));

  const wins = scored.filter((s) => s.pnlPct > 0);
  const losses = scored.filter((s) => s.pnlPct < 0);

  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

  const avgWinPct = avg(wins.map((s) => s.pnlPct));
  const avgLossPct = avg(losses.map((s) => Math.abs(s.pnlPct)));

  const totalWeight = scored.reduce((acc, s) => acc + s.weight * s.decay, 0);
  const weightedPnl = totalWeight
    ? scored.reduce((acc, s) => acc + s.pnlPct * s.weight * s.decay, 0) / totalWeight
    : 0;

  // Logistic squash: ±40% weighted edge maps to roughly 12–88 on a 0–100 scale.
  const score = Math.round((50 + 50 * Math.tanh(weightedPnl / 40)) * 10) / 10;

  const holds = eligible
    .map((c) => {
      const closed = c.closedAt ?? c.entryAt;
      return (closed - c.entryAt) / 3_600_000;
    })
    .filter((h) => Number.isFinite(h) && h >= 0);

  const byPnl = [...scored].sort((a, b) => b.pnlPct - a.pnlPct);

  return {
    eligibleCalls: scored.length,
    hits: wins.length,
    // Flats count as non-wins in the denominator but are not losses, so a
    // breakeven call cannot drag avgLossPct around.
    misses: scored.length - wins.length,
    hitRate: scored.length ? wins.length / scored.length : null,
    avgWinPct,
    avgLossPct,
    maxDrawdownPct: maxDrawdownPct(chronological.map((c) => ({ pnlPct: pnlOf(c) }))),
    medianHoldHours: median(holds),
    score,
    sampleSufficient: scored.length >= MIN_SAMPLE,
    excluded,
    bestCalls: byPnl.slice(0, 3),
    worstCalls: byPnl.slice(-3).reverse(),
  };
}
