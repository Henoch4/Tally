/**
 * Non-custodial wallet linking.
 *
 * The server never sees a private key and never signs anything. A user proves
 * ownership of an address by signing a server-issued nonce; we verify the
 * ed25519 signature locally and store only the address.
 */
import bs58 from "bs58";
import nacl from "tweetnacl";
import { db } from "../db.ts";

const NONCE_TTL_MS = 10 * 60_000;

/**
 * Issue a nonce for an address. No identity required yet — the nonce is
 * bound to the address only. The identity is created or resolved at link time.
 */
export function issueNonce(address: string): string {
  const now = Date.now();
  db.run(`DELETE FROM wallet_nonces WHERE expires_at < ?`, [now]);
  const nonce = `tally-${now}-${crypto.randomUUID()}`;
  db.run(
    `INSERT OR REPLACE INTO wallet_nonces (address, nonce, expires_at) VALUES (?, ?, ?)`,
    [address, nonce, now + NONCE_TTL_MS],
  );
  return nonce;
}

export type NonceResult = { ok: true; nonce: string } | { ok: false; reason: string };

export function consumeNonce(address: string): NonceResult {
  const row = db
    .query(`SELECT nonce, expires_at FROM wallet_nonces WHERE address = ?`)
    .get(address) as { nonce: string; expires_at: number } | null;
  if (!row) return { ok: false, reason: "No pending nonce for this address — request one first." };
  if (Date.now() > row.expires_at) {
    db.run(`DELETE FROM wallet_nonces WHERE address = ?`, [address]);
    return { ok: false, reason: "That nonce expired. Request a new one and sign again." };
  }
  db.run(`DELETE FROM wallet_nonces WHERE address = ?`, [address]);
  return { ok: true, nonce: row.nonce };
}

export function isValidAddress(address: string): boolean {
  try {
    const decoded = bs58.decode(address);
    return decoded.length === 32;
  } catch {
    return false;
  }
}

/**
 * Verify that `signature` (base64) over `message` was produced by the private
 * key for `address` (base58 public key). No network, no trust in the client.
 */
export function verifySignature(address: string, message: string, signatureBase64: string): boolean {
  try {
    const publicKey = bs58.decode(address);
    if (publicKey.length !== 32) return false;
    const signature = Uint8Array.from(atob(signatureBase64), (c) => c.charCodeAt(0));
    if (signature.length !== 64) return false;
    const payload = new TextEncoder().encode(message);
    return nacl.sign.detached.verify(payload, signature, publicKey);
  } catch {
    return false;
  }
}
