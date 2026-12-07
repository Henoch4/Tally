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
  const blocking = pretrade.warnings.filter((w) => w.severity === "block");
  const warningCount = pretrade.warnings.filter((w) => w.severity !== "info").length;

  return (
    <article className="row-hover relative overflow-hidden rounded-xl border border-line bg-surface">
      <div className={`absolute inset-y-0 left-0 w-[2px] ${stripe(call.status)}`} />

      <Link to={`/call/${call.id}`} className="block px-4 py-3.5 pl-5 focus-ring">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <StatusPill status={call.status} />
            {call.paidPromotion && <Pill tone="warn">PAID</Pill>}
            {call.visibility === "circle" && <Pill>CIRCLE</Pill>}
          </div>
          <div className="shrink-0">
            <ScoreBadge record={authorRecord} />
          </div>
        </div>

        <div className="mt-2 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="num text-[15px] font-semibold text-ink">{call.tokenSymbol}</span>
          <span className="truncate text-[12.5px] text-faint">{call.tokenName}</span>
          <span className="text-faint">·</span>
          <Link
            to={`/u/${author.handle}`}
            className="text-[12.5px] text-muted hover:text-ink"
            onClick={(e) => e.stopPropagation()}
          >
            @{author.handle}
            {author.verified && <span className="ml-1 text-accent">✓</span>}
          </Link>
          <span className="text-faint">·</span>
          <span className="text-[12px] text-faint">
            {call.sizeBand} · {call.horizon} · {timeAgo(call.entryAt)}
          </span>
          {circle && (
            <>
              <span className="text-faint">·</span>
              <Link
                to={`/c/${circle.slug}`}
                className="text-[12px] text-faint hover:text-muted"
                onClick={(e) => e.stopPropagation()}
              >
                {circle.name}
              </Link>
            </>
          )}
        </div>

        <p className="mt-2 line-clamp-3 text-[13px] leading-relaxed text-muted">{call.thesis}</p>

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
            <span className="text-faint">
              entry <span className="num text-muted">{usd(call.entryPriceUsd)}</span>
            </span>
            <span className="text-faint">
              now{" "}
              <span className={`num ${delta >= 0 ? "text-accent" : "text-danger"}`}>
                {usd(call.currentPriceUsd)} ({pct(delta)})
              </span>
            </span>
            <span className="hidden text-faint sm:inline">
              liq <span className="num text-muted">{compact(call.liquidityUsd)}</span>
            </span>
          </div>
        </div>

        {(exited || call.reducedPct > 0 || blocking.length > 0) && (
          <div className="mt-3 space-y-1.5">
            {exited && (
              <div className="flex items-start gap-2 rounded-lg border border-warn/25 bg-warn/[0.07] px-2.5 py-1.5">
                <span className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-warn" />
                <span className="text-[11.5px] leading-snug text-warn">
                  Caller exited {timeAgo(call.exitedAt!)}. This notice cannot be turned off.
                </span>
              </div>
            )}
            {!exited && call.reducedPct > 0 && (
              <div className="flex items-start gap-2 rounded-lg border border-line bg-white/[0.02] px-2.5 py-1.5">
                <span className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-muted" />
                <span className="text-[11.5px] leading-snug text-muted">
                  Caller reduced {call.reducedPct}% and has not re-entered.
                </span>
              </div>
            )}
          </div>
        )}
      </Link>

      <div className="flex items-center justify-between border-t border-line-soft px-4 py-2 pl-5">
        {showReasons && item.reasons?.length ? (
          <details className="group">
            <summary className="cursor-pointer list-none text-[11px] text-faint hover:text-muted">
              why this is here <span className="opacity-60">▾</span>
            </summary>
            <ul className="mt-1.5 space-y-0.5 pb-1">
              {item.reasons.map((r) => (
                <li key={r} className="text-[11px] leading-snug text-faint">
                  · {r}
                </li>
              ))}
            </ul>
          </details>
        ) : (
          <span className="text-[11px] text-faint">
            {warningCount > 0 ? `${warningCount} disclosure${warningCount === 1 ? "" : "s"}` : ""}
          </span>
        )}
        <Link to={`/call/${call.id}`} className="text-[11px] text-muted hover:text-accent">
          open call →
        </Link>
      </div>
    </article>
  );
}
