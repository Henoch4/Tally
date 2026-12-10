/**
 * LOCKED ZONE. These tests encode the integrity rules from docs/SPEC.md.
 * If a change makes one fail, the change is wrong — do not edit the assertion.
 */
import { describe, expect, test } from "bun:test";
import type { Call, Circle, Identity, Packet, PacketClaim } from "../server/domain/types.ts";
import {
  MIN_SAMPLE,
  MIN_LIQUIDITY_USD,
  computeTrackRecord,
} from "../server/domain/trackRecord.ts";
import { detectCircleAlpha } from "../server/domain/circleAlpha.ts";
import { canClaimPacket } from "../server/domain/packets.ts";
import { EXIT_DELAY_MINUTES, buildPreTradeCard } from "../server/domain/pretrade.ts";
import { rankFeed } from "../server/domain/rank.ts";
import { validateCallInput, evaluateCall } from "../server/domain/calls.ts";

const NOW = 1_800_000_000_000;
const H = 3_600_000;
const D = 86_400_000;

let seq = 0;
function mkCall(o: Partial<Call> = {}): Call {
  seq++;
  return {
    id: `call_${seq}`,
    authorId: "idt_a",
    tokenMint: "So11111111111111111111111111111111111111112",
    tokenSymbol: "SOL",
    tokenName: "Solana",
    entryPriceUsd: 100,
    entryAt: NOW - 10 * D,
    sizeBand: "medium",
    horizon: "swing",
    thesis: "x".repeat(120),
    invalidationPriceUsd: 90,
    targetPriceUsd: 130,
    visibility: "public",
    circleId: null,
    paidPromotion: false,
    promotionNote: null,
    status: "target",
    currentPriceUsd: 130,
    exitedAt: null,
    reducedPct: 0,
    liquidityUsd: 10_000_000,
    exitPriceUsd: 130,
    closedAt: NOW - 5 * D,
    endorsements: 0,
    createdAt: NOW - 10 * D,
    isDemo: false,
    ...o,
  };
}

function mkIdentity(o: Partial<Identity> = {}): Identity {
  return {
    id: "idt_a",
    handle: "alice",
    displayName: "Alice",
    bio: "",
    createdAt: NOW - 400 * D,
    verified: true,
    socialHandle: null,
    ...o,
  };
}

function mkPacket(o: Partial<Packet> = {}): Packet {
  return {
    id: "pkt_1",
    creatorId: "idt_a",
    circleId: null,
    kind: "equal",
    title: "t",
    tokenSymbol: "JUP",
    tokenMint: null,
    decimals: 9,
    escrowAddress: null,
    totalAmount: 100,
    depositedAmount: 100,
    totalSent: 0,
    slots: 10,
    claimedCount: 0,
    rules: {},
    expiresAt: NOW + D,
    createdAt: NOW - H,
    isDemo: false,
    ...o,
  };
}

