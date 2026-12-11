import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Avatar, CallChart, DeltaBadge, RiskBarProto, TallyLogo, TokenBadge } from "../components/TallyUI.tsx";
import { DemoToggle } from "../components/DemoToggle.tsx";

const MARKS: [number, number, number][] = [
  [2, 6, -12],
  [78, 4, 16],
  [10, 48, 10],
  [84, 52, -14],
  [40, 78, 8],
  [62, 86, -6],
];

const LB_PREVIEW: [string, number, number, [string, string], [string, string]][] = [
  ["amara", 82, 14, ["JUP", "+18.2%"], ["ORCA", "+4.1%"]],
  ["ngozi", 77, 11, ["ORCA", "+11.4%"], ["SOL", "+6.0%"]],
  ["tobi", 64, 19, ["SOL", "+9.8%"], ["JUP", "+3.8%"]],
  ["kunle", 51, 8, ["WIF", "+7.1%"], ["BONK", "−9.4%"]],
];

const REC_PREVIEW: [string, string, "Gain" | "Loss", string][] = [
  ["JUP", "JUP fade 1.12", "Gain", "+18.2%"],
  ["BONK", "BONK trim", "Loss", "−9.4%"],
  ["ORCA", "ORCA fees", "Gain", "+4.1%"],
  ["WIF", "WIF range", "Loss", "−12.7%"],
];

export default function Landing({
  onOpenWallet,
  onReplaySplash,
}: {
  onOpenWallet: () => void;
  onReplaySplash: () => void;
}) {
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.15 },
    );
    el.querySelectorAll(".rv").forEach((node) => io.observe(node));
    return () => io.disconnect();
  }, []);

  return (
    <div id="land" ref={rootRef}>
      <div className="lnav">
        <Link to="/" aria-label="Tally">
          <TallyLogo size={40} />
        </Link>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Link className="btn sm dk" to="/feed">
            Enter app
          </Link>
          <DemoToggle />
        </div>
      </div>

      <section className="hero">
        {MARKS.map((m, idx) => (
          <div
            key={idx}
            className="mk"
            style={{ left: `${m[0]}%`, top: `${m[1]}%`, "--r": `${m[2]}deg` } as React.CSSProperties}
            aria-hidden="true"
          >
            <TallyLogo size={240} />
          </div>
        ))}
        <span style={{ display: "block", animation: "pop .8s var(--ease) both" }}>
          <TallyLogo size={96} />
        </span>
        <h1 className="wm wmh" aria-label="tally">
          {["t", "a", "l", "l", "y"].map((ch, i) => (
            <span key={ch + i} className="lt" style={{ "--i": i } as React.CSSProperties} aria-hidden="true">
              {ch}
            </span>
          ))}
        </h1>
        <p className="tag1 st">Make your calls count.</p>
        <Link className="btn st" to="/feed">
          Enter Tally
        </Link>
        <button type="button" className="btn dk st" onClick={onOpenWallet}>
          Connect wallet
        </button>
        <p className="mu st" style={{ fontSize: 14 }}>
          Solana · Devnet · Non-custodial
        </p>
      </section>

      <section className="feat">
        <h2 className="big2">Call it. Prove it.</h2>
        <div className="fg">
          <div className="rv">
            <h3>Post before the trade</h3>
            <p className="s">Thesis, target and the line where you’re wrong.</p>
            <div className="frm">
              <div className="post">
                <div className="ph">
                  <Avatar handle="amara" size={40} />
                  <div>
                    <b>@amara</b> <span className="mu">posted a call</span>
                  </div>
                  <span className="mu ago">5m</span>
                </div>
                <div className="tr">
                  <TokenBadge symbol="SOL" size={36} />
                  <div>
                    <b>SOL</b>
                    <small className="mu">Target 210</small>
                  </div>
                  <DeltaBadge pl={6.2} />
                </div>
                <CallChart
                  id="preview-sol"
                  symbol="SOL"
                  plPct={6.2}
                  targetLabel="Target 210"
                  preview
                />
                <p className="th">SOL holds the 142 shelf and retests 210 before the January unlock.</p>
                <div className="tags">
                  <span>14 Jan</span>
                  <span>Invalid: Close below 142</span>
                  <span>1–2% of book</span>
                </div>
                <RiskBarProto entry={155} current={165} stop={142} target={210} />
              </div>
            </div>
          </div>

          <div className="rv">
            <h3>Follow people who keep score</h3>
            <p className="s">Leaderboards ranked by conviction, not noise.</p>
            <div className="frm">
              <div className="card" style={{ padding: "6px 16px" }}>
                {LB_PREVIEW.map((r, i) => (
                  <div key={r[0]} className="lb">
                    <span className={`rk ${i < 3 ? `m${i + 1}` : ""}`}>{i + 1}</span>
                    <Avatar handle={r[0]} size={44} />
                    <div>
                      <b>@{r[0]}</b>
                      <small className="mu" style={{ display: "block" }}>
                        {r[2]} calls
                      </small>
                    </div>
                    <div className="sc">{r[1]}</div>
                    <div className="cs">
                      {[r[3], r[4]].map((x) => (
                        <span key={x[0]}>
                          <TokenBadge symbol={x[0]} size={20} />
                          {x[0]}{" "}
                          <b className={x[1][0] === "+" ? "g" : "l"}>
                            {x[1][0] === "+" ? "▲" : "▼"} {x[1].slice(1)}
                          </b>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="rv">
            <h3>Losses count too</h3>
            <p className="s">Every call stays on your record, win or lose.</p>
            <div className="frm">
              <div className="card" style={{ padding: "6px 16px" }}>
                {REC_PREVIEW.map((r) => (
                  <div key={r[1]} className="row2">
                    <TokenBadge symbol={r[0]} size={36} />
                    <div>
                      <b>{r[1]}</b>
                      <small className="mu" style={{ display: "block" }}>
                        Closed
                      </small>
                    </div>
                    <div className={`r ${r[2] === "Gain" ? "g" : "l"}`}>
                      {r[2] === "Gain" ? "▲" : "▼"} {r[3].slice(1)}
                      <small className="mu" style={{ display: "block", fontSize: 11 }}>
                        {r[2]}
                      </small>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="endc">
        <TallyLogo size={72} />
        <h2 className="wm">Put it on the record.</h2>
        <Link className="btn" to="/feed">
          Enter Tally
        </Link>
        <p style={{ marginTop: 18 }}>
          <button
            type="button"
            className="mu"
            onClick={onReplaySplash}
            style={{ background: "none", border: 0, cursor: "pointer", minHeight: 44, textDecoration: "underline" }}
          >
            Replay intro
          </button>
        </p>
      </section>
    </div>
  );
}
