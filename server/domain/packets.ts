import type { Identity, Packet, PacketClaim } from "./types.ts";

export const DEFAULT_MAX_CLAIMS_PER_USER = 1;
export const DEFAULT_MIN_ACCOUNT_AGE_HOURS = 24;
export const MAX_PACKET_AMOUNT_NEW_ACCOUNT = 50;

/**
 * "New account" is an absolute age, not a multiple of the packet's own minimum.
 * Deriving it from `minAge` made a 168h packet keep capping users for 49 days.
 */
export const MAX_NEW_ACCOUNT_AGE_HOURS = 72;

const HOUR_MS = 3_600_000;

export interface ClaimCheck {
  ok: boolean;
  reason: string | null;
  amount: number;
}

/** Deterministic pseudo-random in [0,1) so a retry does not re-roll the amount. */
function seededUnit(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100_000) / 100_000;
}

export function computeClaimAmount(packet: Packet, identityId: string): number {
  if (packet.slots <= 0) return 0;
  if (packet.kind === "random") {
    // Triangular around the mean so nobody gets 100x the median.
    const mean = packet.totalAmount / packet.slots;
    const u = seededUnit(`${packet.id}:${identityId}`);
    return Math.round((mean * (0.4 + u * 1.2) + Number.EPSILON) * 1e6) / 1e6;
  }
  return Math.round((packet.totalAmount / packet.slots + Number.EPSILON) * 1e6) / 1e6;
}

/**
 * What is actually left in the pool. A random split is drawn per claim, so the
 * advertised total is only a ceiling if the awarded sum is tracked and clamped
 * against it — otherwise the ledger can pay out more than the packet holds.
 */
export function remainingPacketAmount(packet: Packet, alreadyAwarded: number): number {
  return Math.max(0, packet.totalAmount - Math.max(0, alreadyAwarded));
}

/** Clamp a drawn amount to the remaining pool, rounded to token precision. */
export function clampToPool(amount: number, remaining: number): number {
  return Math.max(0, Math.round(Math.min(amount, remaining) * 1e6) / 1e6);
}

/**
 * Claim rules. Every one of these exists because of a specific abuse:
 *   - account age  → freshly minted sybil batches
 *   - one per user → same person, many devices
 *   - slots        → packet exhaustion
 *   - amount cap   → new accounts draining a packet before real members see it
 *   - quiz         → proof the claimer engaged with the thesis
 */
export function canClaimPacket(
  packet: Packet,
  identity: Identity,
  existingClaims: PacketClaim[],
  answer: string | null = null,
  now: number = Date.now(),
): ClaimCheck {
  if (now > packet.expiresAt) {
    return { ok: false, reason: "This packet has expired.", amount: 0 };
  }
  if (packet.claimedCount >= packet.slots) {
    return { ok: false, reason: "Packet is empty — all slots claimed.", amount: 0 };
  }

  // Failed settlements release their reservation: they neither consume a
  // per-user claim nor pool funds, so the user may retry.
  const mine = existingClaims.filter(
    (c) => c.packetId === packet.id && c.identityId === identity.id && c.status !== "failed",
  );
  const maxPerUser = packet.rules.maxClaimsPerUser ?? DEFAULT_MAX_CLAIMS_PER_USER;
  if (mine.length >= maxPerUser) {
    return { ok: false, reason: "You have already claimed from this packet.", amount: 0 };
  }

  const minAge = packet.rules.minAccountAgeHours ?? DEFAULT_MIN_ACCOUNT_AGE_HOURS;
  const ageHours = (now - identity.createdAt) / HOUR_MS;
  if (ageHours < minAge) {
    const wait = Math.ceil(minAge - ageHours);
    return {
      ok: false,
      reason: `Account must be at least ${minAge}h old. Try again in ${wait}h.`,
      amount: 0,
    };
  }

  if (packet.kind === "quiz") {
    const expected = packet.rules.answer?.trim().toLowerCase();
    if (!expected) {
      return { ok: false, reason: "This packet is misconfigured (no answer set).", amount: 0 };
    }
    const given = answer?.trim().toLowerCase() ?? "";
    if (!given) {
      return { ok: false, reason: "Answer the question to claim.", amount: 0 };
    }
    if (given !== expected) {
      return { ok: false, reason: "Not quite. Read the thesis again and retry.", amount: 0 };
    }
  }

  let amount = computeClaimAmount(packet, identity.id);
  if (ageHours < MAX_NEW_ACCOUNT_AGE_HOURS) {
    amount = Math.min(amount, MAX_PACKET_AMOUNT_NEW_ACCOUNT);
  }

  return { ok: true, reason: null, amount };
}
