/**
 * Domain types. Pure data — no DB, no framework imports, so the rules can be
 * unit tested in isolation and reused by any surface.
 */

export type SizeBand = "dust" | "small" | "medium" | "large" | "whale";
export type Horizon = "scalp" | "swing" | "long";
export type Visibility = "public" | "circle" | "private";
export type CallStatus = "open" | "target" | "invalidated" | "closed";
export type CircleRole = "owner" | "mod" | "member";
export type PacketKind = "equal" | "random" | "first-n" | "quiz" | "call";

export interface Identity {
  id: string;
  handle: string;
  displayName: string;
  bio: string;
  createdAt: number;
  /** Light verification (device attestation / social link). Gates badges, not data. */
  verified: boolean;
  /** Optional: link out to the social account that claims this identity. */
  socialHandle: string | null;
  /** Custom profile image URL; null falls back to a generated avatar from the
   *  handle. Served from this app when uploaded; any https URL also works. */
  avatarUrl?: string | null;
  /** Demo mode: show seeded demo data when true, hide it when false. */
  demoMode?: boolean;
}

export interface LinkedWallet {
  id: string;
  identityId: string;
  address: string;
  /** Proven by ed25519 signature over a server nonce. */
  verifiedAt: number | null;
  isPrimary: boolean;
  /** Set when funds are observed moving between this wallet and an unlinked one. */
  outflowFlagAt: number | null;
}

export interface Call {
  id: string;
  authorId: string;
  tokenMint: string;
  tokenSymbol: string;
  tokenName: string;
  entryPriceUsd: number;
  entryAt: number;
  sizeBand: SizeBand;
  horizon: Horizon;
  thesis: string;
  invalidationPriceUsd: number;
  targetPriceUsd: number | null;
  visibility: Visibility;
  circleId: string | null;
  paidPromotion: boolean;
  promotionNote: string | null;
  status: CallStatus;
  currentPriceUsd: number;
  /** Set when the author reports (or the indexer observes) a full exit. */
  exitedAt: number | null;
  /** 0–100. Partial reductions are disclosed, not hidden. */
  reducedPct: number;
  liquidityUsd: number;
  /** Realised price when the call closed. Null while open. */
  exitPriceUsd: number | null;
  closedAt: number | null;
  endorsements: number;
  createdAt: number;
  isDemo: boolean;
}

export type CallUpdateKind =
  | "invalidation"
  | "target"
  | "reduced"
  | "exited"
  | "price-check"
  | "thesis-update";

export interface CallUpdate {
  id: string;
  callId: string;
  kind: CallUpdateKind;
  message: string;
  priceAt: number | null;
  /** Auto updates cannot be deleted by the author — that is the whole point. */
  auto: boolean;
  createdAt: number;
}

export interface Circle {
  id: string;
  slug: string;
  name: string;
  description: string;
  ownerId: string;
  visibility: "public" | "private" | "request";
  memberCap: number;
  paid: boolean;
  priceUsd: number;
  createdAt: number;
  isDemo: boolean;
}

export interface CircleMember {
  circleId: string;
  identityId: string;
  role: CircleRole;
  joinedAt: number;
}

export interface Packet {
  id: string;
  creatorId: string;
  circleId: string | null;
  kind: PacketKind;
  title: string;
  tokenSymbol: string;
  tokenMint: string | null;
  decimals: number;
  totalAmount: number;
  depositedAmount: number;
  totalSent: number;
  slots: number;
  claimedCount: number;
  /** Escrow wallet address holding this packet's token pool. Claimers sign transfers from here. */
  escrowAddress: string | null;
  /** Quiz answer, call reference, streak rule, etc. */
  rules: {
    question?: string;
    answer?: string;
    callId?: string;
    minAccountAgeHours?: number;
    maxClaimsPerUser?: number;
  };
  expiresAt: number;
  createdAt: number;
  isDemo: boolean;
}

export interface PacketClaim {
  id: string;
  packetId: string;
  identityId: string;
  amount: number;
  status: "pending" | "settled" | "failed";
  settledAmount: number | null;
  txHash: string | null;
  settledAt: number | null;
  failureReason: string | null;
  requestId: string | null;
  createdAt: number;
}

export interface Token {
  id: string;
  mint: string;
  symbol: string;
  decimals: number;
  isActive: boolean;
  reserveBalance: number;
  updatedAt: number;
}

export interface CircleInvite {
  id: string;
  circleId: string;
  inviterId: string;
  code: string;
  usesRemaining: number;
  maxUses: number;
  expiresAt: number;
  createdAt: number;
  usedAt: number | null;
}

export interface CircleJoinRequest {
  id: string;
  circleId: string;
  identityId: string;
  status: "pending" | "approved" | "rejected";
  createdAt: number;
  resolvedAt: number | null;
  resolvedBy: string | null;
}

export interface CircleSubscription {
  id: string;
  circleId: string;
  identityId: string;
  priceUsd: number;
  status: "pending" | "active" | "cancelled";
  createdAt: number;
  updatedAt: number;
  txHash: string | null;
}

export interface Follow {
  followerId: string;
  followeeId: string;
  /** Mirror alerts instead of auto-copy — the default posture. */
  mirrorAlerts: boolean;
  createdAt: number;
}

export interface IndexerState {
  id: string;
  lastBlockSlot: number | null;
  lastPriceUpdate: number | null;
  updatedAt: number;
}

export type NotificationType =
  | "call_target"
  | "call_invalidation"
  | "call_exit"
  | "call_new"
  | "buy_fill"
  | "buy_partial";

export interface Notification {
  id: string;
  identityId: string;
  type: NotificationType;
  title: string;
  body: string;
  data: { callId?: string; tokenSymbol?: string; tokenMint?: string; priceUsd?: number; status?: string } | null;
  read: boolean;
  createdAt: number;
}