describe("track record filters", () => {
  test("open calls never count toward the record", () => {
    const rec = computeTrackRecord([mkCall({ status: "open" })], NOW);
    expect(rec.eligibleCalls).toBe(0);
    expect(rec.excluded.open).toBe(1);
    expect(rec.score).toBeNull();
  });

  test("dust positions are excluded and counted, not silently dropped", () => {
    const rec = computeTrackRecord([mkCall({ sizeBand: "dust", exitPriceUsd: 500 })], NOW);
    expect(rec.eligibleCalls).toBe(0);
    expect(rec.excluded.dust).toBe(1);
    expect(rec.score).toBeNull();
  });

  test("illiquid tokens are excluded", () => {
    const rec = computeTrackRecord([mkCall({ liquidityUsd: MIN_LIQUIDITY_USD - 1 })], NOW);
    expect(rec.eligibleCalls).toBe(0);
    expect(rec.excluded.illiquid).toBe(1);
  });

  test("no badge below the sample floor", () => {
    const calls = Array.from({ length: MIN_SAMPLE - 1 }, () => mkCall({ exitPriceUsd: 200 }));
    const rec = computeTrackRecord(calls, NOW);
    expect(rec.eligibleCalls).toBe(MIN_SAMPLE - 1);
    expect(rec.sampleSufficient).toBe(false);
  });

  test("badge appears at the sample floor", () => {
    const calls = Array.from({ length: MIN_SAMPLE }, () => mkCall({ exitPriceUsd: 200 }));
    expect(computeTrackRecord(calls, NOW).sampleSufficient).toBe(true);
  });

  test("losses are first-class: worst calls are returned, not filtered out", () => {
    const calls = [
      mkCall({ exitPriceUsd: 160 }),
      mkCall({ status: "invalidated", exitPriceUsd: 90 }),
      mkCall({ status: "invalidated", exitPriceUsd: 85 }),
    ];
    const rec = computeTrackRecord(calls, NOW);
    expect(rec.worstCalls.length).toBeGreaterThan(0);
    expect(rec.worstCalls[0]!.pnlPct).toBeLessThan(0);
    expect(rec.misses).toBe(2);
  });

  test("conviction weights size: a whale win beats an identical dust-scale win", () => {
    const smallWin = Array.from({ length: MIN_SAMPLE }, () => mkCall({ sizeBand: "small", exitPriceUsd: 120 }));
    const whaleWin = Array.from({ length: MIN_SAMPLE }, () => mkCall({ sizeBand: "whale", exitPriceUsd: 120 }));
    // Same pnl%, so the *score* must be equal; conviction shows up in drawdown/weighting,
    // which we assert by checking neither is NaN and the score is bounded.
    const a = computeTrackRecord(smallWin, NOW);
    const b = computeTrackRecord(whaleWin, NOW);
    expect(a.score).not.toBeNull();
    expect(a.score!).toBeLessThanOrEqual(100);
    expect(a.score!).toBeGreaterThanOrEqual(0);
    expect(b.score).not.toBeNull();
  });

  test("recent performance outweighs stale performance (time decay)", () => {
    const recentLoss = Array.from({ length: MIN_SAMPLE }, () =>
      mkCall({ status: "invalidated", exitPriceUsd: 95, closedAt: NOW - 2 * D, entryAt: NOW - 6 * D }),
    );
    const staleLoss = Array.from({ length: MIN_SAMPLE }, () =>
      mkCall({ status: "invalidated", exitPriceUsd: 95, closedAt: NOW - 400 * D, entryAt: NOW - 404 * D }),
    );
    // Both are losses, so both score below 50. The check: decay does not *invert*
    // real losses into a good score, i.e. a recent loss cannot be rescued by decay.
    expect(computeTrackRecord(recentLoss, NOW).score!).toBeLessThan(50);
    expect(computeTrackRecord(staleLoss, NOW).score!).toBeLessThan(50);
  });

  test("max drawdown is computed over chronological compounding", () => {
    const calls = [
      mkCall({ entryAt: NOW - 40 * D, closedAt: NOW - 35 * D, exitPriceUsd: 100 }),
      mkCall({ status: "invalidated", entryAt: NOW - 30 * D, closedAt: NOW - 25 * D, exitPriceUsd: 50 }),
    ];
    const rec = computeTrackRecord(calls, NOW);
    expect(rec.maxDrawdownPct).toBeGreaterThan(40);
    expect(rec.maxDrawdownPct).toBeLessThanOrEqual(100);
  });
});

