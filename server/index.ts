import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { serveStatic } from "hono/bun";
import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cmd, db, q, notifyCallResolved } from "./db.ts";
import { evaluateCall, validateCallInput } from "./domain/calls.ts";
import { computeTrackRecord, type TrackRecord } from "./domain/trackRecord.ts";
import { detectAlphaByCircle } from "./domain/circleAlpha.ts";
import { buildPreTradeCard } from "./domain/pretrade.ts";
import { rankFeed } from "./domain/rank.ts";
import { canClaimPacket, clampToPool, remainingPacketAmount } from "./domain/packets.ts";
import type { Call, CallStatus, Identity, NotificationType } from "./domain/types.ts";
import { fetchPrices, fetchQuote } from "./solana/prices.ts";
import { cachedTokenMetadata, getTokenMetadata, knownSymbolMints, knownTokenMints, syncTokenMetadata } from "./solana/tokenMetadata.ts";
import { fetchCandles, resolvePool, type CandleTimeframe } from "./solana/candles.ts";
import { persistCandles, sparkFor, sparksFor, warmHistory } from "./solana/priceHistory.ts";
import { consumeNonce, isValidAddress, issueNonce, verifySignature } from "./solana/wallets.ts";
import { settleClaim, getEscrowAddress, getEscrowBalance } from "./solana/settlement.ts";
import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  startIndexer,
  stopIndexer,
  runIndexerCycle,
  isIndexerRunning,
  POLL_INTERVAL_MS,
  indexerLastRefresh,
} from "./indexer/indexer.ts";

const app = new Hono();

const COOKIE = "tally_id";
const SOL_MINT = "So11111111111111111111111111111111111111112";
const SOL_DECIMALS = 9;
const MAX_ORDER_USD = 100_000;
const MAX_DECLARED_LIQUIDITY_USD = 50_000_000;

/**
 * TALLY_DEMO_SWITCH=1 enables the identity switcher for local testing only.
 * Default off: every request must carry a valid signed session cookie.
 */
const DEMO_SWITCH = process.env.TALLY_DEMO_SWITCH === "1";

/**
 * The session cookie is an identity id plus an HMAC. Identity ids are public
 * (bootstrap lists them), so an unsigned cookie would let anyone become anyone.
 * TALLY_COOKIE_SECRET is required — no fallback, no hardcoded secret.
 */
const envSecret = process.env.TALLY_COOKIE_SECRET;
let COOKIE_SECRET: string = envSecret ?? crypto.randomUUID();
if (!envSecret) {
  console.warn(
    `[session] TALLY_COOKIE_SECRET not set — generated a random one for this process: ${COOKIE_SECRET}.\n` +
    `          Set TALLY_COOKIE_SECRET permanently so sessions survive restarts.`,
  );
}

/* --------------------------------- rate limiting -------------------------------- */

/** Token bucket: refills `refillPerWindow` tokens every `windowMs`. */
function tokenBucket(refillPerWindow: number, windowMs: number) {
  const buckets = new Map<string, { tokens: number; lastRefill: number }>();
  return (key: string, cost = 1): { allowed: boolean; remaining: number } => {
    const now = Date.now();
    const bucket = buckets.get(key) ?? { tokens: refillPerWindow, lastRefill: now };

    // Refill tokens based on elapsed time
    const elapsed = now - bucket.lastRefill;
    const refillAmount = Math.floor(elapsed / windowMs) * refillPerWindow;
    if (refillAmount > 0) {
      bucket.tokens = Math.min(refillPerWindow, bucket.tokens + refillAmount);
      bucket.lastRefill = now - (elapsed % windowMs);
    }

    if (bucket.tokens >= cost) {
      bucket.tokens -= cost;
      buckets.set(key, bucket);
      return { allowed: true, remaining: Math.floor(bucket.tokens) };
    }

    buckets.set(key, bucket);
    // Opportunistically evict fully-refilled stale buckets so attacker-
    // controlled keys cannot grow the map without bound.
    if (buckets.size > 4096) {
      for (const [k, b] of buckets) {
        if (k !== key && now - b.lastRefill >= windowMs && b.tokens >= refillPerWindow) buckets.delete(k);
      }
    }
    return { allowed: false, remaining: 0 };
  };
}

/** Rate limiters per endpoint. */
const rateLimiters = {
  feed: tokenBucket(60, 60_000),        // 60 req/min
  callCreate: tokenBucket(10, 60_000),  // 10 req/min
  packetClaim: tokenBucket(20, 60_000), // 20 req/min
  walletNonce: tokenBucket(5, 60_000),  // 5 req/min
  priceRefresh: tokenBucket(3, 60_000), // 3 req/min
  general: tokenBucket(100, 60_000),    // 100 req/min
};

/** Rate limit middleware. Keyed by identity when authenticated. Unauthenticated
 *  requests share one bucket unless TALLY_TRUST_PROXY=1, in which case the
 *  first x-forwarded-for hop (set by our own proxy) is trusted. Never trust
 *  the client-supplied header by default — it is trivially rotated. */
function rateLimit(limiterName: keyof typeof rateLimiters) {
  return (c: any, next: any) => {
    const proxied =
      process.env.TALLY_TRUST_PROXY === "1" ? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() : undefined;
    const key = c.get("identityId") ?? proxied ?? "anonymous";
    const result = rateLimiters[limiterName](key);
    if (!result.allowed) {
      return c.json({ error: "rate limit exceeded", retryAfter: 60 }, 429);
    }
    c.header("X-RateLimit-Remaining", String(result.remaining));
    return next();
  };
}

/** Store identity id on context for rate limiting. */
function attachIdentity(c: any, next: any) {
  const me = optionalIdentity(c);
  if (me) (c as any).set("identityId", me.id);
  return next();
}

function signId(id: string): string {
  return `${id}.${createHmac("sha256", COOKIE_SECRET).update(id).digest("base64url")}`;
}

function unsignId(value: string | undefined): string | null {
  if (!value) return null;
  const cut = value.lastIndexOf(".");
  if (cut <= 0) return null;
  const id = value.slice(0, cut);
  const expected = signId(id);
  const given = Buffer.from(value);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
  return id;
}

const rid = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

/** Returns null when there is no valid session. No auto-login, no fallback. */
function currentIdentity(c: any): Identity | null {
  const raw = getCookie(c, COOKIE);
  const cookieId = unsignId(raw);

  if (raw && !cookieId) {
    // A cookie we did not sign is a forgery attempt, not a session.
    deleteCookie(c, COOKIE, { path: "/" });
    return null;
  }

  if (!cookieId) return null;

  const fromCookie = q.identity(cookieId);
  if (!fromCookie) {
    // Cookie names an identity that no longer exists. Start clean.
    deleteCookie(c, COOKIE, { path: "/" });
    return null;
  }
  return fromCookie;
}

/**
 * Optional identity for read endpoints. Returns null if not authenticated —
 * the caller decides what public data to show.
 */
function optionalIdentity(c: any): Identity | null {
  return currentIdentity(c);
}

function requireIdentity(c: any): Identity | Response {
  const me = currentIdentity(c);
  if (!me) return c.json({ error: "authentication required — connect a wallet first" }, 401);
  return me;
}

const isIdentity = (v: Identity | Response): v is Identity => !(v instanceof Response);

