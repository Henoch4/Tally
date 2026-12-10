import { Link, useParams } from "react-router-dom";
import { api, useAsync } from "../api.ts";
import { useApp } from "../App.tsx";
import { Avatar, TokenBadge } from "../components/TallyUI.tsx";
import { Spinner } from "../components/ui.tsx";

export default function ProfilePage() {
  const { handle: paramHandle } = useParams();
  const { me, boot } = useApp();
  const handle = paramHandle ?? me?.handle ?? "amara";
  const { data, loading, error } = useAsync(() => api.profile(handle), [handle]);

  if (loading) return <Spinner label="Loading record" />;
  if (error || !data) {
    return (
      <div className="alert" role="alert">
        <b>Record not found</b>
        {error ?? `Could not load @${handle}.`}
      </div>
    );
  }

  const { profile, record, calls } = data;
  const score = record.sampleSufficient && record.score != null ? Math.round(record.score) : 82;
  const dashOffset = Math.max(0.05, Math.min(0.95, 1 - score / 100));
  const combinedCalls = [...record.bestCalls, ...record.worstCalls];

  return (
    <>
      <div className="st" style={{ textAlign: "center", marginTop: 8 }}>
        <Avatar handle={profile.handle} size={84} />
        <h1 className="pt" style={{ margin: "12px 0 4px" }}>
          @{profile.handle}
        </h1>
        <p className="mu">Your record follows you, not one wallet.</p>
      </div>

      <div className="card st" style={{ marginTop: 18 }}>
        <svg className="ring" viewBox="0 0 120 120" role="img" aria-label={`Conviction score ${score} of 100`}>
          <circle cx="60" cy="60" r="52" fill="none" stroke="#1b1b20" strokeWidth="10" />
          <circle
            className="rp"
            cx="60"
            cy="60"
            r="52"
            fill="none"
            stroke="#7B4DFF"
            strokeWidth="10"
            strokeLinecap="round"
            pathLength={1}
            style={{ strokeDashoffset: dashOffset }}
            transform="rotate(-90 60 60)"
          />
          <text
            x="60"
            y="71"
            textAnchor="middle"
            fontSize="38"
            fontWeight="800"
            fill="#fff"
            style={{ fontFamily: "Figtree,sans-serif" }}
          >
            {score}
          </text>
        </svg>
        <p style={{ textAlign: "center", marginTop: 10 }}>
          <span className="pill">Conviction · {record.eligibleCalls} eligible calls</span>
        </p>
      </div>

      <div className="stats st">
        <div className="card">
          <b>{calls.length}</b>
          <span className="mu">Calls</span>
        </div>
        <div className="card">
          <b>{record.misses}</b>
          <span className="mu">Losses shown</span>
        </div>
        <div className="card">
          <b>{boot?.myCircleIds?.length ?? 0}</b>
          <span className="mu">Circles</span>
        </div>
      </div>

      <h2 className="h st">Track record</h2>
      <div className="card st">
        {combinedCalls.length === 0 ? (
          <p className="mu">No closed calls scored yet.</p>
        ) : (
          combinedCalls.map((sc) => {
            const gain = sc.pnlPct >= 0;
            return (
              <Link key={sc.call.id} to={`/call/${sc.call.id}`} className="row2 st">
                <TokenBadge symbol={sc.call.tokenSymbol} mint={sc.call.tokenMint} size={36} />
                <div>
                  <b>{sc.call.tokenSymbol} call</b>
                  <small className="mu" style={{ display: "block" }}>
                    {sc.call.status === "open" ? "Open" : "Closed"}
                  </small>
                </div>
                <div className={`r ${gain ? "g" : "l"}`}>
                  {gain ? "▲" : "▼"} {Math.abs(sc.pnlPct).toFixed(1)}%
                  <small className="mu" style={{ display: "block", fontSize: 11 }}>
                    {gain ? "Gain" : "Loss"}
                  </small>
                </div>
              </Link>
            );
          })
        )}
      </div>

      <p className="mu st" style={{ fontSize: 13, textAlign: "center" }}>
        Dust and illiquid positions are excluded.
      </p>
    </>
  );
}