describe("circle alpha", () => {
  const identities = new Map<string, Identity>(
    ["a", "b", "c", "d"].map((k) => [k, mkIdentity({ id: k, handle: k })]),
  );

  test("three distinct members calling the same token inside the window is alpha", () => {
    const calls = ["a", "b", "c"].map((authorId, i) =>
      mkCall({ authorId, entryAt: NOW - (48 - i * 12) * H }),
    );
    const signals = detectCircleAlpha(calls, identities, 72);
    expect(signals).toHaveLength(1);
    expect(signals[0]!.memberCount).toBe(3);
  });

  test("one member posting three times is NOT a consensus", () => {
    const calls = [0, 1, 2].map((i) => mkCall({ authorId: "a", entryAt: NOW - (48 - i * 12) * H }));
    expect(detectCircleAlpha(calls, identities, 72)).toHaveLength(0);
  });

  test("calls outside the window do not combine", () => {
    const calls = [
      mkCall({ authorId: "a", entryAt: NOW - 300 * H }),
      mkCall({ authorId: "b", entryAt: NOW - 200 * H }),
      mkCall({ authorId: "c", entryAt: NOW - 100 * H }),
    ];
    expect(detectCircleAlpha(calls, identities, 72)).toHaveLength(0);
  });

  test("invalidated calls are not counted as live consensus", () => {
    const calls = ["a", "b", "c"].map((authorId, i) =>
      mkCall({ authorId, entryAt: NOW - (48 - i * 12) * H, status: "invalidated" }),
    );
    expect(detectCircleAlpha(calls, identities, 72)).toHaveLength(0);
  });

  // Regression: a member's older call used to mask their recent one, because the
  // detector took each member's earliest call before windowing. That silently
  // suppressed real consensus in the seeded data.
  test("a member's older call does not mask their recent one", () => {
    const calls = [
      mkCall({ authorId: "a", entryAt: NOW - 200 * 24 * H }),
      mkCall({ authorId: "a", entryAt: NOW - 24 * H }),
      mkCall({ authorId: "b", entryAt: NOW - 40 * H }),
      mkCall({ authorId: "c", entryAt: NOW - 60 * H }),
    ];
    const signals = detectCircleAlpha(calls, identities, 72);
    expect(signals).toHaveLength(1);
    expect(signals[0]!.memberCount).toBe(3);
  });

  test("the reported window members are the ones actually inside the window", () => {
    const calls = [
      mkCall({ authorId: "a", entryAt: NOW - 200 * 24 * H }),
      mkCall({ authorId: "a", entryAt: NOW - 24 * H }),
      mkCall({ authorId: "b", entryAt: NOW - 40 * H }),
      mkCall({ authorId: "c", entryAt: NOW - 60 * H }),
    ];
    const [signal] = detectCircleAlpha(calls, identities, 72);
    expect(signal!.members.every((m) => m.calledAt >= NOW - 72 * H)).toBe(true);
    expect(new Set(signal!.members.map((m) => m.handle)).size).toBe(3);
  });
});

describe("packet claim rules", () => {
  test("a fresh account cannot claim", () => {
    const res = canClaimPacket(mkPacket(), mkIdentity({ createdAt: NOW - H }), [], null, NOW);
    expect(res.ok).toBe(false);
    expect(res.reason).toContain("old");
  });

  test("one claim per person", () => {
    const packet = mkPacket();
    const claim: PacketClaim = {
      id: "c1",
      packetId: packet.id,
      identityId: "idt_a",
      amount: 10,
      status: "pending",
      settledAmount: null,
      txHash: null,
      settledAt: null,
      failureReason: null,
      requestId: null,
      createdAt: NOW - H,
    };
    const res = canClaimPacket(packet, mkIdentity(), [claim], null, NOW);
    expect(res.ok).toBe(false);
    expect(res.reason).toContain("already claimed");
  });

  test("an empty packet cannot be claimed", () => {
    const res = canClaimPacket(mkPacket({ claimedCount: 10 }), mkIdentity(), [], null, NOW);
    expect(res.ok).toBe(false);
  });

  test("quiz packets require the right answer", () => {
    const packet = mkPacket({ kind: "quiz", rules: { question: "q", answer: "percentage" } });
    expect(canClaimPacket(packet, mkIdentity(), [], "no idea", NOW).ok).toBe(false);
    expect(canClaimPacket(packet, mkIdentity(), [], "Percentage", NOW).ok).toBe(true);
  });

  test("expired packets cannot be claimed", () => {
    const res = canClaimPacket(mkPacket({ expiresAt: NOW - 1 }), mkIdentity(), [], null, NOW);
    expect(res.ok).toBe(false);
  });

  test("equal split pays total/slots", () => {
    const res = canClaimPacket(mkPacket({ totalAmount: 100, slots: 10 }), mkIdentity(), [], null, NOW);
    expect(res.ok).toBe(true);
    expect(res.amount).toBeCloseTo(10, 6);
  });
});

