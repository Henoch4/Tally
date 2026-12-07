import type { Call } from "./types.ts";
import type { TrackRecord } from "./trackRecord.ts";
import type { AlphaSignal } from "./circleAlpha.ts";

export interface RankWeights {
  author: number;
  freshness: number;
  endorsement: number;
  consensus: number;
}

/** Quality first. Engagement is deliberately absent from this vector. */
export const DEFAULT_WEIGHTS: RankWeights = {
  author: 0.55,
  freshness: 0.25,
  endorsement: 0.15,
  consensus: 0.05,
};

export interface RankedCall {
  call: Call;
  score: number;
  reasons: string[];
}

function freshnessScore(entryAt: number, now: number): number {
  const hours = Math.max(0, (now - entryAt) / 3_600_000);
  return Math.exp(-hours / 24) * 100;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Rank the public feed by verified quality. Every ranked item carries the
 * reasons it was shown, and the API returns them — a ranking you cannot explain
 * is a ranking nobody can audit.
 */
export function rankFeed(
  calls: Call[],
  records: Map<string, TrackRecord>,
  alpha: AlphaSignal[],
  now: number = Date.now(),
  weights: RankWeights = DEFAULT_WEIGHTS,
): RankedCall[] {
  const alphaByCall = new Map<string, AlphaSignal>();
  for (const signal of alpha) {
    for (const callId of signal.callIds) alphaByCall.set(callId, signal);
  }

  const ranked = calls.map((call) => {
    const record = records.get(call.authorId);
    const reasons: string[] = [];

    let authorScore = 50;
    if (record?.sampleSufficient && record.score !== null) {
      authorScore = record.score;
      reasons.push(
        `Track record ${record.score.toFixed(0)}/100 over ${plural(record.eligibleCalls, "eligible call")}`,
      );
    } else if (record) {
      authorScore = 35;
      reasons.push(`Unproven author — ${plural(record.eligibleCalls, "call")}, below the sample floor`);
    } else {
      reasons.push("No track record yet");
    }

    const freshness = freshnessScore(call.entryAt, now);
    const ageHours = (now - call.entryAt) / 3_600_000;
    if (ageHours < 1) reasons.push("Posted in the last hour");
    else if (ageHours < 24) reasons.push(`Posted ${Math.floor(ageHours)}h ago`);
    else reasons.push(`Posted ${Math.floor(ageHours / 24)}d ago`);

    const endorsement = Math.min(100, call.endorsements * 12);
    if (call.endorsements > 0) {
      reasons.push(`Endorsed by ${plural(call.endorsements, "circle")}`);
    }

    const signal = alphaByCall.get(call.id);
    const consensus = signal ? Math.min(100, signal.memberCount * 25) : 0;
    if (signal) {
      reasons.push(`Circle Alpha: ${signal.memberCount} members called ${signal.tokenSymbol} within ${signal.windowHours}h`);
    }

    const score =
      authorScore * weights.author +
      freshness * weights.freshness +
      endorsement * weights.endorsement +
      consensus * weights.consensus;

    return { call, score: Math.round(score * 10) / 10, reasons };
  });

  return ranked.sort((a, b) => b.score - a.score);
}
