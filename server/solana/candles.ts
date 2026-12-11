/**
 * Real price series for the charts.
 *
 * Neither Jupiter nor DexScreener serve OHLC. GeckoTerminal does, keyed by
 * *pool* address rather than mint, so a series is mint → pool → candles. It is
 * free and keyless, which is the only reason the charts used to be fabricated:
 * nothing was wired up, and `price_history` was never created.
 *
 * The free tier is also brutal. Measured from this machine: five successful
 * calls, then 429s with `retry-after: 0` no matter what spacing is used. So a
 * single failed request is normal, not an error, and the design follows from
 * that:
 *
 *  - one serialized queue for the whole process, never parallel bursts;
 *  - retries with growing backoff instead of giving up and returning [];
 *  - resolved pools persisted to disk, so a restart costs zero lookups;
 *  - successful series cached in memory, failures never cached.
 *
 * Nothing here throws. A chart that cannot load must not take the feed down.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { SEED_POOLS } from "./poolSeeds.ts";

const DEXSCREENER_TOKEN_URL = "https://api.dexscreener.com/latest/dex/tokens";
const GECKO_BASE = "https://api.geckoterminal.com/api/v2/networks/solana";

export type CandleTimeframe = "minute" | "hour" | "day";

export interface Candle {
  /** Unix seconds, candle open. */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface PoolRef {
  pool: string;
  priceUsd: number;
  symbol: string;
  liquidityUsd: number;
  dex: string;
}

const POOL_TTL_MS = 10 * 60_000;
const POOL_FAIL_TTL_MS = 60_000;
const CANDLE_TTL_MS = 60_000;
const POOL_CACHE_FILE = process.env.TALLY_POOL_CACHE ?? "data/pool-cache.json";

const poolCache = new Map<string, { at: number; ttl: number; ref: PoolRef | null }>();
const candleCache = new Map<string, { at: number; candles: Candle[] }>();
const inflight = new Map<string, Promise<Candle[]>>();

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/* ------------------------------ pool registry ------------------------------ */

let diskPools: Record<string, PoolRef> | null = null;

function loadDiskPools(): Record<string, PoolRef> {
  if (diskPools) return diskPools;
  try {
    const raw = readFileSync(POOL_CACHE_FILE, "utf8");
    const parsed = JSON.parse(raw);
    diskPools = parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    diskPools = {};
  }
  return diskPools ?? {};
}

function saveDiskPool(mint: string, ref: PoolRef): void {
  const all = loadDiskPools();
  all[mint] = ref;
  try {
    mkdirSync(dirname(POOL_CACHE_FILE), { recursive: true });
    writeFileSync(POOL_CACHE_FILE, JSON.stringify(all, null, 2));
  } catch {
    // A read-only disk must not stop a chart from loading.
  }
}

/* -------------------------------- safe fetch ------------------------------- */

/**
 * Requests are spaced, and a 429 is retried rather than treated as missing
 * data. Backoff is deliberately long: the tier's real allowance is a handful
 * of calls at a time, so the queue's throughput matters more than its latency.
 */
const MIN_GAP_MS = 3_500;
const BACKOFF_MS = [6_000, 12_000, 20_000, 30_000, 45_000];

let lastCallAt = 0;
let chain: Promise<unknown> = Promise.resolve();

async function rawGet(url: string, timeoutMs: number): Promise<Response | null> {
  try {
    return await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: "application/json" },
    });
  } catch {
    return null;
  }
}

/** Serialized GeckoTerminal GET. Impatient mode answers "not now" immediately. */
async function geckoGet(url: string, patient = true): Promise<any | null> {
  const task = chain.then(async () => {
    const wait = lastCallAt + MIN_GAP_MS - Date.now();
    if (wait > 0) {
      // A request handler may wait out one gap, but never a backoff loop: the
      // background warmup exists for that.
      if (!patient && wait > 4_000) return null;
      await sleep(wait);
    }

    for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt++) {
      lastCallAt = Date.now();
      const res = await rawGet(url, 10_000);
      if (res?.status === 200) {
        return await res.json().catch(() => null);
      }
      // 404 means this pool genuinely has no series; retrying cannot fix that.
      if (res && res.status !== 429 && res.status < 500) return null;
      if (!patient || attempt === BACKOFF_MS.length) break;
      await sleep(BACKOFF_MS[attempt]!);
    }
    return null;
  });

  chain = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}