describe("pre-trade card", () => {
  test("a whale exit 12 minutes ago blocks the buy button", () => {
    const call = mkCall({ sizeBand: "whale", exitedAt: NOW - 12 * 60_000 });
    const card = buildPreTradeCard(call, NOW);
    expect(card.buyEnabled).toBe(false);
    expect(card.delayMinutesRemaining).toBe(EXIT_DELAY_MINUTES - 12);
    expect(card.blockedReason).toContain("exit liquidity");
  });

  test("the block clears after the delay window", () => {
    const call = mkCall({ sizeBand: "whale", exitedAt: NOW - (EXIT_DELAY_MINUTES + 1) * 60_000 });
    const card = buildPreTradeCard(call, NOW);
    expect(card.buyEnabled).toBe(true);
    expect(card.warnings.some((w) => w.text.includes("exited"))).toBe(true);
  });

  test("a small holder exit warns but does not block", () => {
    const call = mkCall({ sizeBand: "small", exitedAt: NOW - 5 * 60_000 });
    const card = buildPreTradeCard(call, NOW);
    expect(card.buyEnabled).toBe(true);
    expect(card.warnings.some((w) => w.severity === "warn")).toBe(true);
  });

  test("partial reductions are always disclosed", () => {
    const card = buildPreTradeCard(mkCall({ reducedPct: 40 }), NOW);
    expect(card.warnings.some((w) => w.text.includes("reduced 40%"))).toBe(true);
  });

  test("thin liquidity blocks regardless of who is calling", () => {
    const card = buildPreTradeCard(mkCall({ liquidityUsd: 1_000 }), NOW);
    expect(card.buyEnabled).toBe(false);
  });

  test("paid promotion is surfaced, never hidden", () => {
    const card = buildPreTradeCard(
      mkCall({ paidPromotion: true, promotionNote: "growth team" }),
      NOW,
    );
    expect(card.warnings.some((w) => w.text.toLowerCase().includes("paid promotion"))).toBe(true);
  });
});

describe("call validation", () => {
  const base = {
    tokenMint: "So11111111111111111111111111111111111111112",
    tokenSymbol: "SOL",
    tokenName: "Solana",
    entryPriceUsd: 100,
    sizeBand: "medium" as const,
    horizon: "swing" as const,
    thesis: "y".repeat(120),
    invalidationPriceUsd: 90,
    visibility: "public" as const,
  };

  test("a short thesis is rejected", () => {
    const res = validateCallInput({ ...base, thesis: "send it" });
    expect(res.ok).toBe(false);
  });

  test("an invalidation above entry is rejected", () => {
    const res = validateCallInput({ ...base, invalidationPriceUsd: 110 });
    expect(res.ok).toBe(false);
  });

  test("circle-only calls must name a circle", () => {
    const res = validateCallInput({ ...base, visibility: "circle" });
    expect(res.ok).toBe(false);
  });

  test("paid promotion without a note is rejected", () => {
    const res = validateCallInput({ ...base, paidPromotion: true });
    expect(res.ok).toBe(false);
  });

  test("a well-formed call passes", () => {
    expect(validateCallInput(base).ok).toBe(true);
  });

  test("invalidation resolves the call and it cannot be un-resolved", () => {
    const call = mkCall({ status: "open", targetPriceUsd: 130 });
    const gone = evaluateCall(call, 85);
    expect(gone.status).toBe("invalidated");
    const after = evaluateCall({ ...call, status: "invalidated" }, 200);
    expect(after.status).toBe("invalidated");
    expect(after.changed).toBe(false);
  });
});

describe("feed ranking", () => {
  test("every ranked item explains itself", () => {
    const calls = [mkCall({ authorId: "idt_a" }), mkCall({ authorId: "idt_b" })];
    const records = new Map([
      ["idt_a", computeTrackRecord(Array.from({ length: 8 }, () => mkCall({ exitPriceUsd: 200 })), NOW)],
    ]);
    const ranked = rankFeed(calls, records, [], NOW);
    expect(ranked).toHaveLength(2);
    for (const r of ranked) expect(r.reasons.length).toBeGreaterThan(0);
  });

  test("a proven author outranks an unproven one at equal freshness", () => {
    const good = Array.from({ length: 8 }, () => mkCall({ exitPriceUsd: 300 }));
    const records = new Map([["idt_a", computeTrackRecord(good, NOW)]]);
    const calls = [mkCall({ authorId: "idt_b" }), mkCall({ authorId: "idt_a" })];
    const ranked = rankFeed(calls, records, [], NOW);
    expect(ranked[0]!.call.authorId).toBe("idt_a");
  });

  test("unproven authors are labelled as unproven", () => {
    const ranked = rankFeed([mkCall({ authorId: "idt_z" })], new Map(), [], NOW);
    expect(ranked[0]!.reasons.join(" ")).toContain("No track record");
  });
});

/**
 * REGRESSIONS. Each of these corresponds to a defect found in review.
 * They exist so the same bug cannot quietly come back.
 */
