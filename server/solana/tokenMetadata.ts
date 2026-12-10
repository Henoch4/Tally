/**
 * Token metadata + logo cache. Live token data and images from public Solana
 * token APIs, no keys. Everything degrades to generated badges rather than
 * breaking a page when an upstream API rate-limits or disappears.
 */

import { db } from "../db.ts";

const JUP_TOKENS_URL = "https://api.jup.ag/tokens/v2/search";
const DEXSCREENER_URL = "https://api.dexscreener.com/latest/dex/tokens";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24h

/** Known Solana tokens used across Tally. Keyed by symbol; logos are cached
 *  and served by MINT, never symbol. Any additional token is still supported
 *  whenever a call references it — this list just guarantees coverage. */
export const KNOWN_TOKEN_MINTS: Record<string, string> = {
  SOL: "So11111111111111111111111111111111111111112",
  JUP: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  WIF: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  JTO: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL",
  PYTH: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3",
  RAY: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
  ORCA: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE",
  PENGU: "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv",
  POPCAT: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
  MEW: "MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5",
  TNSR: "TNSRxcUxoT9xBG3de7PiJyTDYu7kskLqcpddxnEJAS6",
};

export interface TokenMeta {
  mint: string;
  symbol: string | null;
  name: string | null;
  iconUrl: string | null;
  verified: boolean;
  source: string | null;
  updatedAt: number;
}

db.exec(`
  CREATE TABLE IF NOT EXISTS token_metadata (
    mint TEXT PRIMARY KEY,
    symbol TEXT,
    name TEXT,
    icon_url TEXT,
    verified INTEGER NOT NULL DEFAULT 0,
    source TEXT,
    updated_at INTEGER NOT NULL
  );
`);

async function getJson(url: string, timeoutMs = 8000): Promise<any | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: "application/json" },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const upsert = db.prepare(`
  INSERT INTO token_metadata (mint, symbol, name, icon_url, verified, source, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(mint) DO UPDATE SET
    symbol = COALESCE(excluded.symbol, token_metadata.symbol),
    name = COALESCE(excluded.name, token_metadata.name),
    icon_url = COALESCE(excluded.icon_url, token_metadata.icon_url),
    verified = excluded.verified,
    source = excluded.source,
    updated_at = excluded.updated_at
`);

const selectAll = db.prepare(`SELECT * FROM token_metadata ORDER BY symbol ASC`);
const selectByMints = db.prepare(`SELECT * FROM token_metadata WHERE mint = ?`);

function rowToMeta(r: any): TokenMeta {
  return {
    mint: r.mint,
    symbol: r.symbol ?? null,
    name: r.name ?? null,
    iconUrl: r.icon_url ?? null,
    verified: Boolean(r.verified),
    source: r.source ?? null,
    updatedAt: Number(r.updated_at ?? 0),
  };
}

export function cachedTokenMetadata(mints?: string[]): TokenMeta[] {
  if (mints && mints.length > 0) {
    const out: TokenMeta[] = [];
    for (const mint of new Set(mints)) {
      const r = selectByMints.get(mint) as any;
      if (r) out.push(rowToMeta(r));
    }
    return out;
  }
  return (selectAll.all() as any[]).map(rowToMeta);
}

/** Fetch metadata + logos for any Solana mints. Jupiter v2 first, DexScreener
 *  as fallback. Results keyed by mint, never symbol. */
