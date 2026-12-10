import { Link, useParams } from "react-router-dom";
import { api, useAsync } from "../api.ts";
import CallCard from "../components/CallCard.tsx";
import { Avatar } from "../components/TallyUI.tsx";
import { Spinner } from "../components/ui.tsx";

function monogram(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2 && parts[0]?.[0] && parts[1]?.[0]) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export default function CircleDetail() {
  const { slug } = useParams();
  const { data, loading, error } = useAsync(() => api.circle(slug!), [slug]);

  if (loading) return <Spinner label="Loading circle" />;
  if (error || !data) {
    return (
      <>
        <Link className="back" to="/circles">
          ← Circles
        </Link>
        <div className="alert" role="alert">
          <b>Circle not found</b>
          {error ?? "Could not load this circle."}
        </div>
      </>
    );
  }

  const { circle, leaderboard, calls, alpha, isMember, members } = data;

  return (
    <>
      <Link className="back" to="/circles">
        ← Circles
      </Link>

      <div className="card st" style={{ textAlign: "center" }}>
        <span
          className="ic"
          style={{
            display: "inline-grid",
            placeItems: "center",
            width: 84,
            height: 84,
            borderRadius: 28,
            background: "#F5C451",
            color: "#0a0a0a",
            fontWeight: 800,
            fontSize: 30,
          }}
        >
          {monogram(circle.name)}
        </span>
        <h1 className="pt" style={{ margin: "14px 0 4px" }}>
          {circle.name}
        </h1>
        <p className="mu">{circle.description}</p>
        <div style={{ marginTop: 14, display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
          <span className={`pill ${isMember ? "ok" : ""}`}>
            {isMember ? "✓ Joined" : circle.paid ? `Paid · $${circle.priceUsd}/mo` : "Free"}
          </span>
          <span className="pill">{members.length} members</span>
          {alpha.length > 0 && (
            <span className="pill" style={{ background: "rgba(198,255,61,.14)", color: "var(--color-lm)" }}>
              Alpha mark
            </span>
          )}
        </div>
      </div>

      <h2 className="h st">Leaderboard</h2>
      <div className="card st">
        {leaderboard.length === 0 ? (
          <p className="mu">No scored members yet.</p>
        ) : (
          leaderboard.map((r, i) => (
            <Link key={r.identityId} to={`/u/${r.handle}`} className="lb st">
              <span className={`rk ${i < 3 ? `m${i + 1}` : ""}`}>{i + 1}</span>
              <Avatar handle={r.handle} size={44} />
              <div>
                <b>@{r.handle}</b>
                <small className="mu" style={{ display: "block" }}>
                  {r.eligibleCalls} calls
                </small>
              </div>
              <div className="sc">{r.score != null ? Math.round(r.score) : "—"}</div>
            </Link>
          ))
        )}
      </div>

      <h2 className="h st">Circle calls</h2>
      {calls.length > 0 ? (
        calls.map((item) => <CallCard key={item.call.id} item={item} />)
      ) : (
        <p className="mu st">No circle-only calls yet.</p>
      )}
    </>
  );
}
