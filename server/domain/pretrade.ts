import type { Call, SizeBand } from "./types.ts";

/** Large holders buying back their own exit liquidity is the core attack. */
export const EXIT_DELAY_MINUTES = 45;
export const LARGE_HOLDER_BANDS: SizeBand[] = ["large", "whale"];

/** Below this, a $250 order moves the price more than the call is worth. */
export const THIN_LIQUIDITY_USD = 25_000;
export const WARN_LIQUIDITY_USD = 100_000;

export type Severity = "block" | "warn" | "info";

export interface PreTradeWarning {
  severity: Severity;
  text: string;
}

export interface PreTradeCard {
  buyEnabled: boolean;
  blockedReason: string | null;
  /** Minutes until the exit delay clears. 0 when not applicable. */
  delayMinutesRemaining: number;
  callerHolds: boolean;
  callerSizeBand: SizeBand;
  callerExitedAt: number | null;
  callerReducedPct: number;
  liquidityUsd: number;
  estimatedSlippageBps: number;
  warnings: PreTradeWarning[];
}

function minutesBetween(a: number, b: number): number {
  return Math.floor((b - a) / 60_000);
}

/**
 * The deliberately annoying card that sits between a Call and a buy button.
 * Friction here is a feature: it is the only thing standing between a follower
 * and being the exit liquidity.
 */
export function buildPreTradeCard(
  call: Call,
  now: number = Date.now(),
  orderUsd: number = 100,
): PreTradeCard {
  const warnings: PreTradeWarning[] = [];

  const callerExited = call.exitedAt !== null;
  const fullyReduced = !callerExited && call.reducedPct >= 100;
  // A caller who reduced 100% holds nothing, even without a formal exit record.
  const holdsNothing = callerExited || fullyReduced;
  const isLargeHolder = LARGE_HOLDER_BANDS.includes(call.sizeBand);
  const exitedAgoMin = callerExited ? minutesBetween(call.exitedAt!, now) : 0;

  let buyEnabled = true;
  let blockedReason: string | null = null;
  let delayMinutesRemaining = 0;

  if (callerExited) {
    if (isLargeHolder && exitedAgoMin < EXIT_DELAY_MINUTES) {
      delayMinutesRemaining = EXIT_DELAY_MINUTES - exitedAgoMin;
      buyEnabled = false;
      blockedReason = `Caller is a ${call.sizeBand} holder and exited ${exitedAgoMin}m ago. Buying is disabled for ${delayMinutesRemaining}m to stop you becoming the exit liquidity.`;
      warnings.push({ severity: "block", text: blockedReason });
    } else {
      warnings.push({
        severity: "warn",
        text: `Caller exited ${exitedAgoMin}m ago. You would be buying the position they sold.`,
      });
    }
  }

  if (call.reducedPct > 0 && !callerExited) {
    const sev: Severity = call.reducedPct >= 50 ? "warn" : "info";
    warnings.push({
      severity: sev,
      text: fullyReduced
        ? "Caller reduced 100% of this position — they hold nothing. You would be the only one with money at risk here."
        : `Caller reduced ${call.reducedPct}% of this position and has not re-entered.`,
    });
  }

  if (call.status === "invalidated") {
    warnings.push({
      severity: "warn",
      text: "This call hit its invalidation. The call is closed as wrong — buying here is your own thesis, not the caller's.",
    });
  }

  if (call.liquidityUsd < THIN_LIQUIDITY_USD) {
    buyEnabled = false;
    const thin = `Liquidity is $${Math.round(call.liquidityUsd).toLocaleString()} — below the $${THIN_LIQUIDITY_USD.toLocaleString()} floor. An order here moves the price more than the call is worth.`;
    blockedReason ??= thin;
    warnings.push({ severity: "block", text: thin });
  } else if (call.liquidityUsd < WARN_LIQUIDITY_USD) {
    warnings.push({
      severity: "warn",
      text: `Thin book ($${Math.round(call.liquidityUsd).toLocaleString()}). A ${orderUsd} USD order will move the price.`,
    });
  }

  // Rough constant-product style impact: half the size ratio, in bps, floored at 15.
  const impactBps = Math.max(15, Math.round((orderUsd / Math.max(call.liquidityUsd, 1)) * 10_000 * 0.5));

  if (call.paidPromotion) {
    warnings.push({
      severity: "info",
      text: `Paid promotion disclosed: ${call.promotionNote ?? "no note provided"}.`,
    });
  }

  if (!holdsNothing && call.reducedPct === 0) {
    warnings.push({
      severity: "info",
      text: `Caller still holds a ${call.sizeBand} position — disclosure is live, not self-reported after the fact.`,
    });
  }

  return {
    buyEnabled,
    blockedReason,
    delayMinutesRemaining,
    callerHolds: !holdsNothing,
    callerSizeBand: call.sizeBand,
    callerExitedAt: call.exitedAt,
    callerReducedPct: call.reducedPct,
    liquidityUsd: call.liquidityUsd,
    estimatedSlippageBps: impactBps,
    warnings,
  };
}
