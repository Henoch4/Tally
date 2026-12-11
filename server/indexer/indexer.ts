/**
 * Indexer: periodically fetches live prices from Jupiter/DexScreener and
 * auto-resolves calls when price crosses invalidation or target.
 *
 * Runs as a background loop inside the API server process. For MVP, this is a
 * simple polling loop; in production this would be a separate worker process.
 */
import { evaluateCall } from "../domain/calls.ts";
import { q, cmd, notifyCallResolved } from "../db.ts";
import { fetchPrices } from "../solana/prices.ts";
import { recordPrice, warmHistory } from "../solana/priceHistory.ts";

const POLL_INTERVAL_MS = 60_000; // Poll prices every 60 seconds

let isRunning = false;
let intervalId: ReturnType<typeof setInterval> | null = null;
let indexerLastRefresh: number | null = null;

export { POLL_INTERVAL_MS, indexerLastRefresh };

function rid(p: string): string {
  return `${p}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

/**
 * Run one price indexer cycle: fetch prices for all tracked token mints,
 * update current prices for all calls (open and closed), auto-resolve open
 * calls when price crosses invalidation or target.
 */
export async function runIndexerCycle(): Promise<void> {
  const mints: string[] = [];
  const allCalls = q.calls();
  for (const call of allCalls) {
    if (call.tokenMint && !mints.includes(call.tokenMint)) {
      mints.push(call.tokenMint);
    }
  }

  if (mints.length === 0) return;

  const prices = await fetchPrices(mints);
  const now = Date.now();

  for (const p of prices) {
    // Store price in history table (one tick per mint per cycle)
    recordPrice(p.mint, p.priceUsd, p.source, now);

    // Update ALL calls with this mint (open and closed)
    const callsToUpdate = allCalls.filter((c) => c.tokenMint === p.mint);
    for (const call of callsToUpdate) {
      cmd.setCallPrice.run(p.priceUsd, call.id);

      // Only attempt to resolve open calls; closed calls stay resolved
      if (call.status === "open") {
        const evaluation = evaluateCall(call, p.priceUsd);
        if (evaluation.changed) {
          cmd.resolveCall.run(
            evaluation.status,
            p.priceUsd,
            now,
            p.priceUsd,
            call.id
          );
          cmd.insertUpdate.run(
            rid("upd"),
            call.id,
            evaluation.kind!,
            evaluation.message!,
            p.priceUsd,
            1,
            now
          );
          notifyCallResolved(call, evaluation, p.priceUsd, now);
        }
      }
    }
  }
  indexerLastRefresh = now;

  // Keep the historical series warm. Cheap when everything is already covered;
  // it only queues network work for mints that still have no chart.
  warmHistory(mints);
}

/**
 * Start the indexer loop. Polls every POLL_INTERVAL_MS.
 * Safe to call multiple times - only one instance runs at a time.
 */
export function startIndexer(): void {
  if (isRunning) return;
  isRunning = true;

  // Run once immediately
  runIndexerCycle().catch((err) => console.error("[indexer] Error:", err.message));

  intervalId = setInterval(() => {
    runIndexerCycle().catch((err) => console.error("[indexer] Error:", err.message));
  }, POLL_INTERVAL_MS);

  console.log(`[indexer] Started (interval: ${POLL_INTERVAL_MS / 1000}s)`);
}

/**
 * Stop the indexer loop.
 */
export function stopIndexer(): void {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
  isRunning = false;
}

export function isIndexerRunning(): boolean {
  return isRunning;
}