/** DexScreener is far more generous, so it does not share the rate limiter. */
async function dexGet(url: string): Promise<any | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await rawGet(url, 8_000);
    if (res?.status === 200) return await res.json().catch(() => null);
    if (res?.status === 429) {
      await sleep(2_000);
      continue;
    }
    return null;
  }
  return null;
}

/* ---------------------------------- pools --------------------------------- */

/** GeckoTerminal's own view of the token's deepest pool. Preferred. */
async function geckoPool(mint: string, patient = true): Promise<PoolRef | null> {
  const candidates = await poolCandidates(mint, patient);
  return candidates[0] ?? null;
}

/**
 * Every usable pool for a mint, deepest first. The deepest pool is usually the
 * right chart, but not always: TNSR's deepest pool is a Meteora pool that
 * publishes no OHLCV, so a single-pool resolver leaves that token chartless.
 */
async function poolCandidates(mint: string, patient = true): Promise<PoolRef[]> {
  const data = await geckoGet(`${GECKO_BASE}/tokens/${mint}/pools?page=1`, patient);
  const pools: any[] = Array.isArray(data?.data) ? data.data : [];
  return pools
    .filter((p) => p?.attributes?.address)
    .filter((p) => String(p?.relationships?.base_token?.data?.id ?? "").endsWith(mint))
    .sort(
      (a, b) => Number(b?.attributes?.reserve_in_usd ?? 0) - Number(a?.attributes?.reserve_in_usd ?? 0),
    )
    .map((p) => {
      const a = p.attributes;
      const price = Number(a.base_token_price_usd);
      return {
        pool: String(a.address),
        priceUsd: Number.isFinite(price) ? price : 0,
        symbol: String(a.name ?? "").split("/")[0]!.trim(),
        liquidityUsd: Number(a.reserve_in_usd ?? 0),
        // dex_id is not in attributes; it lives in relationships.
        dex: String(p.relationships?.dex?.data?.id ?? "unknown"),
      };
    });
}


/** DexScreener fallback: deepest Solana pair, never whichever came first. */
async function dexPool(mint: string): Promise<PoolRef | null> {
  const data = await dexGet(`${DEXSCREENER_TOKEN_URL}/${mint}`);
  const pairs: any[] = Array.isArray(data?.pairs) ? data.pairs : [];
  const best = pairs
    .filter((p) => p?.chainId === "solana" && p?.pairAddress && Number.isFinite(Number(p?.priceUsd)))
    .sort((a, b) => Number(b?.liquidity?.usd ?? 0) - Number(a?.liquidity?.usd ?? 0))[0];
  if (!best) return null;
  return {
    pool: String(best.pairAddress),
    priceUsd: Number(best.priceUsd),
    symbol: String(best.baseToken?.symbol ?? ""),
    liquidityUsd: Number(best.liquidity?.usd ?? 0),
    dex: String(best.dexId ?? "unknown"),
  };
}

export async function resolvePool(mint: string, patient = true): Promise<PoolRef | null> {
  const cached = poolCache.get(mint);
  if (cached && Date.now() - cached.at < cached.ttl) return cached.ref;

  const stored = loadDiskPools()[mint];
  if (stored?.pool) {
    poolCache.set(mint, { at: Date.now(), ttl: POOL_TTL_MS, ref: stored });
    return stored;
  }

  // Warm start: a verified pool is known for this mint, so skip discovery.
  const seeded = SEED_POOLS[mint];
  if (seeded?.pool) {
    poolCache.set(mint, { at: Date.now(), ttl: POOL_TTL_MS, ref: seeded });
    return seeded;
  }

  // Unknown mint, and nobody is waiting: let the background warmup resolve it.
  if (!patient) return null;

  const ref = (await geckoPool(mint)) ?? (await dexPool(mint));
  if (ref?.pool) saveDiskPool(mint, ref);
  poolCache.set(mint, { at: Date.now(), ref, ttl: ref ? POOL_TTL_MS : POOL_FAIL_TTL_MS });
  return ref;
}

