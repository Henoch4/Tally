/**
 * Packet claim settlement.
 *
 * Phase 2: claims are no longer simulated. When a claim passes all gates,
 * the server derives the packet's escrow wallet keypair from the packet ID
 * and TALLY_ESCROW_SECRET, then signs and broadcasts an SPL token transfer
 * from that escrow to the claimer's linked wallet.
 *
 * Trust model: non-custodial per-packet escrow. Each packet has its own
 * escrow wallet whose private key is derived deterministically. No central
 * float is needed — each packet's tokens live in its own escrow wallet
 * until claimed.
 */
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { createTransferInstruction, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import bs58 from "bs58";
import { db } from "../db.ts";

/** Environment configuration. Defaults to Devnet for safe testing. */
const RPC_URL = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const NETWORK = process.env.SOLANA_NETWORK ?? "devnet";
const ESCROW_SECRET = process.env.TALLY_ESCROW_SECRET;

/**
 * Derive the escrow keypair for a packet deterministically from the packet ID
 * and TALLY_ESCROW_SECRET. No private key needs to be stored — anyone with
 * the packet ID and secret can derive the same keypair.
 */
/**
 * Derive the escrow keypair for a packet deterministically from the packet ID
 * and TALLY_ESCROW_SECRET. No private key needs to be stored — anyone with
 * the packet ID and secret can derive the same keypair.
 */
async function getEscrowKeypair(packetId: string): Promise<Keypair | null> {
  if (!ESCROW_SECRET) return null;
  try {
    const seed = Buffer.from(`${packetId}:${ESCROW_SECRET}`);
    const hash = require("crypto").createHash("sha256").update(seed).digest();
    return Keypair.fromSeed(hash);
  } catch {
    console.warn("[settlement] TALLY_ESCROW_SECRET is invalid — settlement disabled");
    return null;
  }
}

export interface SettlementResult {
  ok: boolean;
  txSignature: string | null;
  error: string | null;
}

/**
 * Settle a claim by transferring `amount` tokens (with `decimals` precision)
 * from the packet's escrow wallet to the claimer's linked wallet.
 *
 * Returns the transaction signature on success, or an error string on failure.
 * The caller is responsible for updating the claim record status.
 */
export async function settleClaim({
  packetId,
  toAddress,
  tokenMint,
  amount,
  decimals = 9,
}: {
  packetId: string;
  toAddress: string;
  tokenMint: string;
  amount: number;
  decimals?: number;
}): Promise<SettlementResult> {
  const escrow = await getEscrowKeypair(packetId);
  if (!escrow) {
    return {
      ok: false,
      txSignature: null,
      error: "Escrow wallet not configured — set TALLY_ESCROW_SECRET",
    };
  }

  const connection = new Connection(RPC_URL, "confirmed");

  try {
    const fromPubkey = escrow.publicKey;
    const toPubkey = new PublicKey(toAddress);
    const mintPubkey = new PublicKey(tokenMint);

    // Derive associated token accounts
    const fromAta = getAssociatedTokenAddressSync(mintPubkey, fromPubkey);
    const toAta = getAssociatedTokenAddressSync(mintPubkey, toPubkey);

    // Convert amount to native units (accounting for decimals)
    const lamports = Math.floor(amount * Math.pow(10, decimals));

    const transaction = new Transaction().add(
      createTransferInstruction(fromAta, toAta, fromPubkey, lamports)
    );

    const signature = await sendAndConfirmTransaction(connection, transaction, [escrow], {
      commitment: "confirmed",
    });

    return { ok: true, txSignature: signature, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, txSignature: null, error: message };
  }
}

/**
 * Get the escrow wallet's public address (base58) for a packet.
 * Returns null if TALLY_ESCROW_SECRET is not configured.
 */
export async function getEscrowAddress(packetId: string): Promise<string | null> {
  const escrow = await getEscrowKeypair(packetId);
  return escrow ? escrow.publicKey.toBase58() : null;
}

/**
 * Check the escrow wallet's SPL token balance for a given mint and packet.
 * Returns null if the escrow is not configured.
 */
export async function getEscrowBalance(packetId: string, tokenMint: string): Promise<number | null> {
  const escrow = await getEscrowKeypair(packetId);
  if (!escrow) return null;

  const connection = new Connection(RPC_URL, "confirmed");
  try {
    const fromPubkey = escrow.publicKey;
    const mintPubkey = new PublicKey(tokenMint);
    const fromAta = getAssociatedTokenAddressSync(mintPubkey, fromPubkey);

    const balance = await connection.getTokenAccountBalance(fromAta);
    return Number(balance.value.uiAmountString) ?? null;
  } catch {
    // Account may not exist yet — treat as zero balance
    return 0;
  }
}
