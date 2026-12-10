import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, pct, useAsync } from "../api.ts";
import CallCard from "../components/CallCard.tsx";
import { Card, Empty, Pill, ScoreBadge, scoreTone, SectionTitle, Spinner, Stat } from "../components/ui.tsx";

export default function CircleDetail() {
  const { slug } = useParams();
  const { data, loading, error, reload } = useAsync(() => api.circle(slug!), [slug]);
  const [joining, setJoining] = useState(false);
  const [joinNote, setJoinNote] = useState<string | null>(null);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutSignature, setCheckoutSignature] = useState("");
  const [walletAddress, setWalletAddress] = useState("");
  const checkoutDialogRef = useRef<HTMLDivElement | null>(null);

  // Checkout dialog: trap focus, close on Escape, restore focus on unmount.
  useEffect(() => {
    if (!checkoutOpen) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const dialog = checkoutDialogRef.current;
    const focusable = () =>
      dialog
        ? Array.from(
            dialog.querySelectorAll<HTMLElement>(
              'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          )
        : [];
    focusable()[0]?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCheckoutOpen(false);
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [checkoutOpen]);

  if (loading) return <Spinner label="Loading circle" />;
  if (error || !data) {
    return <div className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-[12.5px] text-danger">{error}</div>;
  }

  const { circle, members, calls, alpha, leaderboard, record, isMember } = data;

  const join = async () => {
    if (circle.paid) {
      setCheckoutOpen(true);
      return;
    }
    setJoining(true);
    setJoinNote(null);
    try {
      const res = await api.joinCircle(circle.slug);
      if (res.joined) reload();
      else setJoinNote(res.note ?? "This circle cannot be joined directly.");
    } catch (err) {
      setJoinNote(err instanceof Error ? err.message : "could not join");
    } finally {
      setJoining(false);
    }
  };

  const confirmCheckout = async () => {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(walletAddress.trim())) {
      setCheckoutError("Enter a valid base58 Solana wallet address (32-44 characters).");
      return;
    }
    if (!checkoutSignature.trim()) {
      setCheckoutError("Paste the wallet signature to confirm.");
      return;
    }
    setCheckoutLoading(true);
    setCheckoutError(null);
    try {
      const checkout = await api.checkoutCircle(circle.slug);
      const confirmed = await api.confirmCircleCheckout(circle.slug, checkout.id, checkoutSignature);
      if (confirmed.joined) {
        reload();
        setCheckoutOpen(false);
      } else {
        setCheckoutError(confirmed.note ?? "Checkout failed.");
      }
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : "Checkout failed.");
    } finally {
      setCheckoutLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1080px]">
      <Link to="/circles" className="text-[11.5px] text-muted hover:text-ink">
        ← circles
      </Link>

      <header className="mt-3 border-b border-line pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 text-[22px] font-semibold tracking-[-0.015em] text-ink">{circle.name}</h1>
          {circle.paid && <Pill tone="warn">PAID ${circle.priceUsd}/MO</Pill>}
          {isMember ? <Pill tone="accent">MEMBER</Pill> : <Pill>NOT A MEMBER</Pill>}
          <ScoreBadge record={record} />
          {!isMember && (
            <button
              onClick={join}
              disabled={joining}
              className="ml-auto rounded-lg bg-ink px-3 py-1.5 text-[12.5px] font-medium text-black transition-colors hover:bg-white focus-ring disabled:opacity-60"
            >
              {joining ? "Joining…" : circle.paid ? `Subscribe $${circle.priceUsd}/mo` : "Join circle"}
            </button>
          )}
        </div>
        {joinNote && (
          <p aria-live="polite" className="mt-2 text-[11.5px] leading-snug text-warn">
            {joinNote}
          </p>
        )}
        <p className="mt-1.5 max-w-2xl text-[12.5px] leading-relaxed text-muted">{circle.description}</p>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[11.5px] text-muted">
          <span>
            <span className="num text-ink">{members.length}</span> / {circle.memberCap} members
          </span>
          <span>
            <span className="num text-ink">{record.eligibleCalls}</span> scored calls
          </span>
          <span>
            hit rate <span className="num text-ink">{record.hitRate == null ? "—" : `${(record.hitRate * 100).toFixed(0)}%`}</span>
          </span>
        </div>
      </header>

      {alpha.length > 0 && (
        <div className="mt-4 rounded-xl border border-line bg-surface px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-muted" />
            <span className="text-[11px] font-medium uppercase tracking-[0.09em] text-muted">
              Circle Alpha · signal, not endorsement
            </span>
          </div>
          {alpha.map((signal) => (
            <div key={`${signal.tokenMint}:${signal.circleId ?? ""}`} className="mt-2">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="num text-[14px] font-semibold text-ink">{signal.tokenSymbol}</span>
                <span className="text-[12px] text-muted">
                  {signal.memberCount} distinct members called it inside {signal.windowHours}h
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1">
                {signal.members.map((m) => (
                  <Link key={m.identityId} to={`/u/${m.handle}`} className="text-[11.5px] text-muted hover:text-ink">
                    @{m.handle}
                  </Link>
                ))}
              </div>
            </div>
          ))}
          <p className="mt-1.5 text-[11px] text-muted">
            One call per member counts. Repeated posts from a single person cannot manufacture consensus.
          </p>
        </div>
      )}

      <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_276px]">
        <div className="min-w-0 space-y-3">
          <SectionTitle>Circle feed</SectionTitle>
          {calls.length === 0 && (
            <Empty title="Quiet in here" body="No calls have been posted to this circle yet." />
          )}
          {calls.map((item) => (
            <CallCard key={item.call.id} item={item} />
          ))}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <Card className="overflow-hidden">
            <div className="border-b border-line-soft px-3.5 py-2.5 text-[10px] font-medium uppercase tracking-[0.09em] text-faint">
              Internal leaderboard
            </div>
            <div className="divide-y divide-line-soft">
              {leaderboard.map((m, i) => (
                <Link
                  key={m.identityId}
                  to={`/u/${m.handle}`}
                  className="flex items-center gap-2.5 px-3.5 py-2.5 hover:bg-white/[0.025]"
                >
                  <span className="num w-4 text-[11px] text-faint">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[12.5px] text-ink">@{m.handle}</span>
                      {m.role !== "member" && <span className="text-[9.5px] uppercase tracking-wide text-faint">{m.role}</span>}
                    </div>
                    <div className="text-[10.5px] text-muted">
                      {m.sampleSufficient ? `${m.eligibleCalls} scored · ${((m.hitRate ?? 0) * 100).toFixed(0)}% hit` : "unproven"}
                    </div>
                  </div>
                  <span
                    className={`num text-[12px] ${
                      m.score == null
                        ? "text-muted"
                        : scoreTone(m.score) === "accent"
                          ? "text-accent"
                          : scoreTone(m.score) === "danger"
                            ? "text-danger"
                            : "text-ink"
                    }`}
                  >
                    {m.score == null ? "—" : m.score.toFixed(0)}
                  </span>
                </Link>
              ))}
            </div>
          </Card>

          <Card className="p-3.5">
            <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-faint">Circle record</div>
            <div className="mt-2.5 grid grid-cols-2 gap-3">
              <Stat
                label="Hit rate"
                value={record.hitRate == null ? "—" : `${(record.hitRate * 100).toFixed(0)}%`}
                sub={`${record.hits}W / ${record.misses}L`}
              />
              <Stat label="Drawdown" value={`${record.maxDrawdownPct.toFixed(0)}%`} tone="danger" />
              <Stat label="Avg win" value={record.avgWinPct == null ? "—" : pct(record.avgWinPct, 0)} tone="accent" />
              <Stat label="Avg loss" value={record.avgLossPct == null ? "—" : pct(-record.avgLossPct, 0)} tone="danger" />
            </div>
          </Card>
        </aside>
      </div>

      {/* Checkout dialog */}
      {checkoutOpen && circle.paid && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setCheckoutOpen(false)} />
          <div
            ref={checkoutDialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={`Join ${circle.name}`}
            className="relative w-full max-w-md p-6 rounded-xl bg-surface border border-line mx-4"
          >
            <div className="flex items-start justify-between mb-6">
              <h2 className="text-[16px] font-semibold text-ink">Join {circle.name}</h2>
              <button
                onClick={() => setCheckoutOpen(false)}
                className="rounded-md p-1.5 text-muted hover:bg-surface hover:text-ink"
              >
                <span className="sr-only">Close</span>
                <span className="w-5 h-5 text-muted" aria-hidden="true">✕</span>
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <div className="space-y-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-[14px] font-semibold text-ink">Circle price</span>
                  <span className="num text-[14px] font-semibold text-accent">{circle.priceUsd}</span>
                </div>
                <p className="text-[11px] text-muted">
                  Claim fees are paid from your linked wallet. Connect a wallet first.
                </p>
              </div>
              {checkoutError && (
                <p aria-live="polite" className="text-[11px] text-danger">
                  {checkoutError}
                </p>
              )}
              <div className="space-y-2">
                <label htmlFor="checkout-wallet-address" className="block text-[11px] font-medium text-ink mb-1.5">
                  Wallet address
                </label>
                <input
                  id="checkout-wallet-address"
                  type="text"
                  value={walletAddress}
                  onChange={(e) => setWalletAddress(e.target.value)}
                  placeholder="Your wallet address"
                  className="rounded-md border border-line bg-raised px-2.5 py-1.5 text-[12px] text-ink focus-ring"
                />
              </div>
              <div className="space-y-2">
                <label htmlFor="checkout-signature" className="block text-[11px] font-medium text-ink mb-1.5">
                  Signature
                </label>
                <input
                  id="checkout-signature"
                  type="text"
                  value={checkoutSignature}
                  onChange={(e) => setCheckoutSignature(e.target.value)}
                  placeholder="Wallet signature"
                  className="rounded-md border border-line bg-raised px-2.5 py-1.5 text-[12px] text-ink focus-ring"
                />
              </div>
              <button
                onClick={confirmCheckout}
                disabled={checkoutLoading}
                className="w-full rounded-lg bg-ink px-3 py-2 text-[12.5px] font-medium text-black transition-colors hover:bg-white focus-ring disabled:opacity-60"
              >
                {checkoutLoading ? "Claiming…" : "Join Circle"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