/* -------------------------------- candles --------------------------------- */

/** One OHLCV request for one pool. */
async function loadCandles(
  poolAddress: string,
  timeframe: CandleTimeframe,
  limit: number,
  patient = true,
): Promise<Candle[]> {
  const url = `${GECKO_BASE}/pools/${poolAddress}/ohlcv/${timeframe}?aggregate=1&limit=${Math.min(
    Math.max(limit, 1),
    1000,
  )}&currency=usd`;
  const data = await geckoGet(url, patient);
  const rows: any[] = Array.isArray(data?.data?.attributes?.ohlcv_list)
    ? data.data.attributes.ohlcv_list
    : [];
  return rows
    .map((r) => ({
      t: Number(r?.[0]),
      o: Number(r?.[1]),
      h: Number(r?.[2]),
      l: Number(r?.[3]),
      c: Number(r?.[4]),
      v: Number(r?.[5] ?? 0),
    }))
    .filter((c) => Number.isFinite(c.t) && Number.isFinite(c.c) && c.c > 0)
    .sort((a, b) => a.t - b.t);
}

/**
 * How stale a series may be before it stops being a chart of "now".
 *
 * This matters more than it sounds: TNSR's fallback pool publishes 12 hourly
 * candles from April 2024. Drawing those under a live call would show a
 * two-year-old price as if it were today's, so a stale series is treated as no
 * series.
 */
const FRESH_FOR_MS: Record<CandleTimeframe, number> = {
  minute: 6 * 3_600_000,
  hour: 3 * 24 * 3_600_000,
  day: 21 * 24 * 3_600_000,
};

function isFresh(candles: Candle[], timeframe: CandleTimeframe): boolean {
  if (candles.length === 0) return false;
  const newest = candles[candles.length - 1]!.t * 1000;
  return Date.now() - newest <= FRESH_FOR_MS[timeframe];
}

/** Oldest→newest candles. Empty means "no chart", never a fabricated one. */
export async function fetchCandles(
  mint: string,
  timeframe: CandleTimeframe = "hour",
  limit = 90,
  patient = true,
): Promise<Candle[]> {
  const key = `${mint}:${timeframe}:${limit}`;
  const cached = candleCache.get(key);
  if (cached && Date.now() - cached.at < CANDLE_TTL_MS) return cached.candles;

  const running = inflight.get(key);
  if (running) return running;

  const task = (async () => {
    const primary = await resolvePool(mint, patient);
    let candles = primary ? await loadCandles(primary.pool, timeframe, limit, patient) : [];
    let current = primary;

    // A pool with no published candles is common on Meteora, and a dead pool
    // can still answer with years-old rows. Walk a few other pools for this
    // mint, accept only a fresh series, and remember whichever answered.
    if (!isFresh(candles, timeframe) && patient) {
      const candidates = (await poolCandidates(mint, patient)).slice(0, 6);
      for (const alt of candidates) {
        if (alt.pool === primary?.pool) continue;
        const attempt = await loadCandles(alt.pool, timeframe, limit, patient);
        if (!isFresh(attempt, timeframe)) continue;
        candles = attempt;
        current = alt;
        saveDiskPool(mint, alt);
        break;
      }
    }
    if (!isFresh(candles, timeframe)) candles = [];

    if (current && candles.length > 0) {
      poolCache.set(mint, { at: Date.now(), ttl: POOL_TTL_MS, ref: current });
    }

    // Only cache a real series: an empty result is usually a rate limit, and
    // caching it would keep the chart blank for a whole minute.
    if (candles.length > 0) candleCache.set(key, { at: Date.now(), candles });
    return candles;
  })().finally(() => inflight.delete(key));

  inflight.set(key, task);
  return task;
}

/** Close prices only, for sparklines. */
export async function fetchCloseSeries(
  mint: string,
  timeframe: CandleTimeframe = "hour",
  limit = 48,
): Promise<number[]> {
  const candles = await fetchCandles(mint, timeframe, limit);
  return candles.map((c) => c.c);
}