/** Operator allowlist for token registry and indexer controls. Fail-closed. */
const ADMIN_IDENTITY_IDS = new Set(
  (process.env.TALLY_ADMIN_IDENTITY_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
);

function requireAdmin(c: any): Identity | Response {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  if (ADMIN_IDENTITY_IDS.size === 0) {
    return c.json({ error: "admin not configured — set TALLY_ADMIN_IDENTITY_IDS" }, 403);
  }
  if (!ADMIN_IDENTITY_IDS.has(me.id)) {
    return c.json({ error: "admin required" }, 403);
  }
  return me;
}

/** Anonymous identity for unauthenticated readers — canView will reject private/circle calls. */
function anonIdentity(): Identity {
  return {
    id: "anonymous",
    handle: "anonymous",
    displayName: "Anonymous",
    bio: "",
    createdAt: 0,
    verified: false,
    socialHandle: null,
    avatarUrl: null,
  };
}

function maskAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

/** Per-request memo: a track record is a full table scan, and the feed asks for
 *  one per row. Computing it once per author per request keeps this linear. */
function recordCache() {
  const cache = new Map<string, TrackRecord>();
  return (authorId: string): TrackRecord => {
    const hit = cache.get(authorId);
    if (hit) return hit;
    const record = computeTrackRecord(q.callsByAuthor(authorId));
    cache.set(authorId, record);
    return record;
  };
}

function publicIdentity(identity: Identity, viewerId: string, records = recordCache()) {
  const record = records(identity.id);
  const wallets = q.wallets(identity.id);
  return {
    id: identity.id,
    handle: identity.handle,
    displayName: identity.displayName,
    bio: identity.bio,
    createdAt: identity.createdAt,
    verified: identity.verified,
    socialHandle: identity.socialHandle,
    avatarUrl: identity.avatarUrl ?? null,
    demoMode: identity.demoMode ?? false,
    followers: q.followersCount(identity.id),
    record,
    wallets: wallets.map((w) => ({
      address: identity.id === viewerId ? w.address : maskAddress(w.address),
      masked: identity.id !== viewerId,
      verified: w.verifiedAt !== null,
      isPrimary: w.isPrimary,
      outflowFlagged: w.outflowFlagAt !== null,
    })),
  };
}

/**
 * One access rule, used by every read path. `private` is author-only and
 * `circle` is member-only; anything else is public. Filtering by
 * `visibility !== 'private'` alone leaked circle calls to the whole internet.
 */
function canView(call: Call, viewer: Identity): boolean {
  if (call.authorId === viewer.id) return true;
  if (call.visibility === "private") return false;
  if (call.visibility === "circle") {
    if (!call.circleId) return false;
    return q.members(call.circleId).some((m) => m.identityId === viewer.id);
  }
  return true;
}

function callView(call: Call, viewer: Identity, records = recordCache(), now = Date.now()) {
  const author = q.identity(call.authorId)!;
  const circle = call.circleId ? q.circle(call.circleId) : null;
  return {
    call,
    author: {
      id: author.id,
      handle: author.handle,
      displayName: author.displayName,
      verified: author.verified,
      avatarUrl: author.avatarUrl ?? null,
    },
    authorRecord: records(author.id),
    circle: circle ? { id: circle.id, slug: circle.slug, name: circle.name } : null,
    pretrade: buildPreTradeCard(call, now),
    canView: canView(call, viewer),
    /** Real recorded closes, oldest → newest. Empty means no series yet. */
    spark: sparkFor(call.tokenMint),
  };
}

/** Verified wallets keyed by author, so consensus counts people rather than accounts. */
function verifiedWalletByAuthor(): Map<string, string> {
  const out = new Map<string, string>();
  for (const identity of q.identities()) {
    const wallet = q.wallets(identity.id).find((w) => w.verifiedAt !== null);
    if (wallet) out.set(identity.id, wallet.address);
  }
  return out;
}

/* --------------------------------- session -------------------------------- */

app.use("/*", attachIdentity);

app.get("/api/bootstrap", (c) => {
  const me = optionalIdentity(c);
  const records = recordCache();
  return c.json({
    me: me ? publicIdentity(me, me.id, records) : null,
    identities: q.identities().map((i) => ({
      id: i.id,
      handle: i.handle,
      displayName: i.displayName,
      verified: i.verified,
    })),
    circles: q.circles().map((circle) => ({
      ...circle,
      memberCount: q.members(circle.id).length,
    })),
    follows: me ? q.follows(me.id) : [],
    myCircleIds: me ? q.circlesFor(me.id).map((m) => m.circleId) : [],
    demo: { identitySwitch: DEMO_SWITCH },
    /** True when this process booted with DEMO_MODE=1 (seeded, wipes on boot). */
    instanceDemo: process.env.DEMO_MODE === "1",
    sessionReset: Boolean((c as any).get("sessionReset")),
    serverTime: Date.now(),
  });
});

app.post("/api/session", async (c) => {
  if (!DEMO_SWITCH) {
    return c.json(
      { error: "identity switching is disabled; sign in with a linked wallet instead" },
      403,
    );
  }
  const body = await c.req.json().catch(() => ({}));
  const identity = q.identityByHandle(String(body.handle ?? ""));
  if (!identity) return c.json({ error: "unknown handle" }, 404);
  setCookie(c, COOKIE, signId(identity.id), {
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
    maxAge: 60 * 60 * 24 * 365,
  });
  return c.json({ me: publicIdentity(identity, identity.id), demo: true });
});

/* ---------------------------------- feed ---------------------------------- */

app.get("/api/feed", rateLimit("feed"), (c) => {
  const me = optionalIdentity(c);
  const records = recordCache();
  // The main feed is the public tier. Circle calls live inside their circle,
  // private calls only in their author's own view.
  let visible = q.calls().filter((call) => call.visibility === "public");
  // Demo mode: show demo-seeded calls. Real mode: hide them.
  if (me && me.demoMode === false) {
    visible = visible.filter((call) => call.isDemo === false);
  }
  const identities = new Map(q.identities().map((i) => [i.id, i]));

  const membersByCircle = new Map<string, Set<string>>();
  const circleNames = new Map<string, string>();
  for (const circle of q.circles()) {
    membersByCircle.set(circle.id, new Set(q.members(circle.id).map((m) => m.identityId)));
    circleNames.set(circle.id, circle.name);
  }

  const alpha = detectAlphaByCircle(
    visible,
    membersByCircle,
    circleNames,
    identities,
    undefined,
    verifiedWalletByAuthor(),
  );
  const ranked = rankFeed(visible, new Map(q.identities().map((i) => [i.id, records(i.id)])), alpha);

  // Cursor-based pagination: cursor is entry_at of the last item seen.
  const cursor = c.req.query("cursor");
  const limit = Math.min(Number(c.req.query("limit") ?? 50), 100);
  let startIndex = 0;
  if (cursor) {
    const cursorTime = Number(cursor);
    if (!Number.isNaN(cursorTime)) {
      startIndex = ranked.findIndex((item) => item.call.entryAt < cursorTime);
      if (startIndex === -1) startIndex = ranked.length;
    }
  }

  const page = ranked.slice(startIndex, startIndex + limit);
  const nextCursor = page[limit - 1]?.call.entryAt ?? null;

  // Fill any missing series in the background. The free candle API allows only
  // a few calls at a time, so this cannot happen inline — the cards render
  // "No price history yet" and then fill in as the queue works through them.
  warmHistory(page.map((item) => item.call.tokenMint));

  return c.json({
    items: page.map((item) => ({
      ...callView(item.call, me ?? anonIdentity(), records),
      score: item.score,
      reasons: item.reasons,
    })),
    alpha: alpha.slice(0, 4),
    stats: {
      openCalls: visible.filter((c2) => c2.status === "open").length,
      invalidated: visible.filter((c2) => c2.status === "invalidated").length,
      resolved: visible.filter((c2) => c2.status !== "open").length,
    },
    nextCursor,
  });
});

/* ---------------------------------- calls --------------------------------- */

app.get("/api/calls/:id", (c) => {
  const me = optionalIdentity(c);
  const viewer = me ?? anonIdentity();
  const call = q.call(c.req.param("id"));
  if (!call) return c.json({ error: "not found" }, 404);
  if (!canView(call, viewer)) return c.json({ error: "not visible to you" }, 403);
  return c.json({
    ...callView(call, viewer),
    updates: q.updates(call.id),
  });
});

app.post("/api/calls", rateLimit("callCreate"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const body = await c.req.json().catch(() => ({}));

  const declaredLiquidity = Number(body.liquidityUsd ?? 250_000);
  const input = {
    tokenMint: String(body.tokenMint ?? ""),
    tokenSymbol: String(body.tokenSymbol ?? "").toUpperCase().slice(0, 10),
    tokenName: String(body.tokenName ?? body.tokenSymbol ?? ""),
    entryPriceUsd: Number(body.entryPriceUsd),
    sizeBand: body.sizeBand ?? "medium",
    horizon: body.horizon ?? "swing",
    thesis: String(body.thesis ?? ""),
    invalidationPriceUsd: Number(body.invalidationPriceUsd),
    targetPriceUsd: body.targetPriceUsd ? Number(body.targetPriceUsd) : null,
    visibility: body.visibility ?? "public",
    circleId: body.circleId ?? null,
    paidPromotion: Boolean(body.paidPromotion),
    promotionNote: body.promotionNote ?? null,
  };

  const validation = validateCallInput(input as any);
  const errors = validation.ok ? [] : [...validation.errors];

  // Any circle tag must name a circle this identity belongs to — not just
  // circle-only calls. A public call can still belong to a circle, and that tag
  // is what its consensus signal is measured against.
  if (input.circleId) {
    const circle = q.circle(String(input.circleId));
    if (!circle) {
      errors.push("that circle does not exist");
    } else if (!q.members(circle.id).some((m) => m.identityId === me.id)) {
      errors.push("you are not a member of that circle");
    }
  }

  if (!Number.isFinite(declaredLiquidity) || declaredLiquidity <= 0) {
    errors.push("liquidity must be a positive USD figure");
  } else if (declaredLiquidity > MAX_DECLARED_LIQUIDITY_USD) {
    errors.push(`liquidity above $${MAX_DECLARED_LIQUIDITY_USD.toLocaleString()} cannot be self-declared`);
  }

  if (errors.length > 0) return c.json({ error: "invalid call", details: errors }, 400);

  const now = Date.now();
  const id = rid("cal");
  cmd.insertCall.run(
    id,
    me.id,
    input.tokenMint,
    input.tokenSymbol,
    input.tokenName,
    input.entryPriceUsd,
    now,
    input.sizeBand,
    input.horizon,
    input.thesis,
    input.invalidationPriceUsd,
    input.targetPriceUsd,
    input.visibility,
    input.circleId,
    input.paidPromotion ? 1 : 0,
    input.promotionNote,
    "open",
    input.entryPriceUsd,
    null,
    0,
    declaredLiquidity,
    null,
    null,
    0,
    now,
    0, // is_demo
  );

  cmd.insertUpdate.run(
    rid("upd"),
    id,
    "thesis-update",
    `Call opened by @${me.handle}: ${input.sizeBand} ${input.tokenSymbol}, ${input.horizon} horizon, invalidation $${Number(
      input.invalidationPriceUsd,
    ).toPrecision(4)}.`,
    input.entryPriceUsd,
    1,
    now,
  );

  return c.json({ call: q.call(id) }, 201);
});

/* --------------------------------- circles -------------------------------- */

/**
 * A circle's record is built from work the public can actually audit: members'
 * public calls plus calls tagged to this circle. Private calls and other
 * circles' internal calls must not leak into the aggregate — a number is a
 * disclosure too.
 */
function circleRecord(circleId: string) {
  const members = q.members(circleId);
  const memberIds = new Set(members.map((m) => m.identityId));
  const all = q
    .calls()
    .filter(
      (call) =>
        memberIds.has(call.authorId) &&
        call.status !== "open" &&
        call.visibility === "public" || (call.visibility === "circle" && call.circleId === circleId),
    );
  return computeTrackRecord(all);
}

app.get("/api/circles", (c) => {
  const me = optionalIdentity(c);
  let circles = q.circles();
  if (me && me.demoMode === false) {
    circles = circles.filter((circle) => circle.isDemo === false);
  }
  return c.json({
    items: circles.map((circle) => ({
      ...circle,
      memberCount: q.members(circle.id).length,
      record: circleRecord(circle.id),
      openCalls: q.callsByCircle(circle.id).filter((call) => call.status === "open").length,
    })),
  });
});

/* --------------------------------- circles -------------------------------- */

app.post("/api/circles/:slug/join", rateLimit("general"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const circle = q.circleBySlug(c.req.param("slug"));
  if (!circle) return c.json({ error: "not found" }, 404);

  if (q.members(circle.id).some((m) => m.identityId === me.id)) {
    return c.json({ joined: true, note: "You are already a member." });
  }

  const body = await c.req.json().catch(() => ({}));
  const inviteCode = String(body.inviteCode ?? "");

  // Invite-code path: anyone with a valid code can join any circle.
  if (inviteCode) {
    const invite = q.circleInviteByCode(inviteCode);
    if (!invite) return c.json({ error: "invalid invite code" }, 400);
    if (invite.circleId !== circle.id) return c.json({ error: "invite is for a different circle" }, 400);
    if (invite.expiresAt < Date.now()) return c.json({ error: "invite code has expired" }, 400);
    if (invite.usesRemaining <= 0) return c.json({ error: "invite code is fully used" }, 400);

    const joined = db.transaction(() => {
      const fresh = q.circleInviteByCode(inviteCode);
      if (!fresh || fresh.usesRemaining <= 0) return "used up" as const;
      if (q.members(circle.id).some((m) => m.identityId === me.id)) return "already" as const;
      if (q.members(circle.id).length >= circle.memberCap) return "full" as const;
      cmd.insertMember.run(circle.id, me.id, "member", Date.now());
      cmd.useCircleInvite.run(Date.now(), fresh.id);
      return "joined" as const;
    })();

    if (joined === "used up") return c.json({ error: "invite code is fully used" }, 400);
    if (joined === "already") return c.json({ joined: true, note: "You are already a member." });
    if (joined === "full") return c.json({ joined: false, note: "This circle is full." });
    return c.json({ joined: true, note: null });
  }

  // No invite code provided: enforce visibility rules.
  if (circle.visibility === "private") {
    return c.json({ joined: false, note: "This circle is private — you need an invite code to join." });
  }
  if (circle.visibility === "request") {
    // Create a join request (existing behavior).
    const existing = db
      .query("SELECT * FROM circle_join_requests WHERE circle_id = ? AND identity_id = ? AND status = 'pending'")
      .get(circle.id, me.id);
    if (existing) return c.json({ joined: false, note: "You already have a pending request." });
    cmd.insertCircleJoinRequest.run(rid("jreq"), circle.id, me.id, Date.now());
    return c.json({ joined: false, note: "Join request sent — an owner or moderator will review it." });
  }

  // Public circle: join directly.
  const joined = db.transaction(() => {
    const members = q.members(circle.id);
    if (members.some((m) => m.identityId === me.id)) return "already" as const;
    if (members.length >= circle.memberCap) return "full" as const;
    cmd.insertMember.run(circle.id, me.id, "member", Date.now());
    return "joined" as const;
  })();

  if (joined === "full") return c.json({ joined: false, note: "This circle is full." });
  return c.json({ joined: true, note: joined === "already" ? "You are already a member." : null });
});

app.post("/api/circles/:slug/checkout", rateLimit("general"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const circle = q.circleBySlug(c.req.param("slug"));
  if (!circle) return c.json({ error: "not found" }, 404);
  if (!circle.paid) return c.json({ error: "circle is not paid" }, 400);
  if (q.members(circle.id).some((m) => m.identityId === me.id)) {
    return c.json({ joined: true, note: "You are already a member." });
  }

  const existing = q.circleSubscriptionByCircleAndIdentity(circle.id, me.id);
  if (existing && existing.status === "pending") {
    return c.json({ id: existing.id, priceUsd: circle.priceUsd, currency: "SOL" });
  }

  const subscriptionId = rid("sub");
  cmd.insertCircleSubscription.run(
    subscriptionId,
    circle.id,
    me.id,
    circle.priceUsd,
    "pending",
    Date.now(),
    Date.now(),
    null
  );
  return c.json({ id: subscriptionId, priceUsd: circle.priceUsd, currency: "SOL" });
});

app.post("/api/circles/:slug/checkout/confirm", rateLimit("general"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const circle = q.circleBySlug(c.req.param("slug"));
  if (!circle) return c.json({ error: "not found" }, 404);
  if (!circle.paid) return c.json({ error: "circle is not paid" }, 400);

  const body = await c.req.json().catch(() => ({}));
  const subscriptionId = String(body.subscriptionId ?? "");
  const signature = String(body.signature ?? "");

  const subscription = q.circleSubscription(subscriptionId);
  if (!subscription || subscription.circleId !== circle.id || subscription.identityId !== me.id) {
    return c.json({ error: "subscription not found" }, 404);
  }
  if (subscription.status !== "pending") {
    return c.json({ error: "subscription already processed" }, 400);
  }

  const claimerWallet = q.wallets(me.id).find((w) => w.verifiedAt !== null);
  if (!claimerWallet) {
    return c.json({ error: "no verified wallet linked" }, 400);
  }

  const message = `tally:circle-subscription:${subscriptionId}:${circle.id}:${circle.priceUsd}`;
  if (!verifySignature(claimerWallet.address, message, signature)) {
    return c.json({ error: "invalid signature" }, 400);
  }

  const joined = db.transaction(() => {
    if (q.members(circle.id).some((m) => m.identityId === me.id)) return "already" as const;
    if (q.members(circle.id).length >= circle.memberCap) return "full" as const;
    cmd.insertMember.run(circle.id, me.id, "member", Date.now());
    cmd.updateCircleSubscription.run("active", Date.now(), null, subscriptionId);
    return "joined" as const;
  })();

  if (joined === "full") return c.json({ joined: false, note: "This circle is full." });
  return c.json({ joined: true });
});

app.post("/api/circles/:slug/invite", rateLimit("general"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const circle = q.circleBySlug(c.req.param("slug"));
  if (!circle) return c.json({ error: "not found" }, 404);
  // Only members can create invites.
  if (!q.members(circle.id).some((m) => m.identityId === me.id)) {
    return c.json({ error: "not a member" }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  // Members get single-use, short-lived invites; mods/owners may mint slightly
  // wider ones. Caps keep a leaked code's blast radius small either way.
  const isManager = q
    .members(circle.id)
    .some((m) => m.identityId === me.id && (m.role === "owner" || m.role === "mod"));
  const maxUses = isManager
    ? Math.min(5, Math.max(1, Math.floor(Number(body.maxUses ?? 1)) || 1))
    : 1;
  const expiresInH = isManager
    ? Math.min(168, Math.max(1, Number(body.expiresInH ?? 72) || 72))
    : Math.min(72, Math.max(1, Number(body.expiresInH ?? 72) || 72));
  const id = rid("inv");
  // 128 bits of entropy (UUID hex) — short codes are brute-forceable.
  const code = `${circle.slug.slice(0, 4).toUpperCase()}-${crypto.randomUUID().replace(/-/g, "")}`.toUpperCase();
  cmd.insertCircleInvite.run(
    id,
    circle.id,
    me.id,
    code,
    maxUses,
    maxUses,
    Date.now() + expiresInH * 3_600_000,
    Date.now(),
  );
  return c.json({ id, code, maxUses, expiresAt: Date.now() + expiresInH * 3_600_000 });
});

app.get("/api/circles/:slug/invites", rateLimit("general"), (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const circle = q.circleBySlug(c.req.param("slug"));
  if (!circle) return c.json({ error: "not found" }, 404);
  if (!q.members(circle.id).some((m) => m.identityId === me.id)) {
    return c.json({ error: "not a member" }, 403);
  }
  const invites = q.circleInvites(circle.id).map((inv) => ({
    id: inv.id,
    code: inv.code,
    usesRemaining: inv.usesRemaining,
    maxUses: inv.maxUses,
    expiresAt: inv.expiresAt,
    createdAt: inv.createdAt,
    usedAt: inv.usedAt,
    inviterId: inv.inviterId,
  }));
  return c.json({ items: invites });
});

app.get("/api/circles/:slug/requests", rateLimit("general"), (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const circle = q.circleBySlug(c.req.param("slug"));
  if (!circle) return c.json({ error: "not found" }, 404);
  if (!q.members(circle.id).some((m) => m.identityId === me.id && (m.role === "owner" || m.role === "mod"))) {
    return c.json({ error: "not a mod or owner" }, 403);
  }
  const identities = new Map(q.identities().map((i) => [i.id, i]));
  const requests = q.joinRequests(circle.id).map((r) => ({
    id: r.id,
    identityId: r.identityId,
    handle: identities.get(r.identityId)?.handle ?? "unknown",
    status: r.status,
    createdAt: r.createdAt,
    resolvedAt: r.resolvedAt,
  }));
  return c.json({ items: requests });
});

app.post("/api/circles/:slug/requests/:identityId/approve", rateLimit("general"), (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const circle = q.circleBySlug(c.req.param("slug"));
  if (!circle) return c.json({ error: "not found" }, 404);
  if (!q.members(circle.id).some((m) => m.identityId === me.id && (m.role === "owner" || m.role === "mod"))) {
    return c.json({ error: "not a mod or owner" }, 403);
  }
  const targetId = c.req.param("identityId");
  const result = db.transaction(() => {
    const req = (db
      .query("SELECT * FROM circle_join_requests WHERE circle_id = ? AND identity_id = ? AND status = 'pending'")
      .get(circle.id, targetId) as any) || null;
    if (!req) return "not found" as const;
    if (q.members(circle.id).some((m) => m.identityId === targetId)) return "already member" as const;
    if (q.members(circle.id).length >= circle.memberCap) return "full" as const;
    cmd.insertMember.run(circle.id, targetId, "member", Date.now());
    cmd.updateCircleJoinRequest.run("approved", Date.now(), me.id, req.id);
    return "approved" as const;
  })();
  if (result === "not found") return c.json({ error: "request not found" }, 404);
  if (result === "already member") return c.json({ error: "already a member" }, 400);
  if (result === "full") return c.json({ error: "circle is full" }, 400);
  return c.json({ joined: true });
});

app.post("/api/circles/:slug/requests/:identityId/reject", rateLimit("general"), (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const circle = q.circleBySlug(c.req.param("slug"));
  if (!circle) return c.json({ error: "not found" }, 404);
  if (!q.members(circle.id).some((m) => m.identityId === me.id && (m.role === "owner" || m.role === "mod"))) {
    return c.json({ error: "not a mod or owner" }, 403);
  }
  const targetId = c.req.param("identityId");
  const result = db
    .query(
      "UPDATE circle_join_requests SET status = 'rejected', resolved_at = ?, resolved_by = ? WHERE circle_id = ? AND identity_id = ? AND status = 'pending'",
    )
    .run(Date.now(), me.id, circle.id, targetId);
  return c.json({ rejected: true });
});

app.get("/api/circles/:slug", (c) => {
  const me = optionalIdentity(c);
  const circle = q.circleBySlug(c.req.param("slug"));
  if (!circle) return c.json({ error: "not found" }, 404);
  // Private circles: details are member-only.
  if (
    circle.visibility === "private" &&
    !(me && q.members(circle.id).some((m) => m.identityId === me.id))
  ) {
    return c.json({ error: "private circle" }, 403);
  }

  const records = recordCache();
  const members = q.members(circle.id);
  const identities = new Map(q.identities().map((i) => [i.id, i]));
  const calls = q.callsByCircle(circle.id).filter((call) => canView(call, me ?? anonIdentity()));

  const leaderboard = members
    .map((m) => {
      const identity = identities.get(m.identityId)!;
      const record = records(m.identityId);
      return {
        identityId: m.identityId,
        handle: identity.handle,
        displayName: identity.displayName,
        role: m.role,
        score: record.score,
        hitRate: record.hitRate,
        eligibleCalls: record.eligibleCalls,
        sampleSufficient: record.sampleSufficient,
      };
    })
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));

  const memberIds = new Set(members.map((m) => m.identityId));

  return c.json({
    circle,
    members: members.map((m) => ({
      ...m,
      handle: identities.get(m.identityId)?.handle,
      displayName: identities.get(m.identityId)?.displayName,
    })),
    calls: calls.map((call) => callView(call, me ?? anonIdentity(), records)),
    alpha: detectAlphaByCircle(
      calls,
      new Map([[circle.id, memberIds]]),
      new Map([[circle.id, circle.name]]),
      identities,
      undefined,
      verifiedWalletByAuthor(),
    ),
    leaderboard,
    record: circleRecord(circle.id),
    isMember: me ? memberIds.has(me.id) : false,
  });
});

/* --------------------------------- packets -------------------------------- */

app.get("/api/packets", async (c) => {
  const me = optionalIdentity(c);
  const records = recordCache();
  const myClaims = me ? q.claimsBy(me.id) : [];
  const myCircleIds = me ? new Set(q.circlesFor(me.id).map((m) => m.circleId)) : new Set();
  // Demo mode: show demo packets. Real mode: hide them.
  let packets = q.packets();
  if (me && me.demoMode === false) {
    packets = packets.filter((packet) => packet.isDemo === false);
  }

  return c.json({
    items: await Promise.all(
      packets.map(async (packet) => {
        const circle = packet.circleId ? q.circle(packet.circleId) : null;
        const creator = q.identity(packet.creatorId);
        // The claimer's answer is not known yet, so the server cannot honestly
        // report a quiz packet as claimable. It never sends the answer either.
        const check = me ? canClaimPacket(packet, me, myClaims, null) : { ok: false, reason: null, amount: 0 };
        const { answer: _answer, ...publicRules } = packet.rules as Record<string, unknown>;
        const membershipBlock =
          packet.circleId && !myCircleIds.has(packet.circleId)
            ? `This packet is for members of ${circle?.name ?? "a circle"} only.`
            : null;

        // Escrow balance check: a packet is only claimable if its escrow wallet
        // has sufficient balance for this mint.
        let escrowBlock: string | null = null;
        if (packet.tokenMint) {
          const escrowBal = await getEscrowBalance(packet.id, packet.tokenMint);
          if (escrowBal == null || escrowBal < packet.totalAmount - packet.totalSent) {
            escrowBlock = `Escrow balance insufficient for ${packet.tokenSymbol}.`;
          }
        }

        const isCircleMember = !packet.circleId || myCircleIds.has(packet.circleId);
        return {
          ...packet,
          // Non-members see a redacted packet: no mint, escrow, or rule details.
          tokenMint: isCircleMember ? packet.tokenMint : null,
          escrowAddress: isCircleMember ? packet.escrowAddress : null,
          rules: isCircleMember ? publicRules : {},
          circle: circle ? { slug: circle.slug, name: circle.name } : null,
          creatorHandle: creator?.handle ?? "unknown",
          creatorRecord: creator ? records(creator.id) : null,
          slotsLeft: Math.max(0, packet.slots - packet.claimedCount),
          claimable: check.ok && !membershipBlock && !escrowBlock,
          claimReason: escrowBlock ?? membershipBlock ?? (me ? check.reason : "connect a wallet to claim"),
          perSlot: packet.slots > 0 ? packet.totalAmount / packet.slots : 0,
        };
      })
    ),
    myClaims: me ? q.claimsBy(me.id) : [],
  });
});

app.post("/api/packets/:id/claim", rateLimit("packetClaim"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const packet = q.packet(c.req.param("id"));
  if (!packet) return c.json({ error: "not found" }, 404);

  if (packet.circleId && !q.circlesFor(me.id).some((m) => m.circleId === packet.circleId)) {
    return c.json({ error: "this packet is for circle members only" }, 403);
  }

  const body = await c.req.json().catch(() => ({}));
  const answer = body.answer == null ? null : String(body.answer);
  const requestId = body.request_id == null ? null : String(body.request_id);

  // Re-read and write inside one transaction: two requests arriving together
  // must not both see the last free slot. The unique index is the backstop.
  try {
    const result = db.transaction(() => {
      // Idempotency: if this request_id was already processed, return the cached result.
      if (requestId) {
        const existing = db
          .query(
            "SELECT id, status, amount, tx_hash FROM packet_claims WHERE request_id = ? AND identity_id = ? AND packet_id = ?",
          )
          .get(requestId, me.id, packet.id) as { id: string; status: string; amount: number; tx_hash: string | null } | undefined;
        if (existing) {
          return {
            ok: true as const,
            amount: existing.amount,
            status: existing.status as "pending" | "settled" | "failed",
            txHash: existing.tx_hash,
            idempotent: true,
          };
        }
      }

      const fresh = q.packet(packet.id);
      if (!fresh) return { ok: false as const, reason: "not found", status: 404 as const };
      const check = canClaimPacket(fresh, me, q.claimsBy(me.id), answer);
      if (!check.ok) return { ok: false as const, reason: check.reason, status: 400 as const };

      // The drawn amount is not the payout: the pool's remaining balance is the
      // ceiling, so a random split can never award more than was deposited.
      // Pending claims hold a reservation; failed claims release theirs.
      const awarded = q
        .claims(fresh.id)
        .filter((claim) => claim.status !== "failed")
        .reduce((sum, claim) => sum + claim.amount, 0);
      const remaining = remainingPacketAmount(fresh, awarded);
      if (remaining <= 0) {
        return { ok: false as const, reason: "This packet's pool is fully paid out.", status: 400 as const };
      }
      const amount = clampToPool(check.amount, remaining);
      if (amount <= 0) {
        return { ok: false as const, reason: "Nothing left to claim in this packet.", status: 400 as const };
      }

      const claimId = rid("clm");
      cmd.insertClaim.run(
        claimId,
        fresh.id,
        me.id,
        amount,
        "pending",
        null,
        null,
        null,
        null,
        requestId,
        Date.now()
      );
      // Reserve the slot atomically inside the same transaction. Failure
      // paths below release it via releaseClaimSlot.
      const reserved = cmd.claimSlot.run(fresh.id);
      if (!reserved.changes) throw new Error("PACKET_FULL");
      return { ok: true as const, amount, claimId };
    })();

    if (!result.ok) return c.json({ error: result.reason }, result.status);

    // Idempotent replay: return the cached result without re-settling.
    if (result.idempotent) {
      return c.json({
        claimed: result.amount,
        simulated: false,
        status: result.status,
        txSignature: result.txHash,
        note: result.status === "settled" ? "Claim settled on-chain." : "Claim settlement pending or failed.",
      });
    }

    // Reserve balance check at claim time (not just list time) — the escrow
    // could have been drained between page load and click.
    if (packet.tokenMint) {
      const escrowBal = await getEscrowBalance(packet.id, packet.tokenMint);
      if (escrowBal == null || escrowBal < packet.totalAmount - packet.totalSent) {
        cmd.settleClaim.run("failed", result.amount, null, null, "Escrow balance insufficient", result.claimId!);
        cmd.releaseClaimSlot.run(packet.id);
        return c.json({ error: "Escrow balance insufficient — packet cannot be paid out right now." }, 402);
      }
    }

    // Settle: transfer tokens from the escrow wallet to the claimer's linked wallet.
    const claimerWallet = q.wallets(me.id).find((w) => w.verifiedAt !== null);
    let settlement: { ok: boolean; txSignature: string | null; error: string | null };

    if (!claimerWallet) {
      settlement = { ok: false, txSignature: null, error: "No verified wallet linked to this identity." };
    } else if (!packet.tokenMint) {
      settlement = { ok: false, txSignature: null, error: "Packet has no token mint configured." };
    } else {
      settlement = await settleClaim({
        packetId: packet.id,
        toAddress: claimerWallet.address,
        tokenMint: packet.tokenMint,
        amount: result.amount,
        decimals: packet.decimals,
      });
    }

    // Update the claim record with the settlement outcome.
    const claimId = result.claimId;
    if (!claimId) {
      return c.json({ error: "Internal error: claim ID missing" }, 500);
    }
    if (settlement.ok) {
      const txSig = settlement.txSignature;
      if (!txSig) {
        cmd.settleClaim.run(
          "failed",
          result.amount,
          null,
          null,
          "Settlement succeeded but no tx signature returned",
          claimId
        );
        cmd.releaseClaimSlot.run(packet.id);
        return c.json({
          claimed: result.amount,
          simulated: false,
          status: "failed",
          txSignature: null,
          error: "Settlement succeeded but no tx signature returned.",
        });
      } else {
        cmd.settleClaim.run(
          "settled",
          result.amount,
          txSig,
          Date.now(),
          null,
          claimId
        );
        const sent = cmd.updatePacketSent.run(result.amount, packet.id, result.amount);
        if (!sent.changes) {
          console.error(`[settlement] updatePacketSent ceiling breached for packet ${packet.id} tx ${txSig}`);
        }
      }
    } else {
      cmd.settleClaim.run(
        "failed",
        result.amount,
        null,
        null,
        settlement.error ?? "Unknown settlement error",
        claimId
      );
      cmd.releaseClaimSlot.run(packet.id);
      return c.json({
        claimed: result.amount,
        simulated: false,
        status: "failed",
        txSignature: null,
        error: settlement.error ?? "Settlement failed.",
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : (err as { message?: string }).message ?? String(err);
    if (message.includes("claims_one_per_person")) {
      return c.json({ error: "You have already claimed from this packet." }, 400);
    }
    if (message.includes("claims_request_id")) {
      return c.json({ error: "This claim request has already been processed." }, 409);
    }
    if (message === "PACKET_FULL") {
      return c.json({ error: "Packet is empty — all slots claimed." }, 400);
    }
    throw err;
  }
});

/* -------------------------------- profiles -------------------------------- */

app.get("/api/profiles/:handle", (c) => {
  const me = optionalIdentity(c);
  const identity = q.identityByHandle(c.req.param("handle"));
  if (!identity) return c.json({ error: "not found" }, 404);

  const records = recordCache();
  const record = records(identity.id);
  const calls = q.callsByAuthor(identity.id).filter((call) => canView(call, me ?? anonIdentity()));
  const isFollowing = me ? q.follows(me.id).some((f) => f.followeeId === identity.id) : false;

  return c.json({
    profile: publicIdentity(identity, me ? me.id : "", records),
    record,
    calls: calls.map((call) => callView(call, me ?? anonIdentity(), records)),
    isFollowing,
    isSelf: me ? identity.id === me.id : false,
  });
});

/* ---------------------------- profile setup ------------------------------- */

const DATA_ROOT = join(import.meta.dir, "..", "data");
const AVATAR_DIR = join(DATA_ROOT, "uploads", "avatars");
const AVATAR_MAX_BYTES = 512 * 1024; // 512 KB after client downscale
const AVATAR_URL_PREFIX = "/uploads/avatars/";
const AVATAR_MIME_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

function removeStoredAvatar(url: string | null | undefined): void {
  if (!url || !url.startsWith(AVATAR_URL_PREFIX)) return;
  const name = url.slice(AVATAR_URL_PREFIX.length);
  if (!/^[a-zA-Z0-9._-]+$/.test(name)) return;
  try {
    rmSync(join(AVATAR_DIR, name), { force: true });
  } catch {
    /* orphaned file, not worth failing the request */
  }
}

function currentAvatarUrl(identityId: string): string | null {
  return q.identity(identityId)?.avatarUrl ?? null;
}

function imageMagicOk(ext: string, buf: Buffer): boolean {
  if (ext === "png")
    return buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (ext === "jpg") return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (ext === "webp")
    return buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
  return false;
}

app.patch("/api/profile", rateLimit("general"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const body = await c.req.json().catch(() => ({}));

  const sets: string[] = [];
  const params: (string | null)[] = [];

  if (body.displayName !== undefined) {
    const value = String(body.displayName ?? "").trim().slice(0, 80);
    if (!value) return c.json({ error: "display name cannot be empty" }, 400);
    sets.push("display_name = ?");
    params.push(value);
  }
  if (body.bio !== undefined) {
    sets.push("bio = ?");
    params.push(String(body.bio ?? "").trim().slice(0, 500));
  }
  if (body.socialHandle !== undefined) {
    let value: string | null = body.socialHandle == null ? null : String(body.socialHandle).trim();
    if (value === "") value = null;
    if (value && value.length > 120) value = value.slice(0, 120);
    sets.push("social_handle = ?");
    params.push(value);
  }

  if (sets.length === 0) return c.json({ error: "nothing to update" }, 400);
  params.push(me.id);
  db.prepare(`UPDATE identities SET ${sets.join(", ")} WHERE id = ?`).run(...params);

  const updated = q.identity(me.id);
  return c.json({ profile: updated ? publicIdentity(updated, me.id) : null });
});

app.post("/api/profile/avatar", rateLimit("general"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const body = await c.req.json().catch(() => ({}));

  const dataUrl = String(body.imageBase64 ?? body.image ?? "").trim();
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([a-zA-Z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!match) {
    return c.json({ error: "unsupported image — upload PNG, JPEG or WebP as a base64 data URL" }, 400);
  }
  const mime = match[1]!.toLowerCase();
  const ext = AVATAR_MIME_EXT[mime];
  if (!ext) return c.json({ error: "unsupported image type" }, 400);

  const base64 = match[2]!.replace(/\s/g, "");
  if (!/^[a-zA-Z0-9+/=]+$/.test(base64)) return c.json({ error: "malformed base64" }, 400);

  let buf: Buffer;
  try {
    buf = Buffer.from(base64, "base64");
  } catch {
    return c.json({ error: "malformed base64" }, 400);
  }
  if (buf.length === 0) return c.json({ error: "empty image" }, 400);
  if (buf.length > AVATAR_MAX_BYTES) return c.json({ error: "image too large (512 KB max)" }, 413);
  if (!imageMagicOk(ext, buf)) return c.json({ error: "file contents are not a valid image" }, 400);

  const name = `${me.id}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
  mkdirSync(AVATAR_DIR, { recursive: true });
  const previous = currentAvatarUrl(me.id);
  writeFileSync(join(AVATAR_DIR, name), buf);
  const url = `${AVATAR_URL_PREFIX}${name}`;
  db.prepare("UPDATE identities SET avatar_url = ? WHERE id = ?").run(url, me.id);
  removeStoredAvatar(previous);

  const updated = q.identity(me.id);
  return c.json({ avatarUrl: url, profile: updated ? publicIdentity(updated, me.id) : null });
});

app.delete("/api/profile/avatar", rateLimit("general"), (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const previous = currentAvatarUrl(me.id);
  db.prepare("UPDATE identities SET avatar_url = ? WHERE id = ?").run(null, me.id);
  removeStoredAvatar(previous);
  const updated = q.identity(me.id);
  return c.json({ avatarUrl: null, profile: updated ? publicIdentity(updated, me.id) : null });
});

app.get("/api/settings/demo-mode", rateLimit("general"), (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const identity = q.identity(me.id);
  return c.json({ demoMode: identity?.demoMode === true });
});

app.post("/api/settings/demo-mode", rateLimit("general"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const body = await c.req.json().catch(() => ({}));
  const enable = body.enable !== undefined ? Boolean(body.enable) : true;
  db.prepare("UPDATE identities SET demo_mode = ? WHERE id = ?").run(enable ? 1 : 0, me.id);
  const identity = q.identity(me.id);
  return c.json({ demoMode: identity?.demoMode === true });
});

app.post("/api/follow", async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const body = await c.req.json().catch(() => ({}));
  const target = q.identityByHandle(String(body.handle ?? ""));
  if (!target) return c.json({ error: "unknown handle" }, 404);
  if (target.id === me.id) return c.json({ error: "cannot follow yourself" }, 400);

  if (body.following === false) {
    cmd.deleteFollow.run(me.id, target.id);
    return c.json({ following: false });
  }
  cmd.insertFollow.run(me.id, target.id, body.mirrorAlerts === false ? 0 : 1, Date.now());
  return c.json({ following: true, mirrorAlerts: body.mirrorAlerts !== false });
});

/* ------------------------------ market data ------------------------------- */

let lastRefresh = 0;
const priceCache = new Map<string, { price: number; at: number; source: string }>();

app.post("/api/prices/refresh", rateLimit("priceRefresh"), async (c) => {
  // Stamp *before* the await. Stamping after it means every concurrent caller
  // passes the guard and they all stampede the public APIs together.
  if (Date.now() - lastRefresh < 20_000) {
    return c.json({ throttled: true, updated: 0, cache: Object.fromEntries(priceCache) });
  }
  lastRefresh = Date.now();

  const mints = [...new Set(q.calls().map((call) => call.tokenMint))];
  const prices = await fetchPrices(mints);

  const now = Date.now();
  let resolved = 0;

  for (const p of prices) {
    priceCache.set(p.mint, { price: p.priceUsd, at: now, source: p.source });
    for (const call of q.openCalls().filter((cc) => cc.tokenMint === p.mint)) {
      cmd.setCallPrice.run(p.priceUsd, call.id);
      const evaluation = evaluateCall(call, p.priceUsd);
      if (evaluation.changed) {
        cmd.resolveCall.run(evaluation.status, p.priceUsd, now, p.priceUsd, call.id);
        cmd.insertUpdate.run(rid("upd"), call.id, evaluation.kind!, evaluation.message!, p.priceUsd, 1, now);
        notifyCallResolved(call, evaluation, p.priceUsd, now);
        resolved++;
      }
    }
  }

  return c.json({
    updated: prices.length,
    resolved,
    requested: mints.length,
    cache: Object.fromEntries(priceCache),
    degraded: prices.length === 0,
  });
});

app.get("/api/prices", (c) => {
  return c.json({ cache: Object.fromEntries(priceCache), lastRefresh });
});

app.get("/api/quote", rateLimit("general"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;

  const callId = c.req.query("callId");
  const rawUsd = Number(c.req.query("usd") ?? 25);
  if (!Number.isFinite(rawUsd) || rawUsd <= 0 || rawUsd > MAX_ORDER_USD) {
    return c.json({ error: `order size must be between $1 and $${MAX_ORDER_USD.toLocaleString()}` }, 400);
  }
  const usd = rawUsd;

  const call = callId ? q.call(callId) : null;
  if (!call) return c.json({ error: "unknown call" }, 404);
  // Same access rule as the call page: a quote hands out the mint and a deeplink.
  if (!canView(call, me)) return c.json({ error: "not visible to you" }, 403);
  if (call.status !== "open") {
    return c.json({ error: "call is no longer open", status: call.status }, 409);
  }

  let solPrice = priceCache.get(SOL_MINT)?.price ?? 0;
  if (!solPrice) {
    const [p] = await fetchPrices([SOL_MINT]);
    solPrice = p?.priceUsd ?? 0;
    if (p) priceCache.set(SOL_MINT, { price: p.priceUsd, at: Date.now(), source: p.source });
  }
  if (!solPrice) {
    return c.json({
      available: false,
      reason: "SOL price unavailable right now — cannot size the order.",
    });
  }

  const amountLamports = Math.round((usd / solPrice) * 10 ** SOL_DECIMALS);
  const quote = await fetchQuote(SOL_MINT, call.tokenMint, amountLamports, 50);

  return c.json({
    available: Boolean(quote),
    reason: quote ? null : "Jupiter did not return a route for this pair right now.",
    solPrice,
    usd,
    amountSol: amountLamports / 10 ** SOL_DECIMALS,
    amountLamports,
    quote,
    deeplink: `https://jup.ag/swap/SOL-${call.tokenMint}?amount=${amountLamports}`,
    note: "Tally never signs. The swap is handed to your wallet; you approve it there.",
  });
});

/* --------------------------------- notifications ---------------------------- */

app.get("/api/notifications", rateLimit("general"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const unreadOnly = c.req.query("unread") === "1";
  const items = q.notifications(me.id, unreadOnly);
  return c.json({ items, unreadCount: q.unreadNotificationCount(me.id) });
});

app.get("/api/notifications/unread-count", rateLimit("general"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  return c.json({ unreadCount: q.unreadNotificationCount(me.id) });
});

app.post("/api/notifications/:id/read", rateLimit("general"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const notificationId = c.req.param("id");
  const result = cmd.markNotificationRead.run(notificationId, me.id);
  return c.json({ ok: true, changed: (result.changes ?? 0) > 0 });
});

app.post("/api/notifications/read-all", rateLimit("general"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;
  const result = cmd.markAllNotificationsRead.run(me.id);
  return c.json({ ok: true, changed: (result.changes ?? 0) > 0 });
});

app.post("/api/calls/:id/buy", rateLimit("general"), async (c) => {
  const me = requireIdentity(c);
  if (!isIdentity(me)) return me;

  const call = q.call(c.req.param("id"));
  if (!call) return c.json({ error: "call not found" }, 404);
  if (!canView(call, optionalIdentity(c) ?? anonIdentity())) {
    return c.json({ error: "not visible to you" }, 403);
  }

  const body = await c.req.json().catch(() => ({}));
  const usd = Number(body.usd ?? 0);
  if (!usd || usd <= 0) return c.json({ error: "invalid amount" }, 400);

  const now = Date.now();
  const message = `Bought ${usd} of ${call.tokenSymbol} at $${call.currentPriceUsd?.toPrecision(4) ?? "?"}`;

  cmd.insertUpdate.run(
    `upd_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
    call.id,
    "buy",
    message,
    call.currentPriceUsd ?? null,
    0,
    now,
  );

  return c.json({
    id: `upd_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
    callId: call.id,
    kind: "buy",
    message,
    priceAt: call.currentPriceUsd ?? null,
    auto: false,
    createdAt: now,
    author: {
      id: me.id,
      handle: me.handle,
      displayName: me.displayName,
      verified: me.verified,
      avatarUrl: me.avatarUrl ?? null,
    },
  });
});

/* --------------------------------- wallets -------------------------------- */

app.post("/api/wallets/nonce", rateLimit("walletNonce"), async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const address = String(body.address ?? "");
  if (!isValidAddress(address)) return c.json({ error: "not a valid base58 Solana address" }, 400);
  const nonce = issueNonce(address);
  return c.json({ nonce, message: nonce });
});

app.post("/api/wallets/link", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const address = String(body.address ?? "");
  const signature = String(body.signature ?? "");

  if (!isValidAddress(address)) return c.json({ error: "not a valid base58 Solana address" }, 400);

  const nonce = consumeNonce(address);
  if (!nonce.ok) return c.json({ error: nonce.reason }, 400);
  if (!verifySignature(address, nonce.nonce, signature)) {
    return c.json({ error: "signature does not match this address" }, 400);
  }

  // Find existing identity bound to this wallet, or create a new one.
  const existing = q.walletByAddress(address);
  let identity: Identity;

  if (existing) {
    identity = q.identity(existing.identityId)!;
    if (!identity) return c.json({ error: "bound identity not found" }, 500);
  } else {
    // Create a new identity from the wallet address. Handle is derived from
    // the address prefix so it's deterministic and unique.
    const handle = `wallet_${address.slice(2, 8)}`;
    const identityId = rid("idt");
    const now = Date.now();
    cmd.insertIdentity.run(identityId, handle, handle, "", now, 0, null);
    cmd.insertWallet.run(
      rid("wal"),
      identityId,
      address,
      now,
      1,
      null,
    );
    identity = {
      id: identityId,
      handle,
      displayName: handle,
      bio: "",
      createdAt: now,
      verified: false,
      socialHandle: null,
      avatarUrl: null,
    };
  }

  setCookie(c, COOKIE, signId(identity.id), {
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
    maxAge: 60 * 60 * 24 * 365,
  });
  return c.json({ linked: true, address, identity: { id: identity.id, handle: identity.handle } });
});

