import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type {
  Call,
  CallStatus,
  CallUpdate,
  Circle,
  CircleInvite,
  CircleJoinRequest,
  CircleMember,
  CircleSubscription,
  Follow,
  Identity,
  IndexerState,
  LinkedWallet,
  Notification,
  NotificationType,
  Packet,
  PacketClaim,
  Token,
} from "./domain/types.ts";

const DB_PATH = process.env.TALLY_DB ?? join(import.meta.dir, "..", "data", "tally.db");

mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH, { create: true });
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");
db.exec("PRAGMA busy_timeout = 5000;");

export function migrate(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS identities (
      id TEXT PRIMARY KEY,
      handle TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      bio TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0,
      social_handle TEXT,
      demo_mode INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS wallets (
      id TEXT PRIMARY KEY,
      identity_id TEXT NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
      address TEXT NOT NULL UNIQUE,
      verified_at INTEGER,
      is_primary INTEGER NOT NULL DEFAULT 0,
      outflow_flag_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS circles (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      owner_id TEXT NOT NULL REFERENCES identities(id),
      visibility TEXT NOT NULL DEFAULT 'public',
      member_cap INTEGER NOT NULL DEFAULT 150,
      paid INTEGER NOT NULL DEFAULT 0,
      price_usd REAL NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS circle_members (
      circle_id TEXT NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
      identity_id TEXT NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'member',
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (circle_id, identity_id)
    );

    CREATE TABLE IF NOT EXISTS calls (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
      token_mint TEXT NOT NULL,
      token_symbol TEXT NOT NULL,
      token_name TEXT NOT NULL,
      entry_price_usd REAL NOT NULL,
      entry_at INTEGER NOT NULL,
      size_band TEXT NOT NULL,
      horizon TEXT NOT NULL,
      thesis TEXT NOT NULL,
      invalidation_price_usd REAL NOT NULL,
      target_price_usd REAL,
      visibility TEXT NOT NULL DEFAULT 'public',
      circle_id TEXT REFERENCES circles(id) ON DELETE SET NULL,
      paid_promotion INTEGER NOT NULL DEFAULT 0,
      promotion_note TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      current_price_usd REAL NOT NULL,
      exited_at INTEGER,
      reduced_pct REAL NOT NULL DEFAULT 0,
      liquidity_usd REAL NOT NULL DEFAULT 0,
      exit_price_usd REAL,
      closed_at INTEGER,
      endorsements INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS calls_author ON calls(author_id);
    CREATE INDEX IF NOT EXISTS calls_circle ON calls(circle_id);
    CREATE INDEX IF NOT EXISTS calls_token ON calls(token_mint);

    CREATE TABLE IF NOT EXISTS call_updates (
      id TEXT PRIMARY KEY,
      call_id TEXT NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      message TEXT NOT NULL,
      price_at REAL,
      auto INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS updates_call ON call_updates(call_id);

    CREATE TABLE IF NOT EXISTS packets (
      id TEXT PRIMARY KEY,
      creator_id TEXT NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
      circle_id TEXT REFERENCES circles(id) ON DELETE SET NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      token_symbol TEXT NOT NULL,
      token_mint TEXT,
      decimals INTEGER DEFAULT 9,
      escrow_address TEXT,
      total_amount REAL NOT NULL,
      deposited_amount REAL NOT NULL DEFAULT 0,
      total_sent REAL NOT NULL DEFAULT 0,
      slots INTEGER NOT NULL,
      claimed_count INTEGER NOT NULL DEFAULT 0,
      rules TEXT NOT NULL DEFAULT '{}',
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS packet_claims (
      id TEXT PRIMARY KEY,
      packet_id TEXT NOT NULL REFERENCES packets(id) ON DELETE CASCADE,
      identity_id TEXT NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      settled_amount REAL,
      tx_hash TEXT,
      settled_at INTEGER,
      failure_reason TEXT,
      request_id TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS claims_packet ON packet_claims(packet_id);
    -- One claim per person is a database constraint, not just an application check:
    -- a race between two requests cannot beat a unique index.
    CREATE UNIQUE INDEX IF NOT EXISTS claims_one_per_person ON packet_claims(packet_id, identity_id);

    CREATE TABLE IF NOT EXISTS wallet_nonces (
      address TEXT PRIMARY KEY,
      nonce TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      identity_id TEXT REFERENCES identities(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS follows (
      follower_id TEXT NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
      followee_id TEXT NOT NULL REFERENCES identities(id) ON DELETE CASCADE,
      mirror_alerts INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (follower_id, followee_id)
    );

    CREATE TABLE IF NOT EXISTS tokens (
      id TEXT PRIMARY KEY,
      mint TEXT NOT NULL UNIQUE,
      symbol TEXT NOT NULL,
      decimals INTEGER NOT NULL DEFAULT 9,
      is_active INTEGER NOT NULL DEFAULT 1,
      reserve_balance REAL NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tokens_mint ON tokens(mint);
  `);

  // `CREATE TABLE IF NOT EXISTS` is not a migration: an existing database keeps
  // its old columns forever. Add columns explicitly so a stale tally.db still
  // works after a schema change.
  ensureColumn("identities", "avatar_url", "avatar_url TEXT");
  ensureColumn("identities", "demo_mode", "demo_mode INTEGER NOT NULL DEFAULT 1");
  ensureColumn("calls", "is_demo", "is_demo INTEGER NOT NULL DEFAULT 0");
  ensureColumn("circles", "is_demo", "is_demo INTEGER NOT NULL DEFAULT 0");
  ensureColumn("packets", "is_demo", "is_demo INTEGER NOT NULL DEFAULT 0");
  ensureColumn("wallet_nonces", "identity_id", "identity_id TEXT");
  ensureColumn("packets", "token_mint", "token_mint TEXT");
  ensureColumn("packets", "decimals", "decimals INTEGER DEFAULT 9");
  ensureColumn("packets", "deposited_amount", "deposited_amount REAL NOT NULL DEFAULT 0");
  ensureColumn("packets", "total_sent", "total_sent REAL NOT NULL DEFAULT 0");
  ensureColumn("packet_claims", "status", "status TEXT NOT NULL DEFAULT 'pending'");
  ensureColumn("packet_claims", "settled_amount", "settled_amount REAL");
  ensureColumn("packet_claims", "tx_hash", "tx_hash TEXT");
  ensureColumn("packet_claims", "settled_at", "settled_at INTEGER");
  ensureColumn("packet_claims", "failure_reason", "failure_reason TEXT");
  ensureColumn("packet_claims", "request_id", "request_id TEXT");
  // Idempotency index: only valid now that request_id column exists.
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS claims_request_id ON packet_claims(request_id) WHERE request_id IS NOT NULL");
  // Failed claims release their reservation, so the one-per-person index must
  // ignore them — otherwise a failed settlement permanently blocks retry.
  db.exec("DROP INDEX IF EXISTS claims_one_per_person");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS claims_one_per_person ON packet_claims(packet_id, identity_id) WHERE status != 'failed'");

  // Token registry: tracks which SPL mints the reserve can pay out.
  db.exec("CREATE TABLE IF NOT EXISTS tokens (id TEXT PRIMARY KEY, mint TEXT NOT NULL UNIQUE, symbol TEXT NOT NULL, decimals INTEGER NOT NULL DEFAULT 9, is_active INTEGER NOT NULL DEFAULT 1, reserve_balance REAL NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)");
  db.exec("CREATE INDEX IF NOT EXISTS tokens_mint ON tokens(mint)");
  db.exec("CREATE TABLE IF NOT EXISTS indexer_state (id TEXT PRIMARY KEY, last_block_slot INTEGER, last_price_update INTEGER, updated_at INTEGER NOT NULL)");
  // Price snapshots. The indexer has always written here, but the table was
  // never created, so every cycle failed and no series existed to draw.
  // (mint, recorded_at) is the natural key — one snapshot per mint per minute.
  db.exec("CREATE TABLE IF NOT EXISTS price_history (id INTEGER PRIMARY KEY AUTOINCREMENT, mint TEXT NOT NULL, price_usd REAL NOT NULL, source TEXT NOT NULL, recorded_at INTEGER NOT NULL)");
  db.exec("CREATE INDEX IF NOT EXISTS price_history_mint_time ON price_history(mint, recorded_at)");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS price_history_mint_at ON price_history(mint, recorded_at)");
  // Packet escrow addresses: each packet gets its own escrow wallet for non-custodial settlement.
  ensureColumn("packets", "escrow_address", "escrow_address TEXT");
  db.exec("CREATE TABLE IF NOT EXISTS circle_invites (id TEXT PRIMARY KEY, circle_id TEXT NOT NULL REFERENCES circles(id) ON DELETE CASCADE, inviter_id TEXT NOT NULL REFERENCES identities(id) ON DELETE CASCADE, code TEXT NOT NULL UNIQUE, uses_remaining INTEGER NOT NULL DEFAULT 1, max_uses INTEGER NOT NULL DEFAULT 1, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, used_at INTEGER)");
  db.exec("CREATE INDEX IF NOT EXISTS invites_circle ON circle_invites(circle_id)");
  db.exec("CREATE INDEX IF NOT EXISTS invites_code ON circle_invites(code)");
  db.exec("CREATE TABLE IF NOT EXISTS circle_join_requests (id TEXT PRIMARY KEY, circle_id TEXT NOT NULL REFERENCES circles(id) ON DELETE CASCADE, identity_id TEXT NOT NULL REFERENCES identities(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, resolved_at INTEGER, resolved_by TEXT REFERENCES identities(id))");
  db.exec("CREATE INDEX IF NOT EXISTS join_requests_circle ON circle_join_requests(circle_id)");
  db.exec("CREATE INDEX IF NOT EXISTS join_requests_identity ON circle_join_requests(identity_id)");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS join_requests_unique ON circle_join_requests(circle_id, identity_id) WHERE status = 'pending'");
  db.exec("CREATE TABLE IF NOT EXISTS circle_subscriptions (id TEXT PRIMARY KEY, circle_id TEXT NOT NULL REFERENCES circles(id) ON DELETE CASCADE, identity_id TEXT NOT NULL REFERENCES identities(id) ON DELETE CASCADE, price_usd REAL NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, tx_hash TEXT)");
  db.exec("CREATE INDEX IF NOT EXISTS circle_subscriptions_circle ON circle_subscriptions(circle_id)");
  db.exec("CREATE INDEX IF NOT EXISTS circle_subscriptions_identity ON circle_subscriptions(identity_id)");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS circle_subscriptions_unique ON circle_subscriptions(circle_id, identity_id)");
  db.exec("CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, identity_id TEXT NOT NULL REFERENCES identities(id) ON DELETE CASCADE, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, data TEXT, read INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)");
  db.exec("CREATE INDEX IF NOT EXISTS notifications_identity_read ON notifications(identity_id, read)");
  db.exec("CREATE INDEX IF NOT EXISTS notifications_created_at ON notifications(created_at DESC)");
  db.exec("CREATE INDEX IF NOT EXISTS tokens_mint ON tokens(mint)");
}

function ensureColumn(table: string, column: string, ddl: string): void {
  const cols = db.query(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}

migrate();

/* ------------------------------ mappers ------------------------------ */

const bool = (v: unknown) => v === 1 || v === true;

function toIdentity(r: any): Identity {
  return {
    id: r.id,
    handle: r.handle,
    displayName: r.display_name,
    bio: r.bio,
    createdAt: r.created_at,
    verified: bool(r.verified),
    socialHandle: r.social_handle ?? null,
    avatarUrl: r.avatar_url ?? null,
    demoMode: bool(r.demo_mode),
  };
}

function toWallet(r: any): LinkedWallet {
  return {
    id: r.id,
    identityId: r.identity_id,
    address: r.address,
    verifiedAt: r.verified_at ?? null,
    isPrimary: bool(r.is_primary),
    outflowFlagAt: r.outflow_flag_at ?? null,
  };
}

function toCall(r: any): Call {
  return {
    id: r.id,
    authorId: r.author_id,
    tokenMint: r.token_mint,
    tokenSymbol: r.token_symbol,
    tokenName: r.token_name,
    entryPriceUsd: r.entry_price_usd,
    entryAt: r.entry_at,
    sizeBand: r.size_band,
    horizon: r.horizon,
    thesis: r.thesis,
    invalidationPriceUsd: r.invalidation_price_usd,
    targetPriceUsd: r.target_price_usd ?? null,
    visibility: r.visibility,
    circleId: r.circle_id ?? null,
    paidPromotion: bool(r.paid_promotion),
    promotionNote: r.promotion_note ?? null,
    status: r.status,
    currentPriceUsd: r.current_price_usd,
    exitedAt: r.exited_at ?? null,
    reducedPct: r.reduced_pct ?? 0,
    liquidityUsd: r.liquidity_usd ?? 0,
    exitPriceUsd: r.exit_price_usd ?? null,
    closedAt: r.closed_at ?? null,
    endorsements: r.endorsements ?? 0,
    createdAt: r.created_at,
    isDemo: bool(r.is_demo),
  };
}

function toUpdate(r: any): CallUpdate {
  return {
    id: r.id,
    callId: r.call_id,
    kind: r.kind,
    message: r.message,
    priceAt: r.price_at ?? null,
    auto: bool(r.auto),
    createdAt: r.created_at,
  };
}

function toNotification(r: any): Notification {
  return {
    id: r.id,
    identityId: r.identity_id,
    type: r.type,
    title: r.title,
    body: r.body,
    data: r.data ? JSON.parse(r.data) : null,
    read: bool(r.read),
    createdAt: r.created_at,
  };
}

function toCircle(r: any): Circle {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    ownerId: r.owner_id,
    visibility: r.visibility,
    memberCap: r.member_cap,
    paid: bool(r.paid),
    priceUsd: r.price_usd,
    createdAt: r.created_at,
    isDemo: bool(r.is_demo),
  };
}

function toMember(r: any): CircleMember {
  return {
    circleId: r.circle_id,
    identityId: r.identity_id,
    role: r.role,
    joinedAt: r.joined_at,
  };
}

function toPacket(r: any): Packet {
  return {
    id: r.id,
    creatorId: r.creator_id,
    circleId: r.circle_id ?? null,
    kind: r.kind,
    title: r.title,
    tokenSymbol: r.token_symbol,
    tokenMint: r.token_mint ?? null,
    decimals: r.decimals ?? 9,
    escrowAddress: r.escrow_address ?? null,
    totalAmount: r.total_amount,
    depositedAmount: r.deposited_amount ?? 0,
    totalSent: r.total_sent ?? 0,
    slots: r.slots,
    claimedCount: r.claimed_count,
    rules: JSON.parse(r.rules || "{}"),
    expiresAt: r.expires_at,
    createdAt: r.created_at,
    isDemo: bool(r.is_demo),
  };
}

function toClaim(r: any): PacketClaim {
  return {
    id: r.id,
    packetId: r.packet_id,
    identityId: r.identity_id,
    amount: r.amount,
    status: r.status ?? "pending",
    settledAmount: r.settled_amount ?? null,
    txHash: r.tx_hash ?? null,
    settledAt: r.settled_at ?? null,
    failureReason: r.failure_reason ?? null,
    requestId: r.request_id ?? null,
    createdAt: r.created_at,
  };
}

function toToken(r: any): Token {
  return {
    id: r.id,
    mint: r.mint,
    symbol: r.symbol,
    decimals: r.decimals ?? 9,
    isActive: bool(r.is_active),
    reserveBalance: r.reserve_balance ?? 0,
    updatedAt: r.updated_at,
  };
}

function toIndexerState(r: any): IndexerState {
  return {
    id: r.id,
    lastBlockSlot: r.last_block_slot ?? null,
    lastPriceUpdate: r.last_price_update ?? null,
    updatedAt: r.updated_at,
  };
}

function toCircleInvite(r: any): CircleInvite {
  return {
    id: r.id,
    circleId: r.circle_id,
    inviterId: r.inviter_id,
    code: r.code,
    usesRemaining: r.uses_remaining,
    maxUses: r.max_uses,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
    usedAt: r.used_at,
  };
}

function toCircleJoinRequest(r: any): CircleJoinRequest {
  return {
    id: r.id,
    circleId: r.circle_id,
    identityId: r.identity_id,
    status: r.status as "pending" | "approved" | "rejected",
    createdAt: r.created_at,
    resolvedAt: r.resolved_at,
    resolvedBy: r.resolved_by,
  };
}

function toCircleSubscription(r: any): CircleSubscription {
  return {
    id: r.id,
    circleId: r.circle_id,
    identityId: r.identity_id,
    priceUsd: r.price_usd,
    status: r.status as "pending" | "active" | "cancelled",
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    txHash: r.tx_hash,
  };
}

/* ------------------------------ queries ------------------------------ */

export const q = {
  identities: (): Identity[] => db.query("SELECT * FROM identities ORDER BY created_at").all().map(toIdentity),
  identity: (id: string): Identity | null => {
    const r = db.query("SELECT * FROM identities WHERE id = ?").get(id);
    return r ? toIdentity(r) : null;
  },
  identityByHandle: (handle: string): Identity | null => {
    const r = db.query("SELECT * FROM identities WHERE handle = ?").get(handle);
    return r ? toIdentity(r) : null;
  },

  wallets: (identityId: string): LinkedWallet[] =>
    db.query("SELECT * FROM wallets WHERE identity_id = ? ORDER BY is_primary DESC").all(identityId).map(toWallet),
  walletByAddress: (address: string): LinkedWallet | null => {
    const r = db.query("SELECT * FROM wallets WHERE address = ?").get(address);
    return r ? toWallet(r) : null;
  },

  calls: (): Call[] => db.query("SELECT * FROM calls ORDER BY entry_at DESC").all().map(toCall),
  call: (id: string): Call | null => {
    const r = db.query("SELECT * FROM calls WHERE id = ?").get(id);
    return r ? toCall(r) : null;
  },
  callsByAuthor: (authorId: string): Call[] =>
    db.query("SELECT * FROM calls WHERE author_id = ? ORDER BY entry_at DESC").all(authorId).map(toCall),
  callsByCircle: (circleId: string): Call[] =>
    db.query("SELECT * FROM calls WHERE circle_id = ? ORDER BY entry_at DESC").all(circleId).map(toCall),
  publicCalls: (): Call[] =>
    db.query("SELECT * FROM calls WHERE visibility = 'public' ORDER BY entry_at DESC").all().map(toCall),
  openCalls: (): Call[] => db.query("SELECT * FROM calls WHERE status = 'open'").all().map(toCall),

  updates: (callId: string): CallUpdate[] =>
    db.query("SELECT * FROM call_updates WHERE call_id = ? ORDER BY created_at").all(callId).map(toUpdate),

  circles: (): Circle[] => db.query("SELECT * FROM circles ORDER BY created_at").all().map(toCircle),
  circle: (id: string): Circle | null => {
    const r = db.query("SELECT * FROM circles WHERE id = ?").get(id);
    return r ? toCircle(r) : null;
  },
  circleBySlug: (slug: string): Circle | null => {
    const r = db.query("SELECT * FROM circles WHERE slug = ?").get(slug);
    return r ? toCircle(r) : null;
  },
  members: (circleId: string): CircleMember[] =>
    db.query("SELECT * FROM circle_members WHERE circle_id = ? ORDER BY joined_at").all(circleId).map(toMember),
  circlesFor: (identityId: string): CircleMember[] =>
    db.query("SELECT * FROM circle_members WHERE identity_id = ?").all(identityId).map(toMember),

  packets: (): Packet[] => db.query("SELECT * FROM packets ORDER BY created_at DESC").all().map(toPacket),
  packet: (id: string): Packet | null => {
    const r = db.query("SELECT * FROM packets WHERE id = ?").get(id);
    return r ? toPacket(r) : null;
  },
  claims: (packetId: string): PacketClaim[] =>
    db.query("SELECT * FROM packet_claims WHERE packet_id = ? ORDER BY created_at").all(packetId).map(toClaim),
  claimsBy: (identityId: string): PacketClaim[] =>
    db.query("SELECT * FROM packet_claims WHERE identity_id = ?").all(identityId).map(toClaim),

  follows: (identityId: string): Follow[] =>
    db
      .query("SELECT * FROM follows WHERE follower_id = ?")
      .all(identityId)
      .map((r: any) => ({
        followerId: r.follower_id,
        followeeId: r.followee_id,
        mirrorAlerts: bool(r.mirror_alerts),
        createdAt: r.created_at,
      })),
  followersCount: (identityId: string): number =>
    (db.query("SELECT COUNT(*) AS n FROM follows WHERE followee_id = ?").get(identityId) as any).n,

  notifications: (identityId: string, unreadOnly = false) => {
    const sql = unreadOnly
      ? "SELECT * FROM notifications WHERE identity_id = ? AND read = 0 ORDER BY created_at DESC"
      : "SELECT * FROM notifications WHERE identity_id = ? ORDER BY created_at DESC LIMIT 50";
    return db.query(sql).all(identityId).map(toNotification);
  },

  unreadNotificationCount: (identityId: string): number =>
    (db.query("SELECT COUNT(*) AS n FROM notifications WHERE identity_id = ? AND read = 0").get(
      identityId,
    ) as any).n,

  tokens: (): Token[] => db.query("SELECT * FROM tokens WHERE is_active = 1 ORDER BY symbol").all().map(toToken),
  token: (id: string): Token | null => {
    const r = db.query("SELECT * FROM tokens WHERE id = ?").get(id);
    return r ? toToken(r) : null;
  },
  tokenByMint: (mint: string): Token | null => {
    const r = db.query("SELECT * FROM tokens WHERE mint = ? AND is_active = 1").get(mint);
    return r ? toToken(r) : null;
  },

  indexerState: (): IndexerState | null => {
    const r = db.query("SELECT * FROM indexer_state WHERE id = 'main'").get();
    return r ? toIndexerState(r) : null;
  },

  /** The most recent tick for a mint, whatever source wrote it. */
  latestPrice: (mint: string): { priceUsd: number; recordedAt: number; source: string } | null => {
    const r = db
      .query("SELECT price_usd, recorded_at, source FROM price_history WHERE mint = ? ORDER BY recorded_at DESC LIMIT 1")
      .get(mint) as any;
    return r ? { priceUsd: r.price_usd, recordedAt: r.recorded_at, source: r.source } : null;
  },

  /** Oldest→newest price snapshots for a mint, capped to the last `limit`. */
  priceHistory: (mint: string, since: number, limit = 120): { at: number; priceUsd: number }[] => {
    const rows = db
      .query("SELECT recorded_at, price_usd FROM price_history WHERE mint = ? AND recorded_at >= ? ORDER BY recorded_at DESC LIMIT ?")
      .all(mint, since, limit) as any[];
    return rows.reverse().map((r) => ({ at: r.recorded_at, priceUsd: r.price_usd }));
  },

  /** Same as priceHistory for many mints in one query, keyed by mint. */
  priceHistoryFor: (mints: string[], since: number, limit = 120): Map<string, { at: number; priceUsd: number }[]> => {
    const out = new Map<string, { at: number; priceUsd: number }[]>();
    if (mints.length === 0) return out;
    const placeholders = mints.map(() => "?").join(",");
    const rows = db
      .query(
        `SELECT mint, recorded_at, price_usd FROM price_history
         WHERE mint IN (${placeholders}) AND recorded_at >= ?
         ORDER BY mint, recorded_at DESC`,
      )
      .all(...mints, since) as any[];
    for (const r of rows) {
      const list = out.get(r.mint) ?? [];
      if (list.length < limit) list.push({ at: r.recorded_at, priceUsd: r.price_usd });
      out.set(r.mint, list);
    }
    for (const [mint, list] of out) out.set(mint, list.reverse());
    return out;
  },

  circleInvites: (circleId: string): CircleInvite[] =>
    db
      .query("SELECT * FROM circle_invites WHERE circle_id = ? ORDER BY created_at DESC")
      .all(circleId)
      .map(toCircleInvite),
  circleInviteByCode: (code: string): CircleInvite | null => {
    const r = db.query("SELECT * FROM circle_invites WHERE code = ?").get(code);
    return r ? toCircleInvite(r) : null;
  },
  circleSubscription: (id: string): CircleSubscription | null => {
    const r = db.query("SELECT * FROM circle_subscriptions WHERE id = ?").get(id);
    return r ? toCircleSubscription(r) : null;
  },
  circleSubscriptionByCircleAndIdentity: (circleId: string, identityId: string): CircleSubscription | null => {
    const r = db.query("SELECT * FROM circle_subscriptions WHERE circle_id = ? AND identity_id = ?").get(circleId, identityId);
    return r ? toCircleSubscription(r) : null;
  },
  circleSubscriptionsByCircle: (circleId: string): CircleSubscription[] =>
    db.query("SELECT * FROM circle_subscriptions WHERE circle_id = ? ORDER BY created_at DESC").all(circleId).map(toCircleSubscription),
  circleSubscriptionsByIdentity: (identityId: string): CircleSubscription[] =>
    db.query("SELECT * FROM circle_subscriptions WHERE identity_id = ? ORDER BY created_at DESC").all(identityId).map(toCircleSubscription),
  joinRequests: (circleId: string): CircleJoinRequest[] =>
    db
      .query("SELECT * FROM circle_join_requests WHERE circle_id = ? ORDER BY created_at DESC")
      .all(circleId)
      .map(toCircleJoinRequest),
  joinRequestsByIdentity: (identityId: string): CircleJoinRequest[] =>
    db
      .query("SELECT * FROM circle_join_requests WHERE identity_id = ? ORDER BY created_at DESC")
      .all(identityId)
      .map(toCircleJoinRequest),
};

export const cmd = {
  insertIdentity: db.prepare(
    `INSERT INTO identities (id, handle, display_name, bio, created_at, verified, social_handle)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ),
  insertWallet: db.prepare(
    `INSERT INTO wallets (id, identity_id, address, verified_at, is_primary, outflow_flag_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ),
  insertCircle: db.prepare(
    `INSERT INTO circles (id, slug, name, description, owner_id, visibility, member_cap, paid, price_usd, created_at, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ),
  insertMember: db.prepare(
    `INSERT INTO circle_members (circle_id, identity_id, role, joined_at) VALUES (?, ?, ?, ?)`,
  ),
  insertCall: db.prepare(
    `INSERT INTO calls (id, author_id, token_mint, token_symbol, token_name, entry_price_usd, entry_at,
       size_band, horizon, thesis, invalidation_price_usd, target_price_usd, visibility, circle_id,
       paid_promotion, promotion_note, status, current_price_usd, exited_at, reduced_pct, liquidity_usd,
       exit_price_usd, closed_at, endorsements, created_at, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ),
  insertUpdate: db.prepare(
    `INSERT INTO call_updates (id, call_id, kind, message, price_at, auto, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ),
  insertPacket: db.prepare(
    `INSERT INTO packets (id, creator_id, circle_id, kind, title, token_symbol, token_mint, decimals,
       escrow_address, total_amount, deposited_amount, total_sent, slots, claimed_count, rules, expires_at, created_at, is_demo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ),
  insertClaim: db.prepare(
    `INSERT INTO packet_claims (id, packet_id, identity_id, amount, status, settled_amount, tx_hash, settled_at, failure_reason, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ),
  insertToken: db.prepare(
    `INSERT INTO tokens (id, mint, symbol, decimals, is_active, reserve_balance, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ),
  updateToken: db.prepare(
    `UPDATE tokens SET symbol = ?, decimals = ?, is_active = ?, reserve_balance = ?, updated_at = ? WHERE id = ?`
  ),
  deleteToken: db.prepare(`DELETE FROM tokens WHERE id = ?`),
  upsertIndexerState: db.prepare(
    `INSERT OR REPLACE INTO indexer_state (id, last_block_slot, last_price_update, updated_at)
     VALUES (?, ?, ?, ?)`
  ),
  insertCircleInvite: db.prepare(
    `INSERT INTO circle_invites (id, circle_id, inviter_id, code, uses_remaining, max_uses, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ),
  useCircleInvite: db.prepare(
    `UPDATE circle_invites SET uses_remaining = uses_remaining - 1, used_at = ? WHERE id = ? AND uses_remaining > 0`
  ),
  insertCircleJoinRequest: db.prepare(
    `INSERT INTO circle_join_requests (id, circle_id, identity_id, status, created_at)
     VALUES (?, ?, ?, 'pending', ?)`,
  ),
  updateCircleJoinRequest: db.prepare(
    `UPDATE circle_join_requests SET status = ?, resolved_at = ?, resolved_by = ? WHERE id = ? AND status = 'pending'`
  ),
  insertCircleSubscription: db.prepare(
    `INSERT INTO circle_subscriptions (id, circle_id, identity_id, price_usd, status, created_at, updated_at, tx_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ),
  updateCircleSubscription: db.prepare(
    `UPDATE circle_subscriptions SET status = ?, updated_at = ?, tx_hash = ? WHERE id = ?`
  ),
  insertFollow: db.prepare(
    `INSERT OR REPLACE INTO follows (follower_id, followee_id, mirror_alerts, created_at) VALUES (?, ?, ?, ?)`,
  ),
  deleteFollow: db.prepare(`DELETE FROM follows WHERE follower_id = ? AND followee_id = ?`),
  claimSlot: db.prepare(`UPDATE packets SET claimed_count = claimed_count + 1 WHERE id = ? AND claimed_count < slots`),
  releaseClaimSlot: db.prepare(`UPDATE packets SET claimed_count = MAX(claimed_count - 1, 0) WHERE id = ?`),
  settleClaim: db.prepare(
    `UPDATE packet_claims SET status = ?, settled_amount = ?, tx_hash = ?, settled_at = ?, failure_reason = ? WHERE id = ?`
  ),
  updatePacketSent: db.prepare(
    `UPDATE packets SET total_sent = total_sent + ? WHERE id = ? AND total_sent + ? <= total_amount`
  ),
  setCallPrice: db.prepare(`UPDATE calls SET current_price_usd = ? WHERE id = ?`),
  resolveCall: db.prepare(
    `UPDATE calls SET status = ?, exit_price_usd = ?, closed_at = ?, current_price_usd = ? WHERE id = ?`,
  ),
  insertNotification: db.prepare(
    `INSERT INTO notifications (id, identity_id, type, title, body, data, read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
  ),
  markNotificationRead: db.prepare(
    `UPDATE notifications SET read = 1 WHERE id = ? AND identity_id = ?`,
  ),
  markAllNotificationsRead: db.prepare(
    `UPDATE notifications SET read = 1 WHERE identity_id = ? AND read = 0`,
  ),
};

/**
 * When a call is auto-resolved (target hit, invalidation, or manual exit),
 * notify the author and their followers (who have mirror alerts on).
 * This is the single place that creates call-related notifications, so the
 * indexer loop and the manual refresh endpoint both use it — and buying-era
 * notifications (buy_fill, etc.) can be added here without touching either
 * call site.
 */
export function notifyCallResolved(
  call: Call,
  evaluation: { status: CallStatus; kind: string | null; message: string | null },
  priceUsd: number,
  now: number,
): void {
  if (!evaluation.kind || !evaluation.message) return;

  const typeMap: Record<string, NotificationType> = {
    target: "call_target",
    invalidation: "call_invalidation",
    exited: "call_exit",
  };
  const type = typeMap[evaluation.kind];
  if (!type) return;

  const author = q.identity(call.authorId);
  const symbol = call.tokenSymbol;
  const title =
    type === "call_target"
      ? `Target hit: ${symbol}`
      : type === "call_invalidation"
        ? `Invalidation hit: ${symbol}`
        : `Call exited: ${symbol}`;
  const body = evaluation.message;

  const recipients = new Set<string>([call.authorId]);
  for (const f of q.follows(author?.id ?? "")) {
    if (f.mirrorAlerts) recipients.add(f.followerId);
  }

  const data = JSON.stringify({
    callId: call.id,
    tokenSymbol: symbol,
    tokenMint: call.tokenMint,
    priceUsd,
    status: evaluation.status,
  });

  for (const identityId of recipients) {
    cmd.insertNotification.run(
      `ntf_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
      identityId,
      type,
      title,
      body,
      data,
      now,
    );
  }
}

export function wipe(): void {
  db.exec(`
    DELETE FROM packet_claims;
    DELETE FROM packets;
    DELETE FROM call_updates;
    DELETE FROM calls;
    DELETE FROM circle_members;
    DELETE FROM circles;
    DELETE FROM follows;
    DELETE FROM wallets;
    DELETE FROM identities;
    DELETE FROM tokens;
    DELETE FROM circle_invites;
    DELETE FROM circle_join_requests;
    DELETE FROM indexer_state;
    DELETE FROM notifications;
  `);
}

export { toCall, toIdentity, toCircle, toCircleInvite, toCircleJoinRequest, toIndexerState, toNotification, toPacket };
