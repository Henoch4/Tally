import { Link, useParams } from "react-router-dom";
import { api, timeAgo, usd, useAsync } from "../api.ts";
import { Avatar, CallChart, DeltaBadge, RiskBarProto, TokenBadge } from "../components/TallyUI.tsx";
import { Spinner } from "../components/ui.tsx";

export default function CallDetail() {
  const { id } = useParams();
  const { data, loading, error } = useAsync(() => api.call(id!), [id]);

  if (loading) return <Spinner label="Loading call" />;
  if (error || !data) {
    return (
      <>
        <Link className="back" to="/feed">
          ← Feed
        </Link>
        <div className="alert" role="alert">
          <b>Call not found</b>
          {error ?? "Could not load this call."}
        </div>
      </>
    );
  }

  const { call, author, updates } = data;
  const delta =
    call.entryPriceUsd > 0
      ? ((call.currentPriceUsd - call.entryPriceUsd) / call.entryPriceUsd) * 100
      : 0;
  const targetStr = call.targetPriceUsd ? usd(call.targetPriceUsd) : "Open";
  const targetLabel = call.targetPriceUsd ? `Target ${usd(call.targetPriceUsd)}` : "Target —";

  return (
    <>
      <Link className="back" to="/feed">
        ← Feed
      </Link>

      <div className="tr st" style={{ marginTop: 4 }}>
        <TokenBadge symbol={call.tokenSymbol} mint={call.tokenMint} size={52} />
        <div>
          <h1 className="pt" style={{ margin: 0, fontSize: 28 }}>
            {call.tokenSymbol} to {targetStr}
          </h1>
          <Link to={`/u/${author.handle}`} className="mu" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Avatar handle={author.handle} src={author.avatarUrl ?? null} size={20} /> @{author.handle} · {timeAgo(call.entryAt)}
          </Link>
        </div>
      </div>

      <div className="card st" style={{ marginTop: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "end" }}>
          <div className="big" style={{ fontSize: 44 }}>
            {delta >= 0 ? "+" : "−"}
            {Math.abs(delta).toFixed(1)}%
          </div>
          <DeltaBadge pl={delta} />
        </div>
        <div style={{ marginTop: 6 }}>
          <CallChart
            id={call.id}
            symbol={call.tokenSymbol}
            plPct={delta}
            targetLabel={targetLabel}
            width={380}
            height={220}
            scrubbable
          />
        </div>
        <RiskBarProto
          entry={call.entryPriceUsd}
          current={call.currentPriceUsd}
          stop={call.invalidationPriceUsd}
          target={call.targetPriceUsd}
        />
      </div>

      <p className="th st" style={{ fontSize: 22 }}>
        {call.thesis}
      </p>
      <div className="tags st">
        <span>{call.horizon}</span>
        <span>Invalid: {usd(call.invalidationPriceUsd)}</span>
        <span>{call.sizeBand} of book</span>
      </div>

      <div className="alert st" role="status">
        <b>Invalidation armed</b>
        If it closes below {usd(call.invalidationPriceUsd)}, an exit notice posts automatically. It can’t be deleted.
      </div>

      <h2 className="h st" style={{ marginTop: 22 }}>
        Call trail
      </h2>
      <ol className="trail st">
        <li>
          <b>Posted at {usd(call.entryPriceUsd)}</b>
          <small>
            {timeAgo(call.entryAt)} · size {call.sizeBand}
          </small>
        </li>
        {call.targetPriceUsd && (
          <li className="t">
            <b>Target {usd(call.targetPriceUsd)}</b>
            <small>Set at posting</small>
          </li>
        )}
        <li className="x">
          <b>Invalidation: {usd(call.invalidationPriceUsd)}</b>
          <small>Required</small>
        </li>
        {updates.map((u) => (
          <li key={u.id} className={u.kind === "invalidation" ? "x" : u.kind === "target" ? "t" : ""}>
            <b>{u.message}</b>
            <small>
              {timeAgo(u.createdAt)}
              {u.priceAt != null ? ` · ${usd(u.priceAt)}` : ""}
            </small>
          </li>
        ))}
      </ol>
    </>
  );
}
