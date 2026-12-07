import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { serveStatic } from "hono/bun";
import { cmd, db, q } from "./db.ts";
import { evaluateCall, validateCallInput, MIN_THESIS_CHARS } from "./domain/calls.ts";
import { computeTrackRecord } from "./domain/trackRecord.ts";
import { detectCircleAlpha } from "./domain/circleAlpha.ts";
import { buildPreTradeCard } from "./domain/pretrade.ts";
import { rankFeed } from "./domain/rank.ts";
import { canClaimPacket } from "./domain/packets.ts";
import type { Call, Identity } from "./domain/types.ts";
import { fetchPrices, fetchQuote } from "./solana/prices.ts";
import { consumeNonce, isValidAddress, issueNonce, verifySignature } from "./solana/wallets.ts";

const app = new Hono();

const COOKIE = "tally_id";
const SOL_MINT = "So11111111111111111111111111111111111111112";
const SOL_DECIMALS = 9;

const rid = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

function currentIdentity(c: any): Identity {
  const cookieId = getCookie(c, COOKIE);
  const fromCookie = cookieId ? q.identity(cookieId) : null;
  if (fromCookie) return fromCookie;
  const fallback = q.identityByHandle("tngl") ?? q.identities()[0]!;
  setCookie(c, COOKIE, fallback.id, { path: "/", httpOnly: true, sameSite: "Lax", maxAge: 60 * 60 * 24 * 365 });
  return fallback;
}

function maskAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

function recordFor(authorId: string) {
  return computeTrackRecord(q.callsByAuthor(authorId));
}

function publicIdentity(identity: Identity, viewerId?: string) {
  const record = recordFor(identity.id);
  const wallets = q.wallets(identity.id);
  return {
    id: identity.id,
    handle: identity.handle,
    displayName: identity.displayName,
    bio: identity.bio,
    createdAt: identity.createdAt,
    verified: identity.verified,
    socialHandle: identity.socialHandle,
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

function callView(call: Call, viewer: Identity, now = Date.now()) {
  const author = q.identity(call.authorId)!;
  const circle = call.circleId ? q.circle(call.circleId) : null;
  return {
    call,
    author: {
      id: author.id,
      handle: author.handle,
      displayName: author.displayName,
      verified: author.verified,
    },
    authorRecord: recordFor(author.id),
    circle: circle ? { id: circle.id, slug: circle.slug, name: circle.name } : null,
    pretrade: buildPreTradeCard(call, now),
    canView: call.visibility !== "private" || call.authorId === viewer.id,
  };
}

/* --------------------------------- session -------------------------------- */

app.get("/api/bootstrap", (c) => {
  const me = currentIdentity(c);
  return c.json({
    me: publicIdentity(me, me.id),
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
    follows: q.follows(me.id),
    serverTime: Date.now(),
  });
});

app.post("/api/session", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const identity = q.identityByHandle(String(body.handle ?? ""));
  if (!identity) return c.json({ error: "unknown handle" }, 404);
  setCookie(c, COOKIE, identity.id, { path: "/", httpOnly: true, sameSite: "Lax", maxAge: 60 * 60 * 24 * 365 });
  return c.json({ me: publicIdentity(identity, identity.id) });
});

/* ---------------------------------- feed ---------------------------------- */

app.get("/api/feed", (c) => {
  const me = currentIdentity(c);
  const calls = q.publicCalls().filter((call) => call.visibility !== "private");

  const identities = new Map(q.identities().map((i) => [i.id, i]));
  const records = new Map(q.identities().map((i) => [i.id, computeTrackRecord(q.callsByAuthor(i.id))]));

  // Consensus is computed globally across the calls the viewer can see.
  const alpha = detectCircleAlpha(calls, identities);
  const ranked = rankFeed(calls, records, alpha);

  return c.json({
    items: ranked.map((item) => ({
      ...callView(item.call, me),
      score: item.score,
      reasons: item.reasons,
    })),
    alpha: alpha.slice(0, 4),
    stats: {
      openCalls: calls.filter((c2) => c2.status === "open").length,
      invalidated: calls.filter((c2) => c2.status === "invalidated").length,
      resolved: calls.filter((c2) => c2.status !== "open").length,
    },
  });
});

/* ---------------------------------- calls --------------------------------- */

app.get("/api/calls/:id", (c) => {
  const me = currentIdentity(c);
  const call = q.call(c.req.param("id"));
  if (!call) return c.json({ error: "not found" }, 404);
  if (call.visibility === "private" && call.authorId !== me.id) {
    return c.json({ error: "private" }, 403);
  }
  return c.json({
    ...callView(call, me),
    updates: q.updates(call.id),
  });
});

app.post("/api/calls", async (c) => {
  const me = currentIdentity(c);
  const body = await c.req.json().catch(() => ({}));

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
  if (!validation.ok) return c.json({ error: "invalid call", details: validation.errors }, 400);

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
    Number(body.liquidityUsd ?? 250_000),
    null,
    null,
    0,
    now,
  );

  cmd.insertUpdate.run(
    rid("upd"),
    id,
    "thesis-update",
    `Call opened by @${me.handle}: ${input.sizeBand} ${input.tokenSymbol}, ${input.horizon} horizon, invalidation $${input.invalidationPriceUsd}.`,
    input.entryPriceUsd,
    1,
    now,
  );

  return c.json({ call: q.call(id) }, 201);
});

