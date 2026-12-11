import { Link } from "react-router-dom";
import type { CallView } from "../api.ts";
import { timeAgo, usd } from "../api.ts";
import { Avatar, CallChart, DeltaBadge, RiskBarProto, TokenBadge } from "./TallyUI.tsx";

export default function CallCard({
  item,
  style,
}: {
  item: CallView;
  showReasons?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const { call, author, circle } = item;
  const delta =
    call.entryPriceUsd > 0
      ? ((call.currentPriceUsd - call.entryPriceUsd) / call.entryPriceUsd) * 100
      : 0;
  const targetLabel = call.targetPriceUsd ? `Target ${usd(call.targetPriceUsd)}` : "Target —";

  return (
    <Link
      className="post st pr"
      to={`/call/${call.id}`}
      style={style}
      aria-label={`Open ${call.tokenSymbol} call by @${author.handle}`}
    >
      <div className="ph">
        <Avatar handle={author.handle} src={author.avatarUrl ?? null} size={40} />
        <div>
          <b>@{author.handle}</b> <span className="mu">posted a call</span>
        </div>
        <span className="mu ago">{timeAgo(call.entryAt)}</span>
      </div>

      <div className="tr">
        <TokenBadge symbol={call.tokenSymbol} mint={call.tokenMint} size={36} />
        <div>
          <b>{call.tokenSymbol}</b>
          <small className="mu">{targetLabel}</small>
        </div>
        <DeltaBadge pl={delta} />
      </div>

      <CallChart
        id={call.id}
        symbol={call.tokenSymbol}
        plPct={delta}
        targetLabel={targetLabel}
        points={item.spark}
        entry={call.entryPriceUsd}
        target={call.targetPriceUsd}
        invalidation={call.invalidationPriceUsd}
      />

      <p className="th">{call.thesis}</p>

      <div className="tags">
        <span>{call.horizon}</span>
        <span>Invalid: {usd(call.invalidationPriceUsd)}</span>
        <span>{call.sizeBand} of book</span>
      </div>

      <RiskBarProto
        entry={call.entryPriceUsd}
        current={call.currentPriceUsd}
        stop={call.invalidationPriceUsd}
        target={call.targetPriceUsd}
      />

      {circle && (
        <div className="ft">
          <span className="stack">
            <Avatar handle={author.handle} src={author.avatarUrl ?? null} size={22} />
            <Avatar handle="ngozi" size={22} />
            <Avatar handle="tobi" size={22} />
          </span>
          <span className="mu">
            In {circle.name} · {call.tokenSymbol}
          </span>
        </div>
      )}

      {item.reasons?.length ? (
        <div className="ft">
          <span className="mu" style={{ fontSize: 11 }}>
            <b style={{ color: "var(--color-ink)" }}>Why this is shown</b> · {item.reasons.slice(0, 3).join(" · ")}
          </span>
        </div>
      ) : null}
    </Link>
  );
}
