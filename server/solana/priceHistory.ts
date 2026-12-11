/**
 * The bridge between the chart source and the database.
 *
 * `price_history` had never been created, so the indexer had been failing on
 * every cycle and every sparkline in the app was invented. Now:
 *
 *  - the indexer records one live tick per mint per minute (falling edge);
 *  - hourly closes are backfilled from GeckoTerminal (the real series the
 *    charts draw), written once and reused on later boots;
 *  - any chart fetch also persists its closes, so simply opening a call fills
 *    the feed's sparkline for that token.
 *
 * Backfill is deliberately fire-and-forget: the free tier allows a handful of
 * calls at a time, and the feed must not wait minutes for a chart. Cards say
 * "No price history yet" and then fill in on their own.
 */

import { db, q } from "../db.ts";
import { fetchCandles, type Candle } from "./candles.ts";

const DAY_MS = 24 * 3_600_000;

/** Hourly closes per mint. 48 points is enough to look like a chart. */
const BACKFILL_LIMIT = 48;
/**
 * A mint needs at least this many stored closes to be considered covered. Kept
 * low on purpose: some pools only publish a dozen candles, and re-fetching them
 * on every feed request would burn the whole rate limit for nothing.
 */
const MIN_COVERED = 4;
/** After a fetch yields nothing, wait this long before trying that mint again. */
const FAIL_RETRY_MS = 30 * 60_000;
const failedAt = new Map<string, number>();

let insertStmt: ReturnType<typeof db.prepare> | null = null;

function insert(): ReturnType<typeof db.prepare> {
  if (!insertStmt) {
    insertStmt = db.prepare(
      "INSERT OR REPLACE INTO price_history (mint, price_usd, source, recorded_at) VALUES (?, ?, ?, ?)",
    );
  }
  return insertStmt;
}

/** One live tick (the indexer's job). */
export function recordPrice(mint: string, priceUsd: number, source: string, at = Date.now()): void {
  if (!mint || !Number.isFinite(priceUsd) || priceUsd <= 0) return;
  try {
    insert().run(mint, priceUsd, source, at);
  } catch (err) {
    console.error("[history] insert failed:", err instanceof Error ? err.message : String(err));
  }
}

/** Persist a fetched series. Idempotent: candle opens are the natural key. */
export function persistCandles(mint: string, candles: Candle[]): number {
  let written = 0;
  for (const c of candles) {
    if (!Number.isFinite(c.c) || c.c <= 0) continue;
    try {
      insert().run(mint, c.c, "geckoterminal", c.t * 1000);
      written++;
    } catch {
      // A single bad row must not abort the rest of the series.
    }
  }
  return written;
}

/** How many real closes we already hold for a mint, recently enough to draw. */
export function coverage(mint: string, days = 90): number {
  const row = db
    .query("SELECT COUNT(*) n FROM price_history WHERE mint = ? AND source = 'geckoterminal' AND recorded_at >= ?")
    .get(mint, Date.now() - days * DAY_MS) as { n: number } | null;
  return row?.n ?? 0;
}

const warming = new Map<string, Promise<number>>();

/**
 * Fill one mint's series if it is missing. Serialized by the candles queue, so
 * calling this for a dozen mints is safe — it just takes a while, in the
 * background, and never blocks a request.
 */
export function ensureHistory(mint: string, force = false): Promise<number> {
  const running = warming.get(mint);
  if (running) return running;

  if (!force && coverage(mint) >= MIN_COVERED) return Promise.resolve(0);

  // A mint with no publishable candles would otherwise be retried on every
  // feed request, which on this API tier means no charts for anyone else.
  const failed = failedAt.get(mint);
  if (!force && failed && Date.now() - failed < FAIL_RETRY_MS) return Promise.resolve(0);

  const task = (async () => {
    const candles = await fetchCandles(mint, "hour", BACKFILL_LIMIT);
    if (candles.length === 0) {
      failedAt.set(mint, Date.now());
      return 0;
    }
    failedAt.delete(mint);
    return persistCandles(mint, candles);
  })().finally(() => warming.delete(mint));

  warming.set(mint, task);
  return task;
}

/** Kick off backfill for many mints without awaiting any of it. */
export function warmHistory(mints: string[]): void {
  const unique = [...new Set(mints.filter(Boolean))];
  void (async () => {
    for (const mint of unique) {
      try {
        await ensureHistory(mint);
      } catch {
        // Keep going: one unreachable mint should not stall the rest.
      }
    }
  })();
}

/** True when the mint already has a drawable series. */
export function hasSeries(mint: string): boolean {
  return coverage(mint) >= 4;
}

/** Close prices for a sparkline, oldest → newest. Empty means "no series yet". */
export function sparkFor(mint: string, limit = 48): number[] {
  const rows = db
    .query(
      `SELECT price_usd FROM price_history
       WHERE mint = ? AND source = 'geckoterminal' AND recorded_at >= ?
       ORDER BY recorded_at DESC LIMIT ?`,
    )
    .all(mint, Date.now() - 90 * DAY_MS, limit) as { price_usd: number }[];
  const series = rows.reverse().map((r) => r.price_usd);
  if (series.length === 0) return [];

  // Append the newest live tick so the line ends at the price on screen.
  const live = q.latestPrice(mint);
  if (live && live.priceUsd > 0 && live.recordedAt > 0) series.push(live.priceUsd);
  return series;
}

/** Sparklines for many mints in one read, keyed by mint. */
export function sparksFor(mints: string[], limit = 48): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const mint of [...new Set(mints.filter(Boolean))]) out[mint] = sparkFor(mint, limit);
  return out;
}