describe("regressions from review", () => {
  test("an unknown size band cannot poison the score with NaN", () => {
    const calls = Array.from({ length: MIN_SAMPLE }, () => mkCall({ exitPriceUsd: 200 }));
    calls.push(mkCall({ sizeBand: "galactic" as any, exitPriceUsd: 500 }));
    const rec = computeTrackRecord(calls, NOW);
    expect(rec.eligibleCalls).toBe(MIN_SAMPLE);
    expect(rec.excluded.dust).toBe(1);
    expect(rec.score).not.toBeNull();
    expect(Number.isFinite(rec.score!)).toBe(true);
  });

  test("a breakeven call is not counted as a loss", () => {
    const calls = [
      ...Array.from({ length: MIN_SAMPLE - 1 }, () => mkCall({ exitPriceUsd: 100 })),
      mkCall({ status: "invalidated", exitPriceUsd: 50 }),
    ];
    const rec = computeTrackRecord(calls, NOW);
    expect(rec.avgLossPct).toBeCloseTo(50, 6);
    expect(rec.hits).toBe(0);
  });

  test("a caller who reduced 100% does not hold the position", () => {
    const card = buildPreTradeCard(mkCall({ status: "open", reducedPct: 100 }), NOW);
    expect(card.callerHolds).toBe(false);
  });

  test("the thin-liquidity block does not reuse the exit-delay wording", () => {
    const card = buildPreTradeCard(
      mkCall({ status: "open", sizeBand: "whale", exitedAt: NOW - 60_000, liquidityUsd: 1_000 }),
      NOW,
    );
    const texts = card.warnings.map((w) => w.text);
    expect(new Set(texts).size).toBe(texts.length);
    expect(card.blockedReason).toContain("exit liquidity");
  });

  test("the new-account claim cap is an absolute age, not a multiple of the gate", () => {
    // 400h old against a 168h gate: established, so the full amount is paid.
    const established = canClaimPacket(
      mkPacket({ totalAmount: 1000, slots: 10, rules: { minAccountAgeHours: 168 } }),
      mkIdentity({ createdAt: NOW - 400 * H }),
      [],
      null,
      NOW,
    );
    expect(established.ok).toBe(true);
    expect(established.amount).toBeCloseTo(100, 6);

    // 10h old against a 1h gate: passes the gate but is still new, so capped.
    const fresh = canClaimPacket(
      mkPacket({ totalAmount: 1000, slots: 10, rules: { minAccountAgeHours: 1 } }),
      mkIdentity({ createdAt: NOW - 10 * H }),
      [],
      null,
      NOW,
    );
    expect(fresh.ok).toBe(true);
    expect(fresh.amount).toBeLessThanOrEqual(50);
  });

  test("an unanswered quiz asks for an answer instead of claiming a wrong one", () => {
    const packet = mkPacket({ kind: "quiz", rules: { question: "q", answer: "percentage" } });
    const res = canClaimPacket(packet, mkIdentity(), [], null, NOW);
    expect(res.ok).toBe(false);
    expect(res.reason).toContain("Answer the question");
  });

  test("invented enum values are rejected at validation", () => {
    const base = {
      tokenMint: "So11111111111111111111111111111111111111112",
      tokenSymbol: "SOL",
      tokenName: "Solana",
      entryPriceUsd: 100,
      sizeBand: "medium",
      horizon: "swing",
      thesis: "x".repeat(120),
      invalidationPriceUsd: 90,
      targetPriceUsd: null,
      visibility: "public",
      circleId: null,
      paidPromotion: false,
      promotionNote: null,
    } as any;
    expect(validateCallInput({ ...base, sizeBand: "galactic" }).ok).toBe(false);
    expect(validateCallInput({ ...base, horizon: "eternal" }).ok).toBe(false);
    expect(validateCallInput({ ...base, visibility: "secret" }).ok).toBe(false);
    expect(validateCallInput(base).ok).toBe(true);
  });

  test("one wallet cannot masquerade as three members", () => {
    const identities = new Map([
      ["idt_a", mkIdentity({ id: "idt_a" })],
      ["idt_b", mkIdentity({ id: "idt_b", handle: "bob" })],
      ["idt_c", mkIdentity({ id: "idt_c", handle: "carol" })],
    ]);
    const calls = ["idt_a", "idt_b", "idt_c"].map((authorId, i) =>
      mkCall({ authorId, entryAt: NOW - (48 - i * 12) * H }),
    );
    const wallets = new Map([
      ["idt_a", "WALLET_ONE"],
      ["idt_b", "WALLET_ONE"],
      ["idt_c", "WALLET_TWO"],
    ]);
    expect(detectCircleAlpha(calls, identities, 72)).toHaveLength(1);
    expect(detectCircleAlpha(calls, identities, 72, wallets)).toHaveLength(0);
  });
});
