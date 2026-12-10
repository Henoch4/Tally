import { Link } from "react-router-dom";
import type { CallView } from "../api.ts";
import { compact, pct, timeAgo, usd } from "../api.ts";
import { Pill, RiskBar, ScoreBadge, StatusPill } from "./ui.tsx";

function stripe(status: CallView["call"]["status"]): string {
  if (status === "invalidated") return "bg-danger";
  if (status === "target") return "bg-accent";
  return "bg-line";
}

export default function CallCard({ item, showReasons = false }: { item: CallView; showReasons?: boolean }) {
  const { call, author, authorRecord, circle, pretrade } = item;
  const delta = ((call.currentPriceUsd - call.entryPriceUsd) / call.entryPriceUsd) * 100;
  const exited = call.exitedAt !== null;
  const blocked = !pretrade.buyEnabled && pretrade.blockedReason;
  const warningCount = pretrade.warnings.filter((w) => w.severity !== "info").length;

  return (
    <article className="row-hover relative overflow-hidden rounded-xl border border-line bg-surface">
      <div className={`absolute inset-y-0 left-0 w-[2px] ${stripe(call.status)}`} />

      {/* Header carries identity links; the body below is a single anchor. Nested
          anchors are invalid HTML and fragment the card's hit area. */}
      <div className="flex items-start justify-between gap-3 px-4 pb-0 pt-3.5 pl-5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <StatusPill status={call.status} />
          {call.paidPromotion && <Pill tone="warn">PAID</Pill>}
          {call.visibility === "circle" && <Pill>CIRCLE</Pill>}
        </div>
        <div className="shrink-0">
          <ScoreBadge record={authorRecord} />
        </div>
      </div>

      <Link
        to={`/call/${call.id}`}
        className="block px-4 pb-3.5 pt-2 pl-5 focus-ring focus-visible:outline-offset-[-2px]"
        aria-label={`Open the ${call.tokenSymbol} call by ${author.handle}`}
      >
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="num text-[15px] font-semibold text-ink">{call.tokenSymbol}</span>
          <span className="truncate text-[12.5px] text-muted">{call.tokenName}</span>
          <span className="text-faint">·</span>
          <span className="text-[12px] text-muted">
            {call.sizeBand} · {call.horizon} · {timeAgo(call.entryAt)}
          </span>
        </div>

        <p className="mt-2 line-clamp-3 text-[13px] leading-relaxed text-ink/90">{call.thesis}</p>

        <div className="mt-3 flex items-center gap-5">
          <div className="flex-1">
            <RiskBar
              entry={call.entryPriceUsd}
              current={call.currentPriceUsd}
              stop={call.invalidationPriceUsd}
              target={call.targetPriceUsd}
            />
          </div>
          <div className="flex shrink-0 items-baseline gap-4 text-[11.5px]">
            <span className="text-muted">
              entry <span className="num text-ink">{usd(call.entryPriceUsd)}</span>
            </span>
            <span className="text-muted">
              now{" "}
              <span className={`num ${delta >= 0 ? "text-accent" : "text-danger"}`}>
                {usd(call.currentPriceUsd)} ({pct(delta)})
              </span>
            </span>
            <span className="hidden text-muted md:inline">
              liq <span className="num text-ink">{compact(call.liquidityUsd)}</span>
            </span>
          </div>
        </div>

        {(exited || blocked || call.reducedPct > 0) && (
          <div className="mt-3 space-y-1.5">
            {blocked && (
              <div className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/[0.07] px-2.5 py-1.5">
                <span className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-danger" />
                <span className="text-[11.5px] leading-snug text-danger">
                  Buying disabled — {pretrade.blockedReason}
                </span>
              </div>
            )}
            {exited && (
              <div className="flex items-start gap-2 rounded-lg border border-warn/25 bg-warn/[0.07] px-2.5 py-1.5">
                <span className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-warn" />
                <span className="text-[11.5px] leading-snug text-warn">
                  Caller exited {timeAgo(call.exitedAt!)}.
                </span>
              </div>
            )}
            {!exited && call.reducedPct > 0 && (
              <div className="flex items-start gap-2 rounded-lg border border-warn/25 bg-warn/[0.07] px-2.5 py-1.5">
                <span className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-warn" />
                <span className="text-[11.5px] leading-snug text-warn">
                  Caller reduced {call.reducedPct}% and has not re-entered.
                </span>
              </div>
            )}
          </div>
        )}
      </Link>

      <div className="flex items-center justify-between gap-3 border-t border-line-soft px-4 py-2 pl-5">
        {showReasons && item.reasons?.length ? (
          <details className="group min-w-0">
            <summary className="cursor-pointer list-none text-[11.5px] text-muted hover:text-ink focus-ring">
              why this is here{" "}
              <span className="inline-block transition-transform group-open:rotate-180">▾</span>
            </summary>
            <ul className="mt-1.5 space-y-0.5 pb-1">
              {item.reasons.map((r) => (
                <li key={r} className="text-[11.5px] leading-snug text-muted">
                  · {r}
                </li>
              ))}
            </ul>
          </details>
        ) : warningCount > 0 ? (
          <Link
            to={`/call/${call.id}`}
            className="text-[11px] text-warn hover:text-warn/80 focus-ring"
            aria-label={`View ${warningCount} disclosure${warningCount === 1 ? "" : "s"} for this call`}
          >
            {warningCount} disclosure{warningCount === 1 ? "" : "s"} →
          </Link>
        ) : (
          <span className="text-[11px] text-muted" />
        )}

        <div className="flex shrink-0 items-center gap-2.5 text-[11px]">
          <Link to={`/u/${author.handle}`} className="text-muted hover:text-ink focus-ring">
            @{author.handle}
            {author.verified && <span className="ml-0.5 text-accent">✓</span>}
          </Link>
          {circle && (
            <Link to={`/c/${circle.slug}`} className="text-muted hover:text-ink focus-ring">
              {circle.name}
            </Link>
          )}
          <Link to={`/call/${call.id}`} className="text-muted hover:text-accent focus-ring">
            open call →
          </Link>
        </div>
      </div>
    </article>
  );
}
