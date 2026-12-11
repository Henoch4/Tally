import { useState } from "react";
import { Link } from "react-router-dom";
import { api, type Horizon, type SizeBand } from "../api.ts";
import { useApp } from "../App.tsx";
import { BottomSheet, TallyLogo, TokenBadge } from "../components/TallyUI.tsx";

const TOKENS = [
  { symbol: "SOL", mint: "So11111111111111111111111111111111111111112", name: "Solana", entry: 155 },
  { symbol: "JUP", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", name: "Jupiter", entry: 1.05 },
  { symbol: "ORCA", mint: "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE", name: "Orca", entry: 3.4 },
  { symbol: "BONK", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", name: "Bonk", entry: 0.000028 },
];

const SIZE_OPTIONS: { label: string; band: SizeBand }[] = [
  { label: "Under 1%", band: "small" },
  { label: "1–2%", band: "medium" },
  { label: "3–5%", band: "large" },
];

const ACKS = [
  "Exit notice posts automatically and can’t be deleted",
  "Liquidity is thin above 200. Depth is 38k at 1% impact",
  "Expected slippage is 0.4%",
  "Large holders exit after a 45 min delay",
];

export default function NewCall() {
  const { authenticated, openWallet, reloadBoot, boot } = useApp();
  const [tokenIdx, setTokenIdx] = useState(0);
  const [targetPrice, setTargetPrice] = useState("210");
  const [horizonText, setHorizonText] = useState("14 Jan");
  const [invalidationText, setInvalidationText] = useState("Daily close below 142");
  const [thesis, setThesis] = useState("");
  const [sizeIdx, setSizeIdx] = useState(1);
  const [visibility, setVisibility] = useState<"public" | "circle" | "private">("public"); // default: public
  const [circleId, setCircleId] = useState<string | null>(null);
  const [acks, setAcks] = useState<boolean[]>([false, false, false, false]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [postedOpen, setPostedOpen] = useState(false);

  // Circles you belong to. API rejects posting into anyone else's.
  const myCircles = (boot?.circles ?? []).filter((c) => boot?.myCircleIds?.includes(c.id));

  const tok = TOKENS[tokenIdx] ?? TOKENS[0]!;
  const sizeOpt = SIZE_OPTIONS[sizeIdx] ?? SIZE_OPTIONS[1]!;
  const allAcked = acks.every(Boolean);

  async function handleSubmit() {
    if (!authenticated) {
      openWallet();
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const numMatch = invalidationText.match(/(\d+(?:\.\d+)?)/);
      const parsedStop = numMatch ? Number(numMatch[1]) : tok.entry * 0.85;
      const safeStop = parsedStop > 0 && parsedStop < tok.entry ? parsedStop : tok.entry * 0.85;
      const parsedTarget = Number(targetPrice);
      const horizon: Horizon = horizonText.toLowerCase().includes("day") ? "scalp" : "swing";
      const finalThesis =
        thesis.trim().length >= 80
          ? thesis.trim()
          : `${tok.symbol} holds support and targets ${targetPrice || "higher"} by ${horizonText}. Invalidation: ${invalidationText}.`;

      await api.createCall({
        tokenMint: tok.mint,
        tokenSymbol: tok.symbol,
        tokenName: tok.name,
        entryPriceUsd: tok.entry,
        invalidationPriceUsd: safeStop,
        targetPriceUsd: parsedTarget > 0 ? parsedTarget : null,
        sizeBand: sizeOpt.band,
        horizon,
        thesis: finalThesis,
        visibility,
        circleId: visibility === "circle" ? circleId : null,
        liquidityUsd: 250000,
        paidPromotion: false,
        promotionNote: null,
      });
      reloadBoot();
      setPostedOpen(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not post call");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="pt st">New call</h1>

      <div className="card st">
        <span className="lbl" style={{ marginTop: 0 }}>
          Token
        </span>
        <div className="chips">
          {TOKENS.map((t, i) => (
            <button
              key={t.symbol}
              type="button"
              className="chip pr"
              aria-pressed={tokenIdx === i}
              onClick={() => setTokenIdx(i)}
            >
              <TokenBadge symbol={t.symbol} mint={t.mint} size={24} />
              {t.symbol}
            </button>
          ))}
        </div>

        <label className="lbl" htmlFor="tg">
          Target price
        </label>
        <div className="amt">
          <input
            id="tg"
            value={targetPrice}
            inputMode="decimal"
            onChange={(e) => setTargetPrice(e.target.value)}
          />
        </div>

        <label className="lbl" htmlFor="hz">
          Horizon
        </label>
        <input
          className="fld"
          id="hz"
          value={horizonText}
          onChange={(e) => setHorizonText(e.target.value)}
        />

        <label className="lbl" htmlFor="iv">
          I’m wrong if
        </label>
        <input
          className="fld"
          id="iv"
          value={invalidationText}
          onChange={(e) => setInvalidationText(e.target.value)}
        />

        <label className="lbl" htmlFor="th">
          Thesis (optional, 80+ chars)
        </label>
        <input
          className="fld"
          id="th"
          placeholder={`${tok.symbol} holds support and targets ${targetPrice}...`}
          value={thesis}
          onChange={(e) => setThesis(e.target.value)}
        />

        <span className="lbl">Size band, public</span>
        <div className="chips">
          {SIZE_OPTIONS.map((s, i) => (
            <button
              key={s.label}
              type="button"
              className="chip pr"
              aria-pressed={sizeIdx === i}
              onClick={() => setSizeIdx(i)}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Visibility — public by default, private escape hatch */}
        <span className="lbl">Who sees this</span>
        <div className="chips">
          {([
            { value: "public", label: "Public" },
            { value: "circle", label: "Circle only" },
            { value: "private", label: "Private" },
          ] as const).map((opt) => (
            <button
              key={opt.value}
              type="button"
              className="chip pr"
              aria-pressed={visibility === opt.value}
              onClick={() => setVisibility(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {visibility === "circle" && (
          <>
            <label className="lbl" htmlFor="circle-id">
              Circle
            </label>
            {myCircles.length === 0 ? (
              <p className="mu" style={{ fontSize: 13 }}>
                You aren&apos;t in any circle yet.{" "}
                <Link to="/circles" style={{ color: "var(--color-pu)" }}>
                  Join a circle first.
                </Link>
              </p>
            ) : (
              <select
                id="circle-id"
                className="fld"
                value={circleId ?? ""}
                onChange={(e) => setCircleId(e.target.value || null)}
              >
                <option value="">Pick a circle</option>
                {myCircles.map((circle) => (
                  <option key={circle.id} value={circle.id}>
                    {circle.name}
                  </option>
                ))}
              </select>
            )}
          </>
        )}
      </div>

      <div className="card st">
        {ACKS.map((text, idx) => (
          <label key={text} className="ack">
            <span>{text}</span>
            <input
              type="checkbox"
              checked={acks[idx]}
              onChange={(e) =>
                setAcks((prev) => prev.map((v, i) => (i === idx ? e.target.checked : v)))
              }
            />
          </label>
        ))}
      </div>

      {err && (
        <div className="alert" role="alert">
          <b>Could not post</b>
          {err}
        </div>
      )}

      <button
        type="button"
        className="btn pu pr st"
        style={{ width: "100%", minHeight: 58, fontSize: 17 }}
        disabled={!allAcked || busy}
        onClick={handleSubmit}
      >
        {busy ? "Signing…" : authenticated ? "Sign and post call" : "Connect wallet to post"}
      </button>

      <BottomSheet open={postedOpen} onClose={() => setPostedOpen(false)} title="On the record">
        <div style={{ textAlign: "center", padding: "10px 0 4px" }}>
          <div
            style={{
              width: 108,
              height: 108,
              borderRadius: 36,
              background: "var(--color-pu)",
              display: "grid",
              placeItems: "center",
              margin: "0 auto 18px",
              animation: "pop .7s var(--ease) both",
            }}
          >
            <TallyLogo size={70} raw />
          </div>
          <h2>On the record.</h2>
          <p className="mu" style={{ marginBottom: 18 }}>
            Your call is signed and can’t be edited.
          </p>
          <Link className="btn pu" style={{ width: "100%" }} to="/feed" onClick={() => setPostedOpen(false)}>
            See it in the feed
          </Link>
        </div>
      </BottomSheet>
    </>
  );
}
