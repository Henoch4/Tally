import { useCallback, useEffect, useRef, useState } from "react";

/* ------------------------------- API types ------------------------------- */

export type SizeBand = "dust" | "small" | "medium" | "large" | "whale";
export type Horizon = "scalp" | "swing" | "long";
export type CallStatus = "open" | "target" | "invalidated" | "closed";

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
  visibility: "public" | "circle" | "private";
  circleId: string | null;
  paidPromotion: boolean;
  promotionNote: string | null;
  status: CallStatus;
  currentPriceUsd: number;
  exitedAt: number | null;
  reducedPct: number;
  liquidityUsd: number;
  exitPriceUsd: number | null;
  closedAt: number | null;
  endorsements: number;
  createdAt: number;
}

export interface Warning {
  severity: "block" | "warn" | "info";
  text: string;
}

export interface PreTrade {
  buyEnabled: boolean;
  blockedReason: string | null;
  delayMinutesRemaining: number;
  callerHolds: boolean;
  callerSizeBand: SizeBand;
  callerExitedAt: number | null;
  callerReducedPct: number;
  liquidityUsd: number;
  estimatedSlippageBps: number;
  warnings: Warning[];
}

export interface ScoredCall {
  call: Call;
  pnlPct: number;
  weight: number;
  decay: number;
}

export interface Record {
  eligibleCalls: number;
  hits: number;
  misses: number;
  hitRate: number | null;
  avgWinPct: number | null;
  avgLossPct: number | null;
  maxDrawdownPct: number;
  medianHoldHours: number | null;
  score: number | null;
  sampleSufficient: boolean;
  excluded: { dust: number; illiquid: number; open: number };
  bestCalls: ScoredCall[];
  worstCalls: ScoredCall[];
}

export interface CallView {
  call: Call;
  author: { id: string; handle: string; displayName: string; verified: boolean; avatarUrl?: string | null; demoMode?: boolean };
  authorRecord: Record;
  circle: { id: string; slug: string; name: string } | null;
  pretrade: PreTrade;
  canView: boolean;
  score?: number;
  reasons?: string[];
  /** Real recorded closes for the sparkline, oldest → newest. */
  spark?: number[];
}

export interface Update {
  id: string;
  callId: string;
  kind: string;
  message: string;
  priceAt: number | null;
  auto: boolean;
  createdAt: number;
}

export interface Alpha {
  tokenMint: string;
  tokenSymbol: string;
  memberCount: number;
  callIds: string[];
  members: { identityId: string; handle: string; calledAt: number }[];
  firstCallAt: number;
  lastCallAt: number;
  windowHours: number;
  circleId?: string | null;
  circleName?: string | null;
}

export interface Circle {
  id: string;
  slug: string;
  name: string;
  description: string;
  ownerId: string;
  visibility: string;
  memberCap: number;
  paid: boolean;
  priceUsd: number;
  memberCount?: number;
  record?: Record;
  openCalls?: number;
}

export interface Packet {
  id: string;
  creatorId: string;
  circleId: string | null;
  kind: "equal" | "random" | "first-n" | "quiz" | "call";
  title: string;
  tokenSymbol: string;
  totalAmount: number;
  slots: number;
  claimedCount: number;
  rules: { question?: string; answer?: string; minAccountAgeHours?: number };
  expiresAt: number;
  circle: { slug: string; name: string } | null;
  creatorHandle: string;
  creatorRecord: Record | null;
  slotsLeft: number;
  claimable: boolean;
  claimReason: string | null;
  perSlot: number;
}

export interface TokenMeta {
  mint: string;
  symbol: string | null;
  name: string | null;
  iconUrl: string | null;
  verified: boolean;
  source: string | null;
  updatedAt: number;
}

export interface Profile {
  id: string;
  handle: string;
  displayName: string;
  bio: string;
  createdAt: number;
  verified: boolean;
  socialHandle: string | null;
  avatarUrl?: string | null;
  followers: number;
  record: Record;
  wallets: { address: string; masked: boolean; verified: boolean; isPrimary: boolean; outflowFlagged: boolean }[];
  demoMode?: boolean;
}

