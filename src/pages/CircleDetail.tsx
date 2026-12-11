import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, useAsync } from "../api.ts";
import { useApp } from "../App.tsx";
import CallCard from "../components/CallCard.tsx";
import { Avatar, BottomSheet } from "../components/TallyUI.tsx";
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
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { data, loading, error, reload } = useAsync(() => api.circle(slug!), [slug]);
  const { authenticated, openWallet, reloadBoot } = useApp();

  // A link like /c/solana-desk?invite=SOLA-ABC… is how someone is handed a seat.
  const [code, setCode] = useState(params.get("invite") ?? "");
  const [joinNote, setJoinNote] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [inviteSheet, setInviteSheet] = useState(false);
  const [created, setCreated] = useState<{ code: string; expiresAt: number; maxUses: number } | null>(null);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);

  const invited = Boolean(params.get("invite"));

  useEffect(() => {
    setCode(params.get("invite") ?? "");
  }, [params]);

  const inviteLink = useMemo(() => {
    // A localhost link is useless to whoever you send it to.
    const origin =
      typeof window === "undefined"
        ? "https://tally-social.vercel.app"
        : window.location.origin.includes("localhost")
          ? "https://tally-social.vercel.app"
          : window.location.origin;
    return `${origin}/c/${slug}?invite=${encodeURIComponent(created?.code ?? "")}`;
  }, [slug, created?.code]);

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
  const full = members.length >= circle.memberCap;

  async function join() {
    if (!authenticated) {
      openWallet();
      return;
    }
    setJoining(true);
    setJoinError(null);
    setJoinNote(null);
    try {
      const res = await api.joinCircle(slug!, code.trim() || undefined);
      setJoinNote(res.note ?? (res.joined ? "You're in." : "Request sent."));
      if (res.joined) {
        // Drop the code from the URL so a refresh does not replay it and the
        // seat link does not linger in the address bar.
        setParams(new URLSearchParams(), { replace: true });
        navigate(`/c/${slug}`, { replace: true });
        reloadBoot();
        reload();
      }
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : "Could not join");
    } finally {
      setJoining(false);
    }
  }

  async function createInvite() {
    setCreating(true);
    setJoinError(null);
    try {
      const res = await api.createInvite(slug!);
      setCreated({ code: res.code, expiresAt: res.expiresAt, maxUses: res.maxUses });
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : "Could not create an invite");
    } finally {
      setCreating(false);
    }
  }

  async function copy(value: string, which: "code" | "link") {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(which);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      setJoinError("Copy failed — long-press the code to copy it.");
    }
  }

  async function share() {
    const text = `Join ${circle.name} on Tally`;
    if (navigator.share) {
      try {
        await navigator.share({ title: text, text, url: inviteLink });
        return;
      } catch {
        // Fall through to copying.
      }
    }
    await copy(inviteLink, "link");
  }

  return (
    <>
      <Link className="back" to="/circles">
        ← Circles
      </Link>

      {invited && !isMember && (
        <div className="card st" style={{ borderColor: "var(--color-lm)" }}>
          <p className="lbl" style={{ margin: 0 }}>
            Invitation
          </p>
          <h2 className="pt" style={{ margin: "6px 0 4px", fontSize: 20 }}>
            You've been invited to {circle.name}
          </h2>
          <p className="mu" style={{ marginTop: 0 }}>
            Codes are single use and expire, so this one is yours.
          </p>
          <div
            className="code"
            onClick={() => copy(code, "code")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                copy(code, "code");
              }
            }}
            role="button"
            tabIndex={0}
            aria-label={`Invite code ${code}, tap to copy`}
          >
            {code || "No code in this link"}
          </div>
          <button
            type="button"
            className="btn pu pr"
            style={{ width: "100%", marginTop: 12 }}
            disabled={joining || !code}
            onClick={join}
          >
            {joining ? "Joining…" : `Join ${circle.name}`}
          </button>
          {joinNote && <p className="mu" style={{ marginBottom: 0 }}>{joinNote}</p>}
          {joinError && (
            <p className="l" style={{ marginBottom: 0 }}>
              {joinError}
            </p>
          )}
        </div>
      )}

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
          <span className="pill">
            {members.length}/{circle.memberCap} members
          </span>
          {alpha.length > 0 && (
            <span className="pill" style={{ background: "rgba(198,255,61,.14)", color: "var(--color-lm)" }}>
              Alpha mark
            </span>
          )}
        </div>

        {isMember ? (
          <button
            type="button"
            className="btn pu pr"
            style={{ width: "100%", marginTop: 16 }}
            onClick={() => {
              setInviteSheet(true);
              setJoinError(null);
            }}
          >
            Invite someone
          </button>
        ) : invited ? null : (
          <div style={{ marginTop: 16 }}>
            <input
              className="fld"
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setJoinError(null);
              }}
              placeholder="Invite code (optional)"
              aria-label="Invite code"
              autoCapitalize="characters"
            />
            <button
              type="button"
              className="btn pu pr"
              style={{ width: "100%", marginTop: 10 }}
              disabled={joining || full}
              onClick={join}
            >
              {joining ? "Joining…" : full ? "Circle is full" : code.trim() ? "Join with code" : "Join circle"}
            </button>
            {joinNote && <p className="mu" style={{ marginBottom: 0 }}>{joinNote}</p>}
            {joinError && (
              <p className="l" style={{ marginBottom: 0 }}>
                {joinError}
              </p>
            )}
          </div>
        )}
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

      <BottomSheet open={inviteSheet} onClose={() => setInviteSheet(false)} title={`Invite to ${circle.name}`}>
        <h2 className="pt" style={{ marginTop: 4, fontSize: 22 }}>
          Hand someone a seat
        </h2>
        <p className="mu" style={{ marginTop: 4 }}>
          A code joins {circle.name} directly, even if it is private. Yours is single use and expires, so a
          leaked link cannot be reused.
        </p>

        {!created ? (
          <button
            type="button"
            className="btn pu pr"
            style={{ width: "100%", marginTop: 8 }}
            disabled={creating}
            onClick={createInvite}
          >
            {creating ? "Creating…" : "Create invite link"}
          </button>
        ) : (
          <>
            <p className="lbl" style={{ marginBottom: 6 }}>
              Code
            </p>
            <div
              className="code"
              onClick={() => copy(created.code, "code")}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  copy(created.code, "code");
                }
              }}
              role="button"
              tabIndex={0}
              aria-label={`Invite code ${created.code}, tap to copy`}
            >
              {created.code}
            </div>
            <p className="mu" style={{ fontSize: 12, marginTop: 8 }}>
              {created.maxUses} use{created.maxUses === 1 ? "" : "s"} · expires{" "}
              {new Date(created.expiresAt).toLocaleString(undefined, {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button type="button" className="btn dk pr" style={{ flex: 1 }} onClick={() => copy(inviteLink, "link")}>
                {copied === "link" ? "Copied" : "Copy link"}
              </button>
              <button type="button" className="btn pu pr" style={{ flex: 1 }} onClick={share}>
                Share
              </button>
            </div>
            <p className="mu" style={{ fontSize: 12, marginTop: 10, wordBreak: "break-all" }}>
              {inviteLink}
            </p>
          </>
        )}

        {joinError && (
          <p className="l" style={{ marginTop: 10 }}>
            {joinError}
          </p>
        )}

        <button
          type="button"
          className="btn dk"
          style={{ width: "100%", marginTop: 14 }}
          onClick={() => setInviteSheet(false)}
        >
          Done
        </button>
      </BottomSheet>
    </>
  );
}