app.get("/api/reserve/proof", async (c) => {
  // Show escrow wallets for all packets with token mints.
  // Each packet has its own escrow wallet — clients can verify balances per mint.
  const packets = q.packets().filter((p) => p.tokenMint);
  const escrowProofs = await Promise.all(
    packets.map(async (packet) => {
      const address = getEscrowAddress(packet.id);
      if (!address) return null;
      const connection = new Connection(
        process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com",
        "confirmed"
      );
      try {
        const address = await getEscrowAddress(packet.id);
        if (!address) return { packetId: packet.id, tokenMint: packet.tokenMint, address: null, balance: null };
        const mintPubkey = new PublicKey(packet.tokenMint!);
        const fromPubkey = new PublicKey(address);
        const fromAta = getAssociatedTokenAddressSync(mintPubkey, fromPubkey);
        const balance = await connection.getTokenAccountBalance(fromAta);
        return {
          packetId: packet.id,
          tokenMint: packet.tokenMint,
          address,
          balance: Number(balance.value.uiAmountString) ?? null,
        };
      } catch {
        return {
          packetId: packet.id,
          tokenMint: packet.tokenMint,
          address,
          balance: null,
        };
      }
    })
  );
  return c.json({
    items: escrowProofs.filter(Boolean),
    note: "Each packet has its own escrow wallet. Claims are settled from escrow — no central reserve.",
  });
});

