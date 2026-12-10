import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, pct, timeAgo, usd, useAsync, type ScoredCall } from "../api.ts";
import { useApp } from "../App.tsx";
import CallCard from "../components/CallCard.tsx";
import { Card, Empty, Pill, scoreTone, SectionTitle, Spinner, Stat } from "../components/ui.tsx";

export default function ProfilePage() {
  const { handle } = useParams();
  const { data, loading, error, reload } = useAsync(() => api.profile(handle!), [handle]);
  const { me } = useApp();
  const [following, setFollowing] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [followError, setFollowError] = useState<string | null>(null);

  if (loading) return <Spinner label="Loading record" />;
  if (error || !data) {
    return <div className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-[12.5px] text-danger">{error}</div>;
  }

  const { profile, record, calls, isSelf } = data;
  const isFollowing = following ?? data.isFollowing;

  const toggle = async () => {
    setBusy(true);
    setFollowError(null);
    try {
      const res = await api.follow(profile.handle, !isFollowing);
      setFollowing(res.following);
      reload();
    } catch (err) {
      // A silently reverted button looks like the click did nothing.
      setFollowError(err instanceof Error ? err.message : "could not update the follow");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1080px]">
      <header className="border-b border-line pb-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[20px] font-semibold tracking-[-0.015em] text-ink">@{profile.handle}</h1>
              {profile.verified && <Pill tone="accent">VERIFIED</Pill>}
              {isSelf && <Pill>SELF</Pill>}
            </div>
            <p className="mt-1 text-[13px] text-muted">{profile.displayName}</p>
            <p className="mt-2 max-w-xl text-[12.5px] leading-relaxed text-muted">{profile.bio}</p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-faint">
              <span>joined {timeAgo(profile.createdAt)}</span>
              <span>{profile.followers} followers</span>
              {profile.socialHandle && <span>{profile.socialHandle}</span>}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-right">
              <div className="text-[10px] uppercase tracking-[0.08em] text-faint">Track record</div>
              <div className="mt-0.5 flex items-baseline justify-end gap-1">
                {record.sampleSufficient && record.score != null ? (
                  <>
                    <span
                      className={`num text-[22px] font-semibold leading-none ${
                        scoreTone(record.score) === "accent"
                          ? "text-accent"
                          : scoreTone(record.score) === "danger"
                            ? "text-danger"
                            : "text-ink"
                      }`}
                    >
                      {record.score.toFixed(0)}
                    </span>
                    <span className="text-[11px] text-muted">/100</span>
                  </>
                ) : (
                  <span className="text-[12px] text-muted">
                    unproven · {record.eligibleCalls}/{5} calls
                  </span>
                )}
              </div>
            </div>
            {!isSelf && (
              <button
                onClick={toggle}
                disabled={busy}
                className={`rounded-lg px-3.5 py-2 text-[12.5px] font-medium transition-colors focus-ring ${
                  isFollowing
                    ? "border border-line bg-raised text-muted hover:text-ink"
                    : "bg-ink text-black hover:bg-white"
                }`}
              >
                {isFollowing ? "Unfollow" : "Follow"}
              </button>
            )}
          </div>
        </div>
        {followError && (
          <p aria-live="polite" className="mt-2 text-[11.5px] text-danger">
            {followError}
          </p>
        )}
        {!isSelf && me?.handle && (
          <p className="mt-2 text-[11px] text-muted">
            Following sends mirror alerts — not auto-copy. Nothing executes without your approval.
          </p>
        )}
      </header>

      <section className="grid gap-4 border-b border-line py-5 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Hit rate" value={record.hitRate == null ? "—" : `${(record.hitRate * 100).toFixed(0)}%`} sub={`${record.hits}W / ${record.misses}L`} />
        <Stat label="Avg win" value={record.avgWinPct == null ? "—" : pct(record.avgWinPct, 1)} tone="accent" />
        <Stat label="Avg loss" value={record.avgLossPct == null ? "—" : pct(-record.avgLossPct, 1)} tone="danger" />
        <Stat label="Max drawdown" value={`${record.maxDrawdownPct.toFixed(1)}%`} tone="danger" />
        <Stat
          label="Median hold"
          value={
            record.medianHoldHours == null
              ? "—"
              : record.medianHoldHours > 48
                ? `${(record.medianHoldHours / 24).toFixed(0)}d`
                : `${record.medianHoldHours.toFixed(0)}h`
          }
        />
        <Stat label="Scored calls" value={record.eligibleCalls} sub={record.sampleSufficient ? "sample met" : "below floor"} />
      </section>

      {/* The excluded counts are shown, not hidden — otherwise the filters look like convenient omissions. */}
      <p className="border-b border-line py-2.5 text-[12px] leading-relaxed text-muted">
        Excluded from this record:{" "}
        <span className="num text-ink">{record.excluded?.dust ?? 0}</span> dust,{" "}
        <span className="num text-ink">{record.excluded?.illiquid ?? 0}</span> illiquid-token,{" "}
        <span className="num text-ink">{record.excluded?.open ?? 0}</span> open. Dust and illiquid positions never
        count — that is the anti-wash-trading floor, and it applies to everyone equally.
      </p>

      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <SectionTitle>Best and worst calls</SectionTitle>
          <div className="grid gap-3 sm:grid-cols-2">
            <ExtremeList title="Best" calls={record.bestCalls} tone="accent" />
            <ExtremeList title="Worst" calls={record.worstCalls} tone="danger" />
          </div>

          <div className="mt-6">
            <SectionTitle>Calls</SectionTitle>
            <div className="space-y-3">
              {calls.length === 0 && (
                <Empty
                  title="No calls yet"
                  body={`@${profile.handle} has not posted a call. A record needs something to score.`}
                />
              )}
              {calls.map((item) => (
                <CallCard key={item.call.id} item={item} />
              ))}
            </div>
          </div>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <Card className="overflow-hidden">
            <div className="border-b border-line-soft px-3.5 py-2.5 text-[10px] font-medium uppercase tracking-[0.09em] text-faint">
              Linked wallets
            </div>
            <div className="divide-y divide-line-soft">
              {profile.wallets.length === 0 && (
                <p className="px-3.5 py-3 text-[11.5px] text-faint">No wallets linked.</p>
              )}
              {profile.wallets.map((w) => (
                <div key={w.address} className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="num truncate text-[11.5px] text-ink">{w.address}</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-[10px] text-faint">
                      {w.isPrimary && <span>primary</span>}
                      <span className={w.verified ? "text-accent" : "text-warn"}>
                        {w.verified ? "signature verified" : "not verified"}
                      </span>
                      {w.outflowFlagged && (
                        <span
                          className="text-danger"
                          title="Funds were observed moving from this linked wallet to an unlinked wallet — a possible sybil signal."
                        >
                          outflow flagged
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <p className="border-t border-line-soft px-3.5 py-2.5 text-[10.5px] leading-relaxed text-faint">
              Addresses are masked for everyone but the owner. Identity is bound to the person, not the
              wallet, so abandoning a bad wallet resets nothing.
            </p>
          </Card>

          <Card className="p-3.5">
            <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-faint">How the score is built</div>
            <ul className="mt-2 space-y-1.5 text-[11.5px] leading-relaxed text-muted">
              <li>· conviction-weighted: a whale-sized call counts 4× a small one</li>
              <li>· 45-day time decay on realised outcomes</li>
              <li>· losses weighted identically to wins</li>
              <li>· no badge below {5} scored calls</li>
            </ul>
            <p className="mt-2 border-t border-line-soft pt-2 text-[10.5px] leading-relaxed text-faint">
              Score is a logistically squashed weighted PnL, centred on 50. It is intentionally not a
              “win rate badge” — a 30% hit rate with 4:1 payoff outscores 80% with 0.3:1.
            </p>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function ExtremeList({ title, calls, tone }: { title: string; calls: ScoredCall[]; tone: "accent" | "danger" }) {
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line-soft px-3 py-2 text-[10px] font-medium uppercase tracking-[0.09em] text-faint">
        {title}
      </div>
      <div className="divide-y divide-line-soft">
        {calls.length === 0 && <p className="px-3 py-3 text-[11.5px] text-faint">Nothing scored yet.</p>}
        {calls.map(({ call, pnlPct }) => (
          <Link
            key={call.id}
            to={`/call/${call.id}`}
            className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-white/[0.025]"
          >
            <div className="min-w-0">
              <div className="num text-[12px] font-medium text-ink">{call.tokenSymbol}</div>
              <div className="truncate text-[10.5px] text-faint">
                {call.sizeBand} · {timeAgo(call.entryAt)} · entry {usd(call.entryPriceUsd)}
              </div>
            </div>
            <span className={`num shrink-0 text-[12px] ${tone === "accent" ? "text-accent" : "text-danger"}`}>
              {pct(pnlPct, 1)}
            </span>
          </Link>
        ))}
      </div>
    </Card>
  );
}
