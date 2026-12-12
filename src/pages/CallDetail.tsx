import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, timeAgo, usd, useAsync } from "../api.ts";
import { Avatar, CallChart, BottomSheet, DeltaBadge, RiskBarProto, TokenBadge } from "../components/TallyUI.tsx";
import { Spinner } from "../components/ui.tsx";

/* ---------------------------- real price chart ---------------------------- */

const DETAIL_TIMEFRAMES = [
  { key: "1D", tf: "minute" as const, limit: 96 },
  { key: "1W", tf: "hour" as const, limit: 168 },
  { key: "1M", tf: "hour" as const, limit: 720 },
  { key: "ALL", tf: "day" as const, limit: 365 },
];

function CandlesChart({
  mint,
  symbol,
  plPct,
  targetLabel,
  entry,
  target,
  invalidation,
  onMarkTap,
}: {
  mint: string;
  symbol: string;
  plPct: number;
  targetLabel: string;
  entry: number;
  target: number | null;
  invalidation: number;
  onMarkTap?: (idx: number, price: number, pct: number) => void;
}) {
  const [frame, setFrame] = useState(DETAIL_TIMEFRAMES[1]!);
  const [retry, setRetry] = useState(0);
  const { data, loading } = useAsync(
    () => api.candles(mint, frame.tf, frame.limit),
    [mint, frame.key, retry],
  );

  // The candle API throttles hard, so an empty series is usually "try again in
  // a moment", not "this token has no prices". Retry a few times before saying
  // so, otherwise the chart looks broken for no reason.
  useEffect(() => {
    if (loading || !data?.degraded || retry >= 4) return;
    const wait = 6_000 * (retry + 1);
    const timer = setTimeout(() => setRetry((n) => n + 1), wait);
    return () => clearTimeout(timer);
  }, [data, loading, retry]);

  const candles = data?.candles ?? [];
  const points = candles.map((c) => c.c);
  const stamp = (t: number) =>
    frame.tf === "day"
      ? new Date(t * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" })
      : new Date(t * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

  // Four evenly spaced ticks, like the reference: start, thirds, end.
  const ticks = candles.length
    ? [0, 1, 2, 3].map((i) => candles[Math.floor(((candles.length - 1) * i) / 3)]!).map((c) => stamp(c.t))
    : [];

  return (
    <>
      <div style={{ marginTop: 6, opacity: loading && !candles.length ? 0.5 : 1 }}>
        <CallChart
          id={`${mint}-${frame.key}`}
          symbol={symbol}
          plPct={plPct}
          targetLabel={targetLabel}
          width={380}
          height={220}
          scrubbable
          points={points}
          entry={entry}
          target={target}
          invalidation={invalidation}
          onMarkTap={onMarkTap}
        />
      </div>

      {ticks.length > 0 && (
        <div
          className="mu"
          style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginTop: 2 }}
        >
          {ticks.map((label, i) => (
            <span key={i}>{label}</span>
          ))}
        </div>
      )}

      <div style={{ display: "flex", gap: 6, marginTop: 12, flexWrap: "wrap" }}>
        {DETAIL_TIMEFRAMES.map((f) => (
          <button
            key={f.key}
            type="button"
            className="chip"
            aria-pressed={frame.key === f.key}
            onClick={() => setFrame(f)}
            style={{ minHeight: 36 }}
          >
            {f.key}
          </button>
        ))}
      </div>

      {data && (
        <p className="mu" style={{ fontSize: 11, marginTop: 8 }}>
          {data.pool
            ? `Real ${data.pool.symbol || symbol} candles · ${data.pool.dex} pool${
                data.pool.liquidityUsd > 0
                  ? `, $${Math.round(data.pool.liquidityUsd).toLocaleString()} liquidity`
                  : ""
              }`
            : "No liquid pool found for this mint."}
        </p>
      )}
    </>
  );
}

