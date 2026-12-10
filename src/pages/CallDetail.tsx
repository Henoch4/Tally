import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, compact, pct, timeAgo, usd, useAsync } from "../api.ts";
import { Card, Pill, RiskBar, ScoreBadge, Spinner, Stat, StatusPill } from "../components/ui.tsx";

const KIND_LABEL: Record<string, string> = {
  invalidation: "Invalidation",
  target: "Target",
  reduced: "Reduced",
  exited: "Exit",
  "price-check": "Price check",
  "thesis-update": "Call opened",
};

const ORDER_SIZES = [10, 25, 100, 250];

export default function CallDetail() {
  const { id } = useParams();
  const { data, loading, error } = useAsync(() => api.call(id!), [id]);

  if (loading) return <Spinner label="Loading call" />;
  if (error || !data) {
    return (
      <div className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-[12.5px] text-danger">
        {error ?? "not found"}
      </div>
    );
  }

  const { call, author, authorRecord, circle, pretrade, updates } = data;
  const delta = ((call.currentPriceUsd - call.entryPriceUsd) / call.entryPriceUsd) * 100;
  const distanceToStop = ((call.invalidationPriceUsd - call.currentPriceUsd) / call.currentPriceUsd) * 100;

  return (
    <div className="mx-auto max-w-[1080px]">
      <Link to="/" className="text-[11.5px] text-faint hover:text-muted">
        ← feed
      </Link>

      <div className="mt-3 grid gap-6 lg:grid-cols-[minmax(0,1fr)_312px]">
        <div className="min-w-0">
          <header className="border-b border-line pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={call.status} />
              {call.paidPromotion && <Pill tone="warn">PAID PROMOTION</Pill>}
              <Pill>{call.visibility === "circle" ? "CIRCLE ONLY" : call.visibility.toUpperCase()}</Pill>
              <span className="text-[11.5px] text-faint">{timeAgo(call.entryAt)}</span>
            </div>

            <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="num text-[26px] font-semibold tracking-[-0.02em] text-ink">{call.tokenSymbol}</h1>
              <span className="text-[13px] text-muted">{call.tokenName}</span>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px]">
              <Link to={`/u/${author.handle}`} className="text-muted hover:text-ink">
                @{author.handle}
                {author.verified && <span className="ml-1 text-accent">✓</span>}
              </Link>
              <ScoreBadge record={authorRecord} />
              {circle && (
                <>
                  <span className="text-faint">in</span>
                  <Link to={`/c/${circle.slug}`} className="text-muted hover:text-ink">
                    {circle.name}
                  </Link>
                </>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Entry" value={usd(call.entryPriceUsd)} sub={timeAgo(call.entryAt)} />
              <Stat
                label="Now"
                value={usd(call.currentPriceUsd)}
                sub={pct(delta)}
                tone={delta >= 0 ? "accent" : "danger"}
              />
              <Stat label="Invalidation" value={usd(call.invalidationPriceUsd)} sub={`${distanceToStop.toFixed(1)}% away`} tone={call.currentPriceUsd <= call.invalidationPriceUsd * 1.1 ? "danger" : undefined} />
              <Stat label="Target" value={call.targetPriceUsd ? usd(call.targetPriceUsd) : "—"} sub={call.horizon} />
            </div>

            <div className="mt-4">
              <RiskBar
                entry={call.entryPriceUsd}
                current={call.currentPriceUsd}
                stop={call.invalidationPriceUsd}
                target={call.targetPriceUsd}
              />
              <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-[10px] text-faint">
                <span>
                  <span className="text-danger">stop</span> {usd(call.invalidationPriceUsd)}
                </span>
                <span>entry {usd(call.entryPriceUsd)}</span>
                <span>
                  <span className="text-ink">now</span> {usd(call.currentPriceUsd)}
                </span>
                <span>{call.targetPriceUsd ? `target ${usd(call.targetPriceUsd)}` : "no target"}</span>
              </div>
            </div>
          </header>

          <section className="border-b border-line py-5">
            <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-faint">Thesis</div>
            <p className="mt-2 text-[14.5px] leading-[1.75] text-ink/90">{call.thesis}</p>
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-[11.5px] text-faint">
              <span>
                size band <span className="text-muted">{call.sizeBand}</span>
              </span>
              <span>
                horizon <span className="text-muted">{call.horizon}</span>
              </span>
              <span>
                liquidity <span className="num text-muted">{compact(call.liquidityUsd)}</span>
              </span>
              <span>
                mint <span className="num text-muted">{call.tokenMint.slice(0, 4)}…{call.tokenMint.slice(-4)}</span>
              </span>
            </div>
            {call.paidPromotion && (
              <p className="mt-3 rounded-lg border border-warn/25 bg-warn/[0.06] px-3 py-2 text-[12px] text-warn">
                Paid promotion, tagged at post time: {call.promotionNote}
              </p>
            )}
          </section>

          <section className="py-5">
            <div className="flex items-baseline justify-between">
              <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-faint">Call trail</div>
              <span className="text-[10.5px] text-faint">auto-posted · cannot be deleted</span>
            </div>
            <p className="mt-1.5 text-[10px] text-faint">
              <span className="text-danger">●</span> invalidation · <span className="text-accent">●</span> target ·{" "}
              <span className="text-warn">●</span> exit/reduced · <span className="text-muted">●</span> update
            </p>
            <ol className="mt-3 space-y-0">
              {updates.map((u, i) => {
                const tone =
                  u.kind === "invalidation"
                    ? "bg-danger"
                    : u.kind === "target"
                      ? "bg-accent"
                      : u.kind === "exited" || u.kind === "reduced"
                        ? "bg-warn"
                        : "bg-line";
                return (
                  <li key={u.id} className="relative flex gap-3 pb-4 pl-1">
                    <span className="relative flex w-3 shrink-0 justify-center">
                      <span className={`mt-1.5 h-1.5 w-1.5 rounded-full ${tone}`} />
                      {i < updates.length - 1 && <span className="absolute top-3 h-full w-px bg-line" />}
                    </span>
                    <div className="min-w-0 pb-0.5">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="text-[11.5px] font-medium text-ink">{KIND_LABEL[u.kind] ?? u.kind}</span>
                        <span className="text-[10.5px] text-faint">{timeAgo(u.createdAt)}</span>
                        {u.priceAt != null && <span className="num text-[10.5px] text-faint">@ {usd(u.priceAt)}</span>}
                      </div>
                      <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{u.message}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>

        <aside className="min-w-0 space-y-4 lg:sticky lg:top-6 lg:self-start">
          <PreTradePanel call={call} pretrade={pretrade} />

          <Card className="p-3.5">
            <div className="flex items-baseline justify-between">
              <span className="text-[10px] font-medium uppercase tracking-[0.09em] text-faint">Caller record</span>
              <ScoreBadge record={authorRecord} />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Stat
                label="Hit rate"
                value={authorRecord.hitRate == null ? "—" : `${(authorRecord.hitRate * 100).toFixed(0)}%`}
                sub={`${authorRecord.hits}W / ${authorRecord.misses}L`}
              />
              <Stat
                label="Avg win"
                value={authorRecord.avgWinPct == null ? "—" : pct(authorRecord.avgWinPct, 0)}
                tone="accent"
                sub={authorRecord.avgLossPct == null ? "" : `avg loss ${authorRecord.avgLossPct.toFixed(0)}%`}
              />
              <Stat label="Max drawdown" value={`${authorRecord.maxDrawdownPct.toFixed(0)}%`} tone="danger" />
              <Stat
                label="Median hold"
                value={
                  authorRecord.medianHoldHours == null
                    ? "—"
                    : authorRecord.medianHoldHours > 48
                      ? `${(authorRecord.medianHoldHours / 24).toFixed(0)}d`
                      : `${authorRecord.medianHoldHours.toFixed(0)}h`
                }
              />
            </div>
            <Link
              to={`/u/${author.handle}`}
              className="mt-3 block border-t border-line-soft pt-2.5 text-[11.5px] text-muted hover:text-ink"
            >
              Full record, including the worst calls →
            </Link>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function PreTradePanel({ call, pretrade }: { call: any; pretrade: any }) {
  const [size, setSize] = useState(25);
  const [quote, setQuote] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const check = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await api.quote(call.id, size);
      setQuote(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "quote failed");
    } finally {
      setBusy(false);
    }
  };

  const blocks = pretrade.warnings.filter((w: any) => w.severity === "block");
  const warns = pretrade.warnings.filter((w: any) => w.severity === "warn");
  const infos = pretrade.warnings.filter((w: any) => w.severity === "info");

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line-soft px-3.5 py-2.5">
        <span className="text-[10px] font-medium uppercase tracking-[0.09em] text-faint">Before you buy</span>
      </div>

      <div className="space-y-2 px-3.5 py-3">
        <Row label="Caller holds" value={pretrade.callerHolds ? `Yes — ${pretrade.callerSizeBand}` : "No — exited"} />
        <Row label="Reduced" value={pretrade.callerReducedPct > 0 ? `${pretrade.callerReducedPct}%` : "None"} />
        <Row label="Liquidity" value={compact(pretrade.liquidityUsd)} />
        <Row label="Est. slippage" value={`${pretrade.estimatedSlippageBps} bps`} />
      </div>

      {[...blocks, ...warns, ...infos].length > 0 && (
        <div className="space-y-1.5 border-t border-line-soft px-3.5 py-3">
          {[...blocks, ...warns, ...infos].map((w: any, i: number) => (
            <div
              key={i}
              className={`flex items-start gap-2 rounded-lg border px-2.5 py-1.5 ${
                w.severity === "block"
                  ? "border-danger/30 bg-danger/[0.07]"
                  : w.severity === "warn"
                    ? "border-warn/25 bg-warn/[0.06]"
                    : "border-line bg-white/[0.02]"
              }`}
            >
              <span
                className={`mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full ${
                  w.severity === "block" ? "bg-danger" : w.severity === "warn" ? "bg-warn" : "bg-faint"
                }`}
              />
              <span
                className={`text-[11.5px] leading-snug ${
                  w.severity === "block" ? "text-danger" : w.severity === "warn" ? "text-warn" : "text-muted"
                }`}
              >
                {w.text}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="border-t border-line-soft px-3.5 py-3">
        <div className="flex items-center gap-1.5">
          {ORDER_SIZES.map((s) => (
            <button
              key={s}
              onClick={() => {
                setSize(s);
                setQuote(null);
              }}
              className={`num flex-1 rounded-md border px-1 py-1 text-[11.5px] transition-colors ${
                size === s ? "border-accent/40 bg-accent/10 text-accent" : "border-line text-muted hover:text-ink"
              }`}
            >
              ${s}
            </button>
          ))}
        </div>

        <button
          disabled={!pretrade.buyEnabled || busy}
          onClick={check}
          className={`mt-2.5 w-full rounded-lg px-3 py-2 text-[12.5px] font-medium transition-colors focus-ring ${
            pretrade.buyEnabled
              ? "bg-accent text-black hover:bg-accent/90"
              : "cursor-not-allowed border border-line bg-raised text-faint"
          }`}
        >
          {busy ? "Checking route…" : pretrade.buyEnabled ? `Check trade · $${size}` : "Buying disabled"}
        </button>

        {!pretrade.buyEnabled && pretrade.delayMinutesRemaining > 0 && (
          <p className="mt-2 text-[11px] leading-snug text-warn">
            Clears in {pretrade.delayMinutesRemaining} minutes. The delay exists so a whale exit is not
            immediately converted into your entry.
          </p>
        )}

        {quote && (
          <div className="mt-3 rounded-lg border border-line bg-raised p-2.5">
            {quote.available ? (
              <>
                <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-faint">Jupiter route</div>
                <div className="mt-1.5 space-y-1 text-[11.5px]">
                  <Row label="Spend" value={`${quote.amountSol.toFixed(4)} SOL`} />
                  <Row
                    label="You receive"
                    value={`≈ ${(quote.usd / call.currentPriceUsd).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${call.tokenSymbol}`}
                  />
                  <Row label="Price impact" value={quote.quote?.priceImpactPct ?? "—"} />
                  <Row label="Route" value={quote.quote?.routeLabel ?? "—"} />
                </div>
              </>
            ) : (
              <p className="text-[11.5px] leading-snug text-warn">{quote.reason}</p>
            )}

            <a
              href={quote.deeplink}
              target="_blank"
              rel="noreferrer"
              className="mt-2.5 block rounded-md border border-line bg-surface px-2.5 py-1.5 text-center text-[11.5px] text-ink hover:border-accent/40 hover:text-accent"
            >
              Open in wallet ↗
            </a>
            <p className="mt-2 text-[10px] leading-relaxed text-faint">
              Tally hands the swap to Jupiter and your wallet. It does not sign, hold keys, or broadcast.
            </p>
          </div>
        )}
        {err && <p className="mt-2 text-[11px] text-danger">{err}</p>}
      </div>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-[11.5px] text-faint">{label}</span>
      <span className="num text-[11.5px] text-ink">{value}</span>
    </div>
  );
}
