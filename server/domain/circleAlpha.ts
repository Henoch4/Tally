import type { Call, Identity } from "./types.ts";

/** How close together independent calls must land to count as consensus. */
export const ALPHA_WINDOW_HOURS = 72;
/** Distinct members required before the app asserts consensus. */
export const ALPHA_MIN_MEMBERS = 3;

const HOUR_MS = 3_600_000;

export interface AlphaSignal {
  tokenMint: string;
  tokenSymbol: string;
  memberCount: number;
  callIds: string[];
  members: { identityId: string; handle: string; calledAt: number }[];
  firstCallAt: number;
  lastCallAt: number;
  windowHours: number;
}

/**
 * Circle Alpha: when 3+ *distinct* members independently call the same token
 * inside a window, surface it. Duplicates from one member deliberately do not
 * count — that is the difference between a consensus and one person talking
 * loudly in their own group chat.
 */
export function detectCircleAlpha(
  calls: Call[],
  identities: Map<string, Identity>,
  windowHours: number = ALPHA_WINDOW_HOURS,
): AlphaSignal[] {
  const byToken = new Map<string, Call[]>();
  for (const call of calls) {
    if (call.status === "invalidated") continue;
    const list = byToken.get(call.tokenMint) ?? [];
    list.push(call);
    byToken.set(call.tokenMint, list);
  }

  const signals: AlphaSignal[] = [];
  const windowMs = windowHours * HOUR_MS;

  for (const [tokenMint, tokenCalls] of byToken) {
    const ordered = [...tokenCalls].sort((a, b) => a.entryAt - b.entryAt);

    // Slide a window over every call, not over each member's earliest call.
    // Using "earliest per member" would let a prolific member's old call hide
    // their recent one and silently suppress a real consensus.
    let best: Call[] = [];
    for (const anchor of ordered) {
      const start = anchor.entryAt;
      const inWindow = ordered.filter((c) => c.entryAt >= start && c.entryAt <= start + windowMs);

      // One call per member inside the window — repeats are not consensus.
      const perMember = new Map<string, Call>();
      for (const call of inWindow) {
        if (!perMember.has(call.authorId)) perMember.set(call.authorId, call);
      }
      const distinct = [...perMember.values()];
      if (distinct.length > best.length) best = distinct;
    }

    if (best.length < ALPHA_MIN_MEMBERS) continue;

    signals.push({
      tokenMint,
      tokenSymbol: best[0]!.tokenSymbol,
      memberCount: best.length,
      callIds: best.map((c) => c.id),
      members: best.map((c) => ({
        identityId: c.authorId,
        handle: identities.get(c.authorId)?.handle ?? "unknown",
        calledAt: c.entryAt,
      })),
      firstCallAt: best[0]!.entryAt,
      lastCallAt: best[best.length - 1]!.entryAt,
      windowHours,
    });
  }

  return signals.sort((a, b) => b.lastCallAt - a.lastCallAt);
}