export async function fetchTokenMetadata(mints: string[]): Promise<TokenMeta[]> {
  const unique = [...new Set(mints)].filter(Boolean);
  if (unique.length === 0) return [];

  const out = new Map<string, TokenMeta>();
  const now = Date.now();

  // Jupiter Tokens API v2 accepts up to 100 mints per search call, comma-separated.
  for (let i = 0; i < unique.length; i += 100) {
    const batch = unique.slice(i, i + 100);
    const data = await getJson(`${JUP_TOKENS_URL}?query=${batch.join(",")}`);
    if (Array.isArray(data)) {
      for (const t of data) {
        const mint = String(t?.id ?? "").trim();
        if (!mint) continue;
        out.set(mint, {
          mint,
          symbol: t?.symbol ? String(t.symbol) : null,
          name: t?.name ? String(t.name) : null,
          iconUrl: t?.icon ? String(t.icon) : null,
          verified: Boolean(t?.isVerified),
          source: "jupiter",
          updatedAt: now,
        });
      }
    }
  }

  // Fallback per missing mint: DexScreener token pairs, deepest pool first.
  for (const mint of unique.filter((m) => !out.has(m))) {
    const data = await getJson(`${DEXSCREENER_URL}/${mint}`);
    const pairs: any[] = Array.isArray(data?.pairs) ? data.pairs : [];
    const own = pairs.filter((p) => String(p?.baseToken?.address ?? "") === mint);
    const pool = (own.length ? own : pairs)
      .sort((a, b) => Number(b?.liquidity?.usd ?? 0) - Number(a?.liquidity?.usd ?? 0))[0];
    if (!pool) continue;
    const base = pool?.baseToken ?? {};
    out.set(mint, {
      mint,
      symbol: base?.symbol ? String(base.symbol) : null,
      name: base?.name ? String(base.name) : null,
      iconUrl: pool?.info?.imageUrl ? String(pool.info.imageUrl) : null,
      verified: false,
      source: "dexscreener",
      updatedAt: now,
    });
  }

  return [...out.values()];
}

/** Fetch + persist. Returns number of rows synced. */
export async function syncTokenMetadata(mints: string[]): Promise<number> {
  const metas = await fetchTokenMetadata(mints);
  for (const m of metas) {
    upsert.run(m.mint, m.symbol, m.name, m.iconUrl, m.verified ? 1 : 0, m.source, m.updatedAt);
  }
  return metas.length;
}

/** Return cached rows for `mints`, refreshing missing/stale ones. Cache can
 *  serve stale logos when upstreams are down; pages always render. */
export async function getTokenMetadata(mints: string[], ttlMs = CACHE_TTL_MS): Promise<TokenMeta[]> {
  const unique = [...new Set(mints)].filter(Boolean);
  if (unique.length === 0) return [];

  const cached = cachedTokenMetadata(unique);
  const cachedByMint = new Map(cached.map((m) => [m.mint, m]));
  const stale = unique.filter((mint) => {
    const m = cachedByMint.get(mint);
    return !m || !m.iconUrl || !m.symbol || Date.now() - m.updatedAt > ttlMs;
  });

  if (stale.length > 0) {
    try {
      await syncTokenMetadata(stale);
    } catch {
      /* serve cache / generated badges */
    }
  }

  const merged = cachedTokenMetadata(unique);
  const byMint = new Map(merged.map((m) => [m.mint, m]));
  return unique.map(
    (mint) =>
      byMint.get(mint) ?? {
        mint,
        symbol: null,
        name: null,
        iconUrl: null,
        verified: false,
        source: null,
        updatedAt: 0,
      },
  );
}

/** Mints used inside this app: every mint ever called on + extra `mints`. */
export function knownTokenMints(extra: string[] = []): string[] {
  const rows = db.prepare(`SELECT DISTINCT token_mint FROM calls`).all() as any[];
  const callMints = rows.map((r) => String(r.token_mint)).filter(Boolean);
  return [...new Set([...callMints, ...Object.values(KNOWN_TOKEN_MINTS), ...extra])];
}

/** Symbol (repo spelling) → mint, merged from known tokens + any calls + cache. */
export function knownSymbolMints(): Record<string, string> {
  const map: Record<string, string> = { ...KNOWN_TOKEN_MINTS };
  const calls = db.prepare(`SELECT DISTINCT token_symbol, token_mint FROM calls`).all() as any[];
  for (const r of calls) {
    if (r.token_symbol && r.token_mint) map[String(r.token_symbol).toUpperCase()] = String(r.token_mint);
  }
  return map;
}
