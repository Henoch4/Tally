import type { ReactNode } from "react";
import type { CallStatus, Record as TrackRecord } from "../api.ts";

const TONES = {
  accent: "text-accent bg-accent/10 border-accent/25",
  warn: "text-warn bg-warn/10 border-warn/25",
  danger: "text-danger bg-danger/10 border-danger/25",
  neutral: "text-muted bg-white/[0.03] border-line",
} as const;

export type Tone = keyof typeof TONES;

export function Pill({
  children,
  tone = "neutral",
  className = "",
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 min-h-[44px] text-[11px] font-medium leading-5 tracking-wide ${TONES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function StatusPill({ status }: { status: CallStatus }) {
  if (status === "target") return <Pill tone="accent">TARGET HIT</Pill>;
  if (status === "invalidated") return <Pill tone="danger">INVALIDATED</Pill>;
  if (status === "closed") return <Pill tone="neutral">CLOSED</Pill>;
  return <Pill tone="neutral">OPEN</Pill>;
}

/** One place decides what a score looks like. Three copies of these thresholds
 *  had drifted apart, which made the same number read differently per page. */
export function scoreTone(score: number): Tone {
  if (score >= 62) return "accent";
  if (score >= 45) return "neutral";
  return "danger";
}

export function ScoreBadge({ record, compact = false }: { record: TrackRecord; compact?: boolean }) {
  if (!record.sampleSufficient || record.score === null) {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-line bg-white/[0.02] px-1.5 py-0.5 text-[10px] font-medium text-muted">
        UNPROVEN
      </span>
    );
  }
  const score = record.score;
  const tone = scoreTone(score);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-[10px] font-medium ${TONES[tone]}`}
      title={`${record.eligibleCalls} eligible calls`}
    >
      <span className="num text-[11px] font-semibold">{score.toFixed(0)}</span>
      {!compact && <span className="opacity-70">/100</span>}
      <span className="num opacity-60" aria-label={`${record.eligibleCalls} eligible calls`}>
        · {record.eligibleCalls}
      </span>
    </span>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "accent" | "danger" | "warn";
}) {
  const color =
    tone === "accent" ? "text-accent" : tone === "danger" ? "text-danger" : tone === "warn" ? "text-warn" : "text-ink";
  return (
    <div className="min-w-0">
      <div className="text-[9px] font-medium uppercase tracking-[0.09em] text-faint">{label}</div>
      <div className={`num mt-1 text-[15px] font-semibold leading-none ${color}`}>{value}</div>
      {sub && <div className="mt-1 truncate text-[11px] text-faint">{sub}</div>}
    </div>
  );
}

export function SectionTitle({
  children,
  right,
  hint,
  className = "",
  style,
}: {
  children: ReactNode;
  right?: ReactNode;
  hint?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div className={`mb-3 flex items-baseline justify-between gap-4 ${className}`} style={style}>
      <div>
        <h2 className="text-[13px] font-semibold uppercase tracking-[0.1em] text-muted">{children}</h2>
        {hint && <p className="mt-1 text-[12px] text-faint">{hint}</p>}
      </div>
      {right}
    </div>
  );
}

export function Card({ children, className = "", style }: { children: ReactNode; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={`rounded-xl border border-line bg-surface ${className}`} style={style}>{children}</div>
  );
}

export function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-xl border border-dashed border-line px-6 py-14 text-center">
      <div className="text-[14px] font-medium text-ink">{title}</div>
      <p className="mx-auto mt-2 max-w-sm text-[12.5px] leading-relaxed text-faint">{body}</p>
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-2.5 py-10 text-[12px] text-muted">
      <span className="h-3 w-3 animate-spin rounded-full border border-line border-t-accent" aria-hidden="true" />
      {label}
    </div>
  );
}

/** Distance from current price to invalidation and target, as a single bar. */
export function RiskBar({
  entry,
  current,
  stop,
  target,
  showCaption = false,
}: {
  entry: number;
  current: number;
  stop: number;
  target: number | null;
  showCaption?: boolean;
}) {
  const lo = Math.min(stop, entry, current);
  const hi = Math.max(target ?? entry * 1.3, entry, current);
  const span = hi - lo || 1;
  const at = (v: number) => `${Math.min(100, Math.max(0, ((v - lo) / span) * 100))}%`;
  const invalidated = current <= stop;
  const summary = `entry $${entry}, now $${current}, invalidation $${stop}${target != null ? `, target $${target}` : ""}`;

  return (
    <>
      <div
        className="relative h-2.5 w-full overflow-hidden rounded-full bg-line-soft"
        role="img"
        aria-label={summary}
        title={summary}
      >
      <div
        className={`absolute inset-y-0 left-0 ${invalidated ? "bg-danger/30" : "bg-accent/20"}`}
        style={{ width: at(current) }}
      />
      <div className="absolute inset-y-0 w-px bg-danger" style={{ left: at(stop) }} />
      <div className="absolute inset-y-0 w-px bg-ink/40" style={{ left: at(entry) }} />
      {target != null && <div className="absolute inset-y-0 w-px bg-accent" style={{ left: at(target) }} />}
      <div
        className={`absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink ring-2 ${
          invalidated ? "ring-danger" : "ring-accent"
        }`}
        style={{ left: at(current) }}
        />
      </div>
      {showCaption && (
        <div className="mt-1.5 flex flex-wrap gap-x-3 text-[10px] text-faint" aria-hidden="true">
          <span>
            <span className="text-danger">stop</span> ${stop.toPrecision(4)}
          </span>
          <span>
            <span className="text-muted">entry</span> ${entry.toPrecision(4)}
          </span>
          <span>
            <span className="text-ink">now</span> ${current.toPrecision(4)}
          </span>
          {target != null && (
            <span>
              <span className="text-accent">target</span> ${target.toPrecision(4)}
            </span>
          )}
        </div>
      )}
    </>
  );
}