/* --------------------------------- circles -------------------------------- */

function circleRecord(circleId: string) {
  const members = q.members(circleId);
  const all = members.flatMap((m) => q.callsByAuthor(m.identityId).filter((call) => call.status !== "open"));
  return computeTrackRecord(all);
}

app.get("/api/circles", (c) => {
  return c.json({
    items: q.circles().map((circle) => ({
      ...circle,
      memberCount: q.members(circle.id).length,
      record: circleRecord(circle.id),
      openCalls: q.callsByCircle(circle.id).filter((call) => call.status === "open").length,
    })),
  });
});

app.get("/api/circles/:slug", (c) => {
  const me = currentIdentity(c);
  const circle = q.circleBySlug(c.req.param("slug"));
  if (!circle) return c.json({ error: "not found" }, 404);

  const members = q.members(circle.id);
  const identities = new Map(q.identities().map((i) => [i.id, i]));
  const calls = q.callsByCircle(circle.id).filter(
    (call) => call.visibility !== "private" || call.authorId === me.id,
  );

  const leaderboard = members
    .map((m) => {
      const identity = identities.get(m.identityId)!;
      const record = computeTrackRecord(q.callsByAuthor(m.identityId));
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

  return c.json({
    circle,
    members: members.map((m) => ({
      ...m,
      handle: identities.get(m.identityId)?.handle,
      displayName: identities.get(m.identityId)?.displayName,
    })),
    calls: calls.map((call) => callView(call, me)),
    alpha: detectCircleAlpha(calls, identities),
    leaderboard,
    record: circleRecord(circle.id),
    isMember: members.some((m) => m.identityId === me.id),
  });
});

/* --------------------------------- packets -------------------------------- */

app.get("/api/packets", (c) => {
  const me = currentIdentity(c);
  const myClaims = q.claimsBy(me.id);
  return c.json({
    items: q.packets().map((packet) => {
      const circle = packet.circleId ? q.circle(packet.circleId) : null;
      const creator = q.identity(packet.creatorId);
      const check = canClaimPacket(packet, me, myClaims, packet.rules.answer ?? null);
      return {
        ...packet,
        circle: circle ? { slug: circle.slug, name: circle.name } : null,
        creatorHandle: creator?.handle ?? "unknown",
        creatorRecord: creator ? recordFor(creator.id) : null,
        slotsLeft: Math.max(0, packet.slots - packet.claimedCount),
        claimable: check.ok,
        claimReason: check.reason,
        perSlot: packet.totalAmount / packet.slots,
      };
    }),
    myClaims,
  });
});

app.post("/api/packets/:id/claim", async (c) => {
  const me = currentIdentity(c);
  const packet = q.packet(c.req.param("id"));
  if (!packet) return c.json({ error: "not found" }, 404);

  const body = await c.req.json().catch(() => ({}));
  const check = canClaimPacket(packet, me, q.claimsBy(me.id), body.answer ?? null);
  if (!check.ok) return c.json({ error: check.reason }, 400);

  cmd.insertClaim.run(rid("clm"), packet.id, me.id, check.amount, 1, Date.now());
  cmd.claimSlot.run(packet.id);

  return c.json({
    claimed: check.amount,
    simulated: true,
    note: "Claims are ledgered in this MVP; no token transfer is signed or broadcast.",
  });
});

/* -------------------------------- profiles -------------------------------- */

app.get("/api/profiles/:handle", (c) => {
  const me = currentIdentity(c);
  const identity = q.identityByHandle(c.req.param("handle"));
  if (!identity) return c.json({ error: "not found" }, 404);

  const record = recordFor(identity.id);
  const calls = q.callsByAuthor(identity.id).filter(
    (call) => call.visibility !== "private" || call.authorId === me.id,
  );
  const isFollowing = q.follows(me.id).some((f) => f.followeeId === identity.id);

  return c.json({
    profile: publicIdentity(identity, me.id),
    record,
    calls: calls.map((call) => callView(call, me)),
    isFollowing,
    isSelf: identity.id === me.id,
  });
});

app.post("/api/follow", async (c) => {
  const me = currentIdentity(c);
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

app.post("/api/prices/refresh", async (c) => {
  // Debounce: this endpoint hits public APIs, so once a minute is plenty.
  if (Date.now() - lastRefresh < 20_000) {
    return c.json({ throttled: true, updated: 0, cache: Object.fromEntries(priceCache) });
  }
  const mints = [...new Set(q.calls().map((call) => call.tokenMint))];
  const prices = await fetchPrices(mints);
  lastRefresh = Date.now();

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

app.get("/api/quote", async (c) => {
  const callId = c.req.query("callId");
  const usd = Number(c.req.query("usd") ?? 25);
  const call = callId ? q.call(callId) : null;
  if (!call) return c.json({ error: "unknown call" }, 404);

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

/* --------------------------------- wallets -------------------------------- */

app.post("/api/wallets/nonce", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const address = String(body.address ?? "");
  if (!isValidAddress(address)) return c.json({ error: "not a valid base58 Solana address" }, 400);
  const nonce = issueNonce(address);
  return c.json({ nonce, message: nonce });
});

app.post("/api/wallets/link", async (c) => {
  const me = currentIdentity(c);
  const body = await c.req.json().catch(() => ({}));
  const address = String(body.address ?? "");
  const signature = String(body.signature ?? "");

  if (!isValidAddress(address)) return c.json({ error: "not a valid base58 Solana address" }, 400);

  const nonce = consumeNonce(address);
  if (!nonce) return c.json({ error: "no pending nonce for this address" }, 400);
  if (!verifySignature(address, nonce, signature)) {
    return c.json({ error: "signature does not match this address" }, 400);
  }

  const existing = q.walletByAddress(address);
  if (existing && existing.identityId !== me.id) {
    return c.json(
      { error: "that wallet is already bound to another identity — identities are not transferable" },
      409,
    );
  }

  const alreadyMine = q.wallets(me.id).some((w) => w.address === address);
  if (!alreadyMine) {
    cmd.insertWallet.run(
      rid("wal"),
      me.id,
      address,
      Date.now(),
      q.wallets(me.id).length === 0 ? 1 : 0,
      null,
    );
  }
  return c.json({ linked: true, address });
});

/* ---------------------------------- misc ---------------------------------- */

app.get("/api/health", (c) => c.json({ ok: true, time: Date.now() }));

// Production: serve the built SPA. In dev, Vite serves it on :5173.
app.use("/*", serveStatic({ root: "./dist" }));
app.get("*", serveStatic({ path: "./dist/index.html" }));

export default {
  port: Number(process.env.PORT ?? 3001),
  fetch: app.fetch,
};

export { app };