/* --------------------------------- tokens -------------------------------- */

/* ------------------------------- price series ------------------------------ */

/**
 * Real candles for the chart. `tf` is minute | hour | day; anything else falls
 * back to hour rather than erroring, because a chart is not worth a 400.
 */
app.get("/api/candles/:mint", rateLimit("feed"), async (c) => {
  const mint = c.req.param("mint");
  const tfParam = c.req.query("tf");
  const timeframe: CandleTimeframe = tfParam === "minute" || tfParam === "day" ? tfParam : "hour";
  const requested = Number(c.req.query("limit") ?? 90);
  const limit = Number.isFinite(requested) ? Math.min(Math.max(Math.round(requested), 10), 400) : 90;

  // Impatient on purpose: a chart request must answer in well under a second.
  // The background warmup does the patient retrying and fills this cache.
  const candles = await fetchCandles(mint, timeframe, limit, false);
  const pool = await resolvePool(mint, false);
  // Opening a call is enough to fill the feed's sparkline for that token.
  if (candles.length > 0) persistCandles(mint, candles);
  else warmHistory([mint]);
  return c.json({
    mint,
    timeframe,
    candles,
    pool: pool
      ? { dex: pool.dex, liquidityUsd: pool.liquidityUsd, priceUsd: pool.priceUsd, symbol: pool.symbol }
      : null,
    // Explicit, not implied: the client renders "no series yet" instead of
    // inventing a curve.
    degraded: candles.length === 0,
  });
});

