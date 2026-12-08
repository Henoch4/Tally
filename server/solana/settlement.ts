/**
 * Packet claim settlement.
 *
 * Phase 2: claims are no longer simulated. When a claim passes all gates,
 * the server debits the reserve wallet and broadcasts an SPL token transfer
 * to the claimer's linked wallet. The claim record moves through
 * pending → settled|failed, with the transaction signature stored for audit.
 *
 * Trust model: custodial float. The reserve wallet is funded by the operator
 * and holds the token pool for all active packets. Claimers do not need to
 * sign anything — they prove wallet ownership once at link time.
 */
import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createTransferInstruction, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import bs58 from "bs58";
import { db } from "../db.ts";

/** Environment configuration. Defaults to Devnet for safe testing. */
const RPC_URL = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const NETWORK = process.env.SOLANA_NETWORK ?? "devnet";
const RESERVE_SECRET = process.env.TALLY_RESERVE_PRIVATE_KEY;

/**
 * The reserve wallet keypair. Lazily loaded from TALLY_RESERVE_PRIVATE_KEY.
 * If unset, settlement falls back to a "pending" state that requires manual
 * operator intervention — claims are recorded but not paid out.
 */
let reserveKeypair: Keypair | null = null;
function getReserveKeypair(): Keypair | null {
  if (reserveKeypair) return reserveKeypair;
  if (!RESERVE_SECRET) return null;
  try {
    const secret = bs58.decode(RESERVE_SECRET);
    reserveKeypair = (Keypair.fromSecretKey(secret) as unknown) as Keypair;
    return reserveKeypair;
  } catch {
    console.warn("[settlement] TALLY_RESERVE_PRIVATE_KEY is invalid — settlement disabled");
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
 * from the reserve wallet to the claimer's associated token account.
 *
 * Returns the transaction signature on success, or an error string on failure.
 * The caller is responsible for updating the claim record status.
 */
export async function settleClaim({
  toAddress,
  tokenMint,
  amount,
  decimals = 9,
}: {
  toAddress: string;
  tokenMint: string;
  amount: number;
  decimals?: number;
}): Promise<SettlementResult> {
  const reserve = getReserveKeypair();
  if (!reserve) {
    return {
      ok: false,
      txSignature: null,
      error: "Reserve wallet not configured — set TALLY_RESERVE_PRIVATE_KEY",
    };
  }

  const connection = new Connection(RPC_URL, "confirmed");

  try {
    const fromPubkey = reserve.publicKey;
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

    const signature = await sendAndConfirmTransaction(connection, transaction, [reserve], {
      commitment: "confirmed",
    });

    return { ok: true, txSignature: signature, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, txSignature: null, error: message };
  }
}

/**
 * Get the reserve wallet's public address (base58). Returns null if not configured.
 */
export function getReserveAddress(): string | null {
  const reserve = getReserveKeypair();
  return reserve ? reserve.publicKey.toBase58() : null;
}

/**
 * Check the reserve wallet's SPL token balance for a given mint.
 * Returns null if the reserve is not configured or the mint has no balance.
 */
export async function getReserveBalance(tokenMint: string): Promise<number | null> {
  const reserve = getReserveKeypair();
  if (!reserve) return null;

  const connection = new Connection(RPC_URL, "confirmed");
  try {
    const fromPubkey = reserve.publicKey;
    const mintPubkey = new PublicKey(tokenMint);
    const fromAta = getAssociatedTokenAddressSync(mintPubkey, fromPubkey);

    const balance = await connection.getTokenAccountBalance(fromAta);
    return Number(balance.value.uiAmountString) ?? null;
  } catch {
    // Account may not exist yet — treat as zero balance
    return 0;
  }
}