export default function CallDetail() {
  const { id } = useParams();
  const { data, loading, error, reload } = useAsync(() => api.call(id!), [id]);

  /* ---------------------------- live chat state ---------------------------- */

  const [chatOpen, setChatOpen] = useState(false);
  const [chatMark, setChatMark] = useState<{ idx: number; price: number; pct: number } | null>(
    null,
  );
  const [chatInput, setChatInput] = useState("");
  const [posting, setPosting] = useState(false);

  /* ---------------------------- buy state ---------------------------- */

  const [buyOpen, setBuyOpen] = useState(false);
  const [buyAmount, setBuyAmount] = useState("25");
  const [buyQuote, setBuyQuote] = useState<{ deeplink: string | null; solPrice: number; usd: number; amountSol: number; error: string | null } | null>(
    null,
  );
  const [buying, setBuying] = useState(false);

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

  // Chat messages are the call updates of kind "chat", newest last.
  const chatMsgs = updates.filter((u) => u.kind === "chat");

  const handleMarkTap = (idx: number, price: number, pct: number) => {
    setChatMark({ idx, price, pct });
    setChatOpen(true);
  };

  const postChatMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || posting) return;
    setPosting(true);
    try {
      await api.postCallMessage(call.id, {
        message: text,
        priceAt: chatMark?.price,
        kind: "chat",
      });
      setChatInput("");
      setChatMark(null);
      reload();
    } catch (err) {
      // Surface the error inline instead of a toast.
      setChatInput(text);
    } finally {
      setPosting(false);
    }
  };

  const getQuote = async () => {
    const usd = Number(buyAmount);
    if (!usd || usd < 1 || usd > 1000) {
      setBuyQuote({ deeplink: null, solPrice: 0, usd: 0, amountSol: 0, error: "Amount must be between $1 and $1,000" });
      return;
    }
    setBuying(true);
    setBuyQuote(null);
    try {
      const res: any = await api.quote(call.id, usd);
      setBuyQuote({
        deeplink: res.deeplink ?? null,
        solPrice: res.solPrice ?? 0,
        usd,
        amountSol: res.amountSol ?? 0,
        error: res.error ?? null,
      });
    } catch (err) {
      setBuyQuote({ deeplink: null, solPrice: 0, usd: 0, amountSol: 0, error: err instanceof Error ? err.message : "Quote failed" });
    } finally {
      setBuying(false);
    }
  };

  const reportBuy = async () => {
    const usd = Number(buyAmount);
    if (!usd || usd <= 0) return;
    setBuying(true);
    try {
      await api.buy(call.id, usd);
      setBuyOpen(false);
      setBuyQuote(null);
      reload();
    } catch (err) {
      setBuyQuote({ deeplink: null, solPrice: 0, usd: 0, amountSol: 0, error: err instanceof Error ? err.message : "Buy report failed" });
    } finally {
      setBuying(false);
    }
  };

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

      <div style={{ marginTop: 10, display: "flex", gap: 8, justifyContent: "center" }}>
        <button
          type="button"
          className="btn btn-accent btn-lg"
          onClick={() => {
            setBuyAmount("25");
            setBuyOpen(true);
          }}
        >
          Buy {call.tokenSymbol}
        </button>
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
          <CandlesChart
            mint={call.tokenMint}
            symbol={call.tokenSymbol}
            plPct={delta}
            targetLabel={targetLabel}
            entry={call.entryPriceUsd}
            target={call.targetPriceUsd}
            invalidation={call.invalidationPriceUsd}
            onMarkTap={handleMarkTap}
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
          <li key={u.id} className={u.kind === "invalidation" ? "x" : u.kind === "target" ? "t" : u.kind === "buy" ? "b" : ""}>
            <b>{u.message}</b>
            <small>
              {timeAgo(u.createdAt)}
              {u.priceAt != null ? ` · ${usd(u.priceAt)}` : ""}
            </small>
          </li>
        ))}
      </ol>

      {/* Live chat sheet, opened by tapping a chart mark. */}
      <BottomSheet
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        title="Live chat"
      >
        {chatMark && (
          <div style={{ padding: "0 16px 12px", borderBottom: "1px solid var(--color-ln)", marginBottom: 12 }}>
            <p className="lbl" style={{ margin: 0 }}>Discussing this mark</p>
            <p className="mu" style={{ margin: "2px 0 0" }}>
              {usd(chatMark.price)}{" · "}
              {chatMark.pct >= 0 ? "+" : "−"}{Math.abs(chatMark.pct).toFixed(1)}% from entry
            </p>
          </div>
        )}
        <div style={{ height: 160, overflowY: "auto", marginBottom: 12, padding: "0 16px" }}>
          {chatMsgs.length === 0 ? (
            <p className="mu" style={{ textAlign: "center", padding: "30px 0" }}>
              No messages yet — say something.
            </p>
          ) : (
            chatMsgs.map((m) => (
              <div key={m.id} style={{ marginBottom: 10 }}>
                <div style={{ fontSize: 11, marginBottom: 2 }}>
                  <span className="mu">{timeAgo(m.createdAt)}</span>{" "}
                  {m.priceAt != null && ` · ${usd(m.priceAt)}`}
                </div>
                <p className="mu" style={{ margin: 0 }}>{m.message}</p>
              </div>
            ))
          )}
        </div>
        <form onSubmit={postChatMessage} style={{ padding: "0 16px 16px" }}>
          <input
            className="fld"
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            placeholder="Type a message…"
            disabled={posting}
          />
          <button
            type="submit"
            className="btn pu pr"
            style={{ width: "100%", marginTop: 8, minHeight: 44 }}
            disabled={posting || !chatInput.trim()}
          >
            {posting ? "Sending…" : "Send"}
          </button>
        </form>
      </BottomSheet>

      {/* Buy sheet */}
      <BottomSheet
        open={buyOpen}
        onClose={() => setBuyOpen(false)}
        title={`Buy ${call.tokenSymbol}`}
      >
        <div style={{ padding: "0 16px 12px", borderBottom: "1px solid var(--color-ln)", marginBottom: 12 }}>
          <p className="lbl" style={{ margin: 0 }}>Buy with SOL</p>
          <p className="mu" style={{ margin: "2px 0 0" }}>
            Jupiter swap — you approve in your wallet
          </p>
        </div>
        <div style={{ padding: "0 16px 12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
            <span className="mu" style={{ fontWeight: 700 }}>Amount</span>
            <input
              className="fld"
              value={buyAmount}
              onChange={(e) => setBuyAmount(e.target.value)}
              placeholder="25"
              style={{ flex: 1, minHeight: 44 }}
            />
            <span className="mu">USD</span>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            style={{ width: "100%", minHeight: 44, marginBottom: 12 }}
            onClick={getQuote}
            disabled={buying}
          >
            {buying ? "Getting quote…" : "Get quote"}
          </button>
          {buyQuote && buyQuote.error && (
            <p className="mu" style={{ color: "#ff622e", fontSize: 12, marginBottom: 12 }}>
              {buyQuote.error}
            </p>
          )}
          {buyQuote && !buyQuote.error && buyQuote.deeplink && (
            <>
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <span className="mu">You'll receive</span>
                <span className="mu" style={{ fontWeight: 800 }}>{buyQuote.amountSol.toFixed(4)} SOL</span>
              </div>
              <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
                <span className="mu">Price</span>
                <span className="mu">${buyQuote.solPrice.toLocaleString()}</span>
              </div>
              <a
                href={buyQuote.deeplink}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-accent"
                style={{ width: "100%", minHeight: 52 }}
              >
                Open in Jupiter
              </a>
              <button
                type="button"
                className="btn btn-outline"
                style={{ width: "100%", minHeight: 52, marginTop: 8 }}
                onClick={reportBuy}
                disabled={buying}
              >
                {buying ? "Reporting…" : "Report buy on Tally"}
              </button>
            </>
          )}
        </div>
      </BottomSheet>
    </>
  );
}