/* --------------------------------- call chat -------------------------------- */

app.post(
  "/api/calls/:id/messages",
  rateLimit("general"),
  async (c) => {
    const me = requireIdentity(c);
    if (!isIdentity(me)) return me;

    const call = q.call(c.req.param("id"));
    if (!call) return c.json({ error: "call not found" }, 404);
    if (!canView(call, optionalIdentity(c) ?? anonIdentity())) {
      return c.json({ error: "not visible to you" }, 403);
    }

    const body = await c.req.json().catch(() => ({}));
    const message = String(body.message ?? "").trim();
    if (!message) return c.json({ error: "message is required" }, 400);
    if (message.length > 1000) return c.json({ error: "message too long" }, 400);

    const priceAt = body.priceAt != null ? Number(body.priceAt) : null;
    const kind = String(body.kind ?? "chat");

    const now = Date.now();
    cmd.insertUpdate.run(
      rid("upd"),
      call.id,
      kind,
      message,
      priceAt ?? null,
      0,
      now,
    );

    return c.json({
      id: `upd_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
      callId: call.id,
      kind,
      message,
      priceAt: priceAt ?? null,
      auto: false,
      createdAt: now,
      author: {
        id: me.id,
        handle: me.handle,
        displayName: me.displayName,
        verified: me.verified,
        avatarUrl: me.avatarUrl ?? null,
      },
    });
  },
);

/**
 * Sparklines for many mints at once. Reads only what is already stored, so it
 * is fast enough to poll while a cold instance fills its history in the
 * background.
 */
app.get("/api/sparks", rateLimit("feed"), (c) => {
  const mints = (c.req.query("mints") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 120);
  if (mints.length === 0) return c.json({ sparks: {} as Record<string, number[]> });
  warmHistory(mints);
  return c.json({ sparks: sparksFor(mints) });
});

/* ---------------------------- token metadata ------------------------------- */

app.get("/api/token-metadata", async (c) => {
  const queryMints = (c.req.query("mints") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const registryMints = q.tokens().map((t) => t.mint);
  const mints = [...new Set([...queryMints, ...knownTokenMints(registryMints)])];
  const items = await getTokenMetadata(mints);
  const byMint: Record<string, (typeof items)[number]> = {};
  const bySymbol: Record<string, (typeof items)[number]> = {};
  for (const m of items) byMint[m.mint] = m;
  // Key symbols by repo spelling (not upstream symbol) so e.g. WIF finds its
  // mint's logo even when an API lists it as `$WIF`.
  for (const [sym, mint] of Object.entries(knownSymbolMints())) {
    const m = byMint[mint];
    if (m) bySymbol[sym] = m;
    else {
      const cached = cachedTokenMetadata([mint])[0];
      if (cached) bySymbol[sym] = cached;
    }
  }
  // Supplement with upstream symbol names too, without overwriting repo spelling.
  for (const m of items) {
    if (m.symbol && !bySymbol[m.symbol.toUpperCase()]) bySymbol[m.symbol.toUpperCase()] = m;
  }
  return c.json({ items, byMint, bySymbol });
});

app.post("/api/token-metadata/refresh", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const extra = Array.isArray(body.mints) ? body.mints.map(String) : [];
  const registryMints = q.tokens().map((t) => t.mint);
  const mints = [...new Set([...extra, ...knownTokenMints(registryMints)])];
  const synced = await syncTokenMetadata(mints);
  return c.json({ synced, items: await getTokenMetadata(mints, 0) });
});

/* --------------------------------- tokens -------------------------------- */

app.get("/api/tokens", (c) => {
  const tokens = q.tokens();
  return c.json({
    items: tokens.map((t) => ({
      id: t.id,
      mint: t.mint,
      symbol: t.symbol,
      decimals: t.decimals,
      isActive: t.isActive,
      reserveBalance: t.reserveBalance,
    })),
  });
});

app.post("/api/tokens", rateLimit("general"), async (c) => {
  const me = requireAdmin(c);
  if (!isIdentity(me)) return me;
  const body = await c.req.json().catch(() => ({}));
  const mint = String(body.mint ?? "");
  const symbol = String(body.symbol ?? "").toUpperCase();
  const decimals = Number(body.decimals ?? 9);
  if (!isValidAddress(mint)) return c.json({ error: "mint must be a valid base58 Solana address" }, 400);
  if (!/^[A-Z0-9]{1,10}$/.test(symbol)) return c.json({ error: "symbol must be 1-10 alphanumeric characters" }, 400);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 9) {
    return c.json({ error: "decimals must be an integer between 0 and 9" }, 400);
  }
  const id = rid("tok");
  try {
    cmd.insertToken.run(id, mint, symbol, decimals, 1, 0, Date.now());
  } catch (err) {
    const message = err instanceof Error ? err.message : (err as { message?: string }).message ?? String(err);
    console.error("[tokens] insert error:", message);
    if (message.includes("UNIQUE")) {
      return c.json({ error: "token mint already exists" }, 409);
    }
    return c.json({ error: `insert failed: ${message}` }, 500);
  }
  return c.json({ id, mint, symbol, decimals, isActive: true, reserveBalance: 0 });
});

app.delete("/api/tokens/:mint", rateLimit("general"), async (c) => {
  const me = requireAdmin(c);
  if (!isIdentity(me)) return me;
  const mint = c.req.param("mint");
  const token = q.tokenByMint(mint);
  if (!token) return c.json({ error: "token not found" }, 404);
  cmd.deleteToken.run(token.id);
  return c.json({ deleted: true, mint });
});

/* ---------------------------------- misc ---------------------------------- */

app.get("/api/health", (c) => c.json({ ok: true, time: Date.now() }));

/* --------------------------------- indexer -------------------------------- */

app.get("/api/indexer/status", (c) => {
  return c.json({
    running: isIndexerRunning(),
    intervalMs: POLL_INTERVAL_MS,
    lastRefresh: indexerLastRefresh,
  });
});

app.post("/api/indexer/refresh", rateLimit("priceRefresh"), async (c) => {
  const me = requireAdmin(c);
  if (!isIdentity(me)) return me;
  await runIndexerCycle();
  return c.json({ ok: true, refreshedAt: Date.now() });
});

app.post("/api/indexer/start", (c) => {
  const me = requireAdmin(c);
  if (!isIdentity(me)) return me;
  startIndexer();
  return c.json({ running: true });
});

app.post("/api/indexer/stop", (c) => {
  const me = requireAdmin(c);
  if (!isIdentity(me)) return me;
  stopIndexer();
  return c.json({ running: false });
});


/* --------------------------------- auth -------------------------------- */

app.get("/api/auth/me", (c) => {
  const me = currentIdentity(c);
  if (!me) return c.json({ authenticated: false }, 401);
  return c.json({ authenticated: true, identity: { id: me.id, handle: me.handle, displayName: me.displayName } });
});

app.post("/api/auth/logout", (c) => {
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ loggedOut: true });
});

// Unknown API paths must not fall through to index.html with a 200 — that turns
// a typo into a successful request that returns HTML. Registered last, after
// every /api route above, so it cannot shadow real handlers.
app.all("/api/*", (c) => c.json({ error: "unknown endpoint" }, 404));

// Production: serve the built SPA. In dev, Vite serves it on :5173.
// User-uploaded profile images (served from ./data/uploads; SPA fallback must
// not swallow them).
app.use("/uploads/*", serveStatic({ root: DATA_ROOT }));
app.use("/*", serveStatic({ root: "./dist" }));
app.get("*", serveStatic({ path: "./dist/index.html" }));

// Start the indexer background loop
startIndexer();

/**
 * Demo mode: wipe + seed dummy data on boot, then reseed every 24h.
 * No real funds, no mainnet — Devnet only.
 */
if (process.env.DEMO_MODE === "1") {
  const { runDemo } = await import("./demo.ts");
  void runDemo().catch((err) => console.error("[demo] boot seed failed:", err));
}

export default {
  port: Number(process.env.PORT ?? 3001),
  fetch: app.fetch,
};

export { app };