export interface Me {
  id: string;
  handle: string;
  displayName: string;
  verified: boolean;
  record: Record;
}

export interface Bootstrap {
  me: Profile;
  identities: { id: string; handle: string; displayName: string; verified: boolean }[];
  circles: Circle[];
  follows: { followerId: string; followeeId: string; mirrorAlerts: boolean }[];
  myCircleIds?: string[];
  demo?: { identitySwitch: boolean };
  /** True when the API process itself is a demo instance (DEMO_MODE=1). */
  instanceDemo?: boolean;
  /** Set when a stale cookie pointed at an identity that no longer exists. */
  sessionReset?: boolean;
  serverTime: number;
}

/* ------------------------------ fetch layer ------------------------------ */

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "same-origin",
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const text = await res.text();
  let body: any = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      // A static host (e.g. Vercel without an API rewrite) answers /api/* with
      // the SPA HTML page. Say that plainly instead of surfacing a JSON parse
      // error the reader can't act on.
      throw new Error(
        `API unavailable at ${url} — the server returned ${
          res.headers.get("content-type") ?? "an unknown content type"
        } instead of JSON. The API is not reachable from this host.`,
      );
    }
  }
  if (!res.ok) {
    const message = body?.error ?? `request failed (${res.status})`;
    throw new Error(message);
  }
  return body as T;
}

