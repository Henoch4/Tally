/**
 * Price sources. Public APIs, no keys. Everything degrades to "keep the last
 * known price and say so" rather than throwing — a social feed that dies when
 * Jupiter rate-limits is not a social feed.
 */

const JUP_PRICE_URL = "https://lite-api.jup.ag/price/v3";
const DEXSCREENER_URL = "https://api.dexscreener.com/latest/dex/tokens";

export interface PriceResult {
  mint: string;
  priceUsd: number;
  source: "jupiter" | "dexscreener";
}

async function getJson(url: string, timeoutMs = 6000): Promise<any | null> {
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

export async function fetchPrices(mints: string[]): Promise<PriceResult[]> {
  const unique = [...new Set(mints)].filter(Boolean);
  if (unique.length === 0) return [];

  const out: PriceResult[] = [];
  const remaining = new Set(unique);

  // Jupiter handles batches of up to 50 ids.
  for (let i = 0; i < unique.length; i += 50) {
    const batch = unique.slice(i, i + 50);
    const data = await getJson(`${JUP_PRICE_URL}?ids=${batch.join(",")}`);
    if (!data || typeof data !== "object") continue;
    for (const mint of batch) {
      const entry = data[mint];
      const price = Number(entry?.usdPrice ?? entry?.price ?? NaN);
      if (Number.isFinite(price) && price > 0) {
        out.push({ mint, priceUsd: price, source: "jupiter" });
        remaining.delete(mint);
      }
    }
  }

  // Fallback per-token. Sequenced, not parallel, to stay polite.
  for (const mint of [...remaining].slice(0, 12)) {
    const data = await getJson(`${DEXSCREENER_URL}/${mint}`);
    const pair = data?.pairs?.[0];
    const price = Number(pair?.priceUsd ?? NaN);
    if (Number.isFinite(price) && price > 0) {
      out.push({ mint, priceUsd: price, source: "dexscreener" });
    }
  }

  return out;
}

export interface QuoteResult {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  priceImpactPct: string | null;
  routeLabel: string | null;
  raw: any;
}

/** Jupiter v1 quote. Returns null rather than throwing when unavailable. */
export async function fetchQuote(
  inputMint: string,
  outputMint: string,
  amountLamports: number,
  slippageBps = 50,
): Promise<QuoteResult | null> {
  const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amountLamports}&slippageBps=${slippageBps}`;
  const data = await getJson(url);
  if (!data || !data.outAmount) return null;
  const hops = Array.isArray(data.routePlan) ? data.routePlan.length : 0;
  return {
    inputMint,
    outputMint,
    inAmount: String(data.inAmount ?? amountLamports),
    outAmount: String(data.outAmount),
    priceImpactPct: data.priceImpactPct != null ? String(data.priceImpactPct) : null,
    routeLabel: hops ? `${hops} hop${hops === 1 ? "" : "s"} via Jupiter` : "Jupiter",
    raw: data,
  };
}
