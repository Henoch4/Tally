import type { Call, CallStatus, Horizon, Visibility } from "./types.ts";

export const MIN_THESIS_CHARS = 80;
export const HORIZONS: Horizon[] = ["scalp", "swing", "long"];
export const VISIBILITIES: Visibility[] = ["public", "circle", "private"];
export const SIZE_BANDS: Call["sizeBand"][] = ["dust", "small", "medium", "large", "whale"];

export interface CallInput {
  tokenMint: string;
  tokenSymbol: string;
  tokenName: string;
  entryPriceUsd: number;
  sizeBand: Call["sizeBand"];
  horizon: Horizon;
  thesis: string;
  invalidationPriceUsd: number;
  targetPriceUsd?: number | null;
  visibility: Visibility;
  circleId?: string | null;
  paidPromotion?: boolean;
  promotionNote?: string | null;
}

export type ValidationResult = { ok: true } | { ok: false; errors: string[] };

/**
 * A Call is not a tweet. Thesis, invalidation and horizon are mandatory, and the
 * invalidation must sit below entry — otherwise it is not an invalidation, it is
 * decoration.
 */
export function validateCallInput(input: CallInput): ValidationResult {
  const errors: string[] = [];

  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(input.tokenMint)) {
    errors.push("token mint is not a valid base58 Solana address");
  }
  if (!(input.entryPriceUsd > 0)) errors.push("entry price must be greater than zero");
  if (!(input.invalidationPriceUsd > 0)) errors.push("invalidation is required");
  if (input.invalidationPriceUsd >= input.entryPriceUsd) {
    errors.push("invalidation must be below entry — a stop above your entry is not a stop");
  }
  if (input.targetPriceUsd != null && input.targetPriceUsd <= input.entryPriceUsd) {
    errors.push("target must be above entry");
  }
  if (input.thesis.trim().length < MIN_THESIS_CHARS) {
    errors.push(`thesis must be at least ${MIN_THESIS_CHARS} characters — a thesis, not a ticker`);
  }
  // Enum fields are validated, not coerced. An unknown size band would otherwise
  // weight as undefined and poison the whole track record with NaN.
  if (!SIZE_BANDS.includes(input.sizeBand)) {
    errors.push(`size band must be one of ${SIZE_BANDS.join(" / ")}`);
  }
  if (!HORIZONS.includes(input.horizon)) {
    errors.push(`horizon must be one of ${HORIZONS.join(" / ")}`);
  }
  if (!VISIBILITIES.includes(input.visibility)) {
    errors.push(`visibility must be one of ${VISIBILITIES.join(" / ")}`);
  }
  if (input.visibility === "circle" && !input.circleId) {
    errors.push("circle-only calls must name a circle");
  }
  if (input.paidPromotion && !input.promotionNote?.trim()) {
    errors.push("paid promotion must be disclosed with a note");
  }

  return errors.length ? { ok: false, errors } : { ok: true };
}

export interface Evaluation {
  status: CallStatus;
  changed: boolean;
  /** Human-readable auto update to append, if the status changed. */
  message: string | null;
  kind: "invalidation" | "target" | null;
}

/**
 * Re-evaluate an open call against a fresh price. Once a call is resolved it
 * stays resolved — a bounce after invalidation does not un-invalidate it.
 */
export function evaluateCall(call: Call, priceUsd: number): Evaluation {
  if (call.status !== "open") {
    return { status: call.status, changed: false, message: null, kind: null };
  }
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) {
    return { status: "open", changed: false, message: null, kind: null };
  }
  if (priceUsd <= call.invalidationPriceUsd) {
    return {
      status: "invalidated",
      changed: true,
      message: `Invalidation hit at $${priceUsd.toPrecision(4)}. This call was wrong; it stays visible.`,
      kind: "invalidation",
    };
  }
  if (call.targetPriceUsd != null && priceUsd >= call.targetPriceUsd) {
    return {
      status: "target",
      changed: true,
      message: `Target reached at $${priceUsd.toPrecision(4)}.`,
      kind: "target",
    };
  }
  return { status: "open", changed: false, message: null, kind: null };
}

export const HORIZON_LABEL: Record<Horizon, string> = {
  scalp: "Scalp",
  swing: "Swing",
  long: "Long term",
};

export const HORIZON_BLURB: Record<Horizon, string> = {
  scalp: "hours to a few days",
  swing: "one to six weeks",
  long: "six months and beyond",
};