export const api = {
  bootstrap: () => jsonFetch<Bootstrap>("/api/bootstrap"),
  authMe: () => jsonFetch<{ authenticated: boolean; identity?: { id: string; handle: string; displayName: string } }>("/api/auth/me"),
  session: (handle: string) =>
    jsonFetch<{ me: Profile; demo?: boolean }>("/api/session", {
      method: "POST",
      body: JSON.stringify({ handle }),
    }),
  authLogout: () => jsonFetch<{ loggedOut: boolean }>("/api/auth/logout", { method: "POST" }),

  updateProfile: (fields: { displayName?: string; bio?: string; socialHandle?: string | null }) =>
    jsonFetch<{ profile: Profile | null }>("/api/profile", { method: "PATCH", body: JSON.stringify(fields) }),

  setAvatar: (imageBase64: string) =>
    jsonFetch<{ avatarUrl: string; profile: Profile | null }>("/api/profile/avatar", {
      method: "POST",
      body: JSON.stringify({ imageBase64 }),
    }),

  removeAvatar: () =>
    jsonFetch<{ avatarUrl: null; profile: Profile | null }>("/api/profile/avatar", { method: "DELETE" }),

  getDemoMode: () => jsonFetch<{ demoMode: boolean }>("/api/settings/demo-mode"),
  candles: (mint: string, tf: "minute" | "hour" | "day" = "hour", limit = 90) =>
    jsonFetch<{
      mint: string;
      timeframe: string;
      candles: { t: number; o: number; h: number; l: number; c: number; v: number }[];
      pool: { dex: string; liquidityUsd: number; priceUsd: number; symbol: string } | null;
      degraded: boolean;
    }>(`/api/candles/${encodeURIComponent(mint)}?tf=${tf}&limit=${limit}`),
  setDemoMode: (enable: boolean) =>
    jsonFetch<{ demoMode: boolean }>("/api/settings/demo-mode", {
      method: "POST",
      body: JSON.stringify({ enable }),
    }),
  /** Sparklines already stored server-side. Fast; may omit mints not yet warm. */
  sparks: (mints: string[]) =>
    jsonFetch<{ sparks: { [mint: string]: number[] } }>(
      `/api/sparks?mints=${encodeURIComponent(mints.join(","))}`,
    ),
  walletNonce: (address: string) =>
    jsonFetch<{ nonce: string; message: string }>("/api/wallets/nonce", {
      method: "POST",
      body: JSON.stringify({ address }),
    }),
  walletLink: (address: string, signature: string) =>
    jsonFetch<{ linked: true; address: string; identity: { id: string; handle: string } }>(
      "/api/wallets/link",
      { method: "POST", body: JSON.stringify({ address, signature }) },
    ),
  feed: (cursor?: string, limit = 50) =>
    jsonFetch<{ items: CallView[]; alpha: Alpha[]; stats: any; nextCursor: number | null }>(
      `/api/feed?cursor=${cursor ?? ""}&limit=${limit}`,
    ),
  call: (id: string) => jsonFetch<CallView & { updates: Update[] }>(`/api/calls/${id}`),
  createCall: (payload: {
    tokenMint: string;
    tokenSymbol: string;
    tokenName: string;
    entryPriceUsd: number;
    invalidationPriceUsd: number;
    targetPriceUsd: number | null;
    sizeBand: SizeBand;
    horizon: Horizon;
    thesis: string;
    visibility: "public" | "circle" | "private";
    circleId: string | null;
    liquidityUsd: number;
    paidPromotion: boolean;
    promotionNote: string | null;
  }) =>
    jsonFetch<{ call: Call }>("/api/calls", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  circles: () => jsonFetch<{ items: Circle[] }>("/api/circles"),
  circle: (slug: string) =>
    jsonFetch<{
      circle: Circle;
      members: { identityId: string; handle: string; displayName: string; role: string }[];
      calls: CallView[];
      alpha: Alpha[];
      leaderboard: {
        identityId: string;
        handle: string;
        displayName: string;
        role: string;
        score: number | null;
        hitRate: number | null;
        eligibleCalls: number;
        sampleSufficient: boolean;
      }[];
      record: Record;
      isMember: boolean;
    }>(`/api/circles/${slug}`),
  packets: () => jsonFetch<{ items: Packet[]; myClaims: any[] }>("/api/packets"),
  joinCircle: (slug: string, inviteCode?: string) =>
    jsonFetch<{ joined: boolean; note?: string | null }>(`/api/circles/${slug}/join`, {
      method: "POST",
      body: JSON.stringify(inviteCode ? { inviteCode } : {}),
    }),
  createInvite: (slug: string, opts?: { maxUses?: number; expiresInH?: number }) =>
    jsonFetch<{ id: string; code: string; maxUses: number; expiresAt: number }>(
      `/api/circles/${slug}/invite`,
      { method: "POST", body: JSON.stringify(opts ?? {}) },
    ),
  listInvites: (slug: string) =>
    jsonFetch<{
      items: { id: string; code: string; usesRemaining: number; maxUses: number; expiresAt: number; createdAt: number }[];
    }>(`/api/circles/${slug}/invites`),
  checkoutCircle: (slug: string) =>
    jsonFetch<{ id: string; priceUsd: number; currency: string }>(`/api/circles/${slug}/checkout`, { method: "POST" }),
  confirmCircleCheckout: (slug: string, subscriptionId: string, signature: string) =>
    jsonFetch<{ joined: boolean; note?: string | null }>(`/api/circles/${slug}/checkout/confirm`, {
      method: "POST",
      body: JSON.stringify({ subscriptionId, signature }),
    }),
  claim: (id: string, answer?: string, requestId?: string) =>
    jsonFetch<{
      claimed: number;
      simulated: boolean;
      status: string;
      txSignature: string | null;
      error: string | null;
      note: string;
    }>(`/api/packets/${id}/claim`, {
      method: "POST",
      body: JSON.stringify({ answer, request_id: requestId }),
    }),
  tokens: () => jsonFetch<{ items: { id: string; mint: string; symbol: string; decimals: number; isActive: boolean; reserveBalance: number }[] }>("/api/tokens"),

  tokenMetadata: () =>
    jsonFetch<{
      items: TokenMeta[];
      byMint: { [key: string]: TokenMeta };
      bySymbol: { [key: string]: TokenMeta };
    }>("/api/token-metadata"),

  refreshTokenMetadata: (mints?: string[]) =>
    jsonFetch<{ synced: number; items: TokenMeta[] }>("/api/token-metadata/refresh", {
      method: "POST",
      body: JSON.stringify({ mints: mints ?? [] }),
    }),
  createToken: (mint: string, symbol: string, decimals?: number) =>
    jsonFetch<{ id: string; mint: string; symbol: string; decimals: number; isActive: boolean; reserveBalance: number }>(
      "/api/tokens",
      { method: "POST", body: JSON.stringify({ mint, symbol, decimals }) },
    ),
  deleteToken: (mint: string) =>
    jsonFetch<{ deleted: boolean; mint: string }>(`/api/tokens/${mint}`, { method: "DELETE" }),
  profile: (handle: string) =>
    jsonFetch<{ profile: Profile; record: Record; calls: CallView[]; isFollowing: boolean; isSelf: boolean }>(
      `/api/profiles/${handle}`,
    ),
  follow: (handle: string, following: boolean) =>
    jsonFetch<{ following: boolean }>("/api/follow", {
      method: "POST",
      body: JSON.stringify({ handle, following }),
    }),
  refreshPrices: () =>
    jsonFetch<{ updated: number; resolved: number; degraded: boolean; requested: number }>(
      "/api/prices/refresh",
      { method: "POST" },
    ),
  quote: (callId: string, usd: number) =>
    jsonFetch<any>(`/api/quote?callId=${callId}&usd=${usd}`),
  postCallMessage: (callId: string, body: { message: string; priceAt?: number; kind?: string }) =>
    jsonFetch<{
      id: string;
      callId: string;
      kind: string;
      message: string;
      priceAt: number | null;
      auto: boolean;
      createdAt: number;
      author: {
        id: string;
        handle: string;
        displayName: string;
        verified: boolean;
        avatarUrl: string | null;
      };
    }>(`/api/calls/${callId}/messages`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  buy: (callId: string, usd: number) =>
    jsonFetch<{
      id: string;
      callId: string;
      kind: string;
      message: string;
      priceAt: number | null;
      auto: boolean;
      createdAt: number;
      author: {
        id: string;
        handle: string;
        displayName: string;
        verified: boolean;
        avatarUrl: string | null;
      };
    }>(`/api/calls/${callId}/buy`, {
      method: "POST",
      body: JSON.stringify({ usd }),
    }),
  notifications: (unreadOnly = false) =>
    jsonFetch<{
      items: {
        id: string;
        identityId: string;
        type: string;
        title: string;
        body: string;
        data: {
          callId?: string;
          tokenSymbol?: string;
          tokenMint?: string;
          priceUsd?: number;
          status?: string;
        } | null;
        read: boolean;
        createdAt: number;
      }[];
      unreadCount: number;
    }>(`/api/notifications?unread=${unreadOnly ? 1 : 0}`),
  markNotificationRead: (id: string) =>
    jsonFetch<{ ok: boolean; changed: boolean }>(`/api/notifications/${id}/read`, {
      method: "POST",
    }),
  markAllNotificationsRead: () =>
    jsonFetch<{ ok: boolean; changed: boolean }>("/api/notifications/read-all", {
      method: "POST",
    }),
};

/* --------------------------------- hooks --------------------------------- */

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const alive = useRef(true);

  const run = useCallback(() => {
    setLoading(true);
    setError(null);
    fn()
      .then((result) => {
        if (alive.current) setData(result);
      })
      .catch((err) => {
        if (alive.current) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (alive.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    alive.current = true;
    run();
    return () => {
      alive.current = false;
    };
  }, [run]);

  return { data, error, loading, reload: run, setData };
}

/* ------------------------------ formatting ------------------------------- */

export function usd(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (value === 0) return "$0";
  const abs = Math.abs(value);
  if (abs >= 1000) return `$${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (abs >= 1) return `$${value.toFixed(2)}`;
  if (abs >= 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toPrecision(3)}`;
}

export function pct(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${value.toFixed(digits)}%`;
}

export function compact(value: number): string {
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(1)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}k`;
  return `$${value.toFixed(0)}`;
}

export function timeAgo(ts: number, now = Date.now()): string {
  const diff = Math.max(0, now - ts);
  const m = Math.floor(diff / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return `${Math.floor(d / 30)}mo ago`;
}

export function remaining(ts: number, now = Date.now()): string {
  const diff = ts - now;
  if (diff <= 0) return "expired";
  const h = Math.floor(diff / 3_600_000);
  if (h < 1) return `${Math.max(1, Math.floor(diff / 60_000))}m left`;
  if (h < 48) return `${h}h left`;
  return `${Math.floor(h / 24)}d left`;
}

export const SIZE_ORDER: SizeBand[] = ["dust", "small", "medium", "large", "whale"];
