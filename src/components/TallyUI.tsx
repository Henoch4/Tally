import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { api, type TokenMeta } from "../api.ts";

/* ── Deterministic color palettes ── */
const HANDLE_PALETTE: [string, string][] = [
  ["#8B5CF6", "#C084FC"],
  ["#F59E0B", "#FCD34D"],
  ["#10B981", "#6EE7B7"],
  ["#EF4444", "#FDA4AF"],
  ["#3B82F6", "#93C5FD"],
  ["#EC4899", "#F9A8D4"],
];

const TOKEN_PALETTE: Record<string, [string, string]> = {
  SOL: ["#14F195", "#9945FF"],
  JUP: ["#C7F284", "#38BDF8"],
  ORCA: ["#FFD15C", "#FF8A5C"],
  BONK: ["#FFA23A", "#FF5D5D"],
  WIF: ["#E3B99B", "#9C7660"],
  PYTH: ["#A78BFA", "#6366F1"],
  RAY: ["#5AC4BE", "#C200FB"],
};

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function TallyLogo({ size = 36, raw = false }: { size?: number; raw?: boolean }) {
  if (raw) {
    return (
      <svg width={size} height={size} viewBox="12 20 84 60" aria-hidden="true">
        <g stroke="#fff" strokeWidth="10" strokeLinecap="round">
          <path d="M26 28v44M42 28v44M58 28v44M74 28v44" />
        </g>
        <path d="M16 64L90 34" stroke="#C6FF3D" strokeWidth="10" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <rect width="100" height="100" rx="30" fill="#7B4DFF" />
      <g stroke="#fff" strokeWidth="10" strokeLinecap="round">
        <path d="M26 27v46M42 27v46M58 27v46M74 27v46" />
      </g>
      <path d="M14 66L90 34" stroke="#C6FF3D" strokeWidth="10" strokeLinecap="round" />
    </svg>
  );
}

export function Avatar({
  handle,
  size = 40,
  src,
}: {
  handle: string;
  size?: number;
  src?: string | null;
}) {
  const clean = handle.replace(/^@/, "") || "a";
  const [c1, c2] = HANDLE_PALETTE[hashStr(clean) % HANDLE_PALETTE.length]!;
  const [imgFailed, setImgFailed] = useState(false);
  const [lastSrc, setLastSrc] = useState<string | null>(null);

  if ((src ?? null) !== lastSrc) {
    setLastSrc(src ?? null);
    if (imgFailed) setImgFailed(false);
  }

  const showImage = !!src && !imgFailed;
  const letter = (clean[0] ?? "A").toUpperCase();

  return (
    <span
      className="av"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        background: showImage ? "transparent" : `linear-gradient(135deg,${c1},${c2})`,
        overflow: "hidden",
      }}
    >
      {showImage ? (
        <img
          src={src!}
          alt=""
          aria-hidden="true"
          width={size}
          height={size}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      ) : (
        letter
      )}
    </span>
  );
}

/* Shared token-metadata cache (keyed by mint; symbol index built server-side). */
let tokenMetaByMint: Record<string, TokenMeta> = {};
let tokenMetaBySymbol: Record<string, TokenMeta> = {};
let tokenMetaPromise: Promise<void> | null = null;
const tokenSubscribers = new Set<() => void>();

function notifyTokenSubscribers() {
  tokenSubscribers.forEach((fn) => fn());
}

export function loadTokenMeta(): Promise<void> {
  if (!tokenMetaPromise) {
    tokenMetaPromise = api
      .tokenMetadata()
      .then((res) => {
        tokenMetaByMint = res.byMint ?? {};
        tokenMetaBySymbol = res.bySymbol ?? {};
        notifyTokenSubscribers();
      })
      .catch(() => {
        tokenMetaPromise = null; // retry on next mount
      });
  }
  return tokenMetaPromise;
}

export function TokenBadge({
  symbol,
  size = 36,
  mint,
  iconUrl,
}: {
  symbol: string;
  size?: number;
  mint?: string;
  iconUrl?: string;
}) {
  const sym = symbol.toUpperCase();
  const [c1, c2] =
    TOKEN_PALETTE[sym] ?? HANDLE_PALETTE[hashStr(sym) % HANDLE_PALETTE.length]!;
  const [, forceRender] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const [lastIcon, setLastIcon] = useState<string | null>(null);

  useEffect(() => {
    const sub = () => forceRender((n) => n + 1);
    tokenSubscribers.add(sub);
    void loadTokenMeta();
    return () => {
      tokenSubscribers.delete(sub);
    };
  }, []);

  const meta =
    (mint ? tokenMetaByMint[mint] : undefined) ??
    tokenMetaBySymbol[sym] ??
    undefined;
  const icon = iconUrl ?? meta?.iconUrl ?? null;

  // Reset error when the resolved icon changes (e.g. metadata arrives async).
  if (icon !== lastIcon) {
    setLastIcon(icon);
    if (imgFailed) setImgFailed(false);
  }

  const showImage = !!icon && !imgFailed;

  return (
    <span
      className="tk"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.31,
        background: showImage ? "transparent" : `linear-gradient(135deg,${c1},${c2})`,
        overflow: "hidden",
      }}
    >
      {showImage ? (
        <img
          src={icon!}
          alt=""
          aria-hidden="true"
          width={size}
          height={size}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "50%", display: "block" }}
        />
      ) : (
        sym.slice(0, 4)
      )}
    </span>
  );
}

export function DeltaBadge({ pl, flash }: { pl: number; flash?: "g" | "r" | null }) {
  const up = pl >= 0;
  return (
    <span className={`d ${up ? "g" : "l"}${flash === "g" ? " tkg" : flash === "r" ? " tkr" : ""}`}>
      {up ? "▲" : "▼"} {Math.abs(pl).toFixed(1)}%
      <small>since call</small>
    </span>
  );
}

export function computeRiskPct(entry: number, current: number, stop: number, target: number | null): { risk: number; now: number } {
  const riskDist = entry > 0 ? Math.abs(entry - stop) / entry : 0.2;
  const risk = Math.max(8, Math.min(92, Math.round(riskDist * 220)));
  const hi = target && target > stop ? target : entry * 1.4;
  const lo = stop;
  const span = Math.max(1e-9, hi - lo);
  const now = Math.max(4, Math.min(96, Math.round(((current - lo) / span) * 100)));
  return { risk, now };
}

export function RiskBarProto({
  entry,
  current,
  stop,
  target,
}: {
  entry: number;
  current: number;
  stop: number;
  target: number | null;
}) {
  const { risk, now } = computeRiskPct(entry, current, stop, target);
  return (
    <>
      <div className="bar" role="img" aria-label={`Risk ${risk} of 100, now ${now}`}>
        <i style={{ width: `${risk}%` }} />
        <b style={{ left: `${now}%` }} />
      </div>
      <div className="cap">
        <span>Risk {risk}/100</span>
        <span>Now {now}</span>
      </div>
    </>
  );
}

function seededRand(seed: number) {
  let s = Math.max(1, seed % 2147483647);
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

export function CallChart({
  id,
  symbol,
  plPct,
  targetLabel,
  width = 380,
  height = 170,
  scrubbable = false,
  points,
  entry,
  target,
  invalidation,
  preview = false,
  onMarkTap,
}: {
  id: string;
  symbol: string;
  plPct: number;
  targetLabel: string;
  width?: number;
  height?: number;
  scrubbable?: boolean;
  /**
   * Real recorded closes, oldest → newest. When absent the chart says so
   * instead of drawing invented noise — the old seeded random walk looked
   * like a chart but carried no information.
   */
  points?: number[];
  entry?: number;
  target?: number | null;
  invalidation?: number;
  /** Decorative only: marketing surfaces with no call behind them. */
  preview?: boolean;
  onMarkTap?: (idx: number, price: number, pct: number) => void;
}) {
  const gradId = useId().replace(/:/g, "");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [scrubPt, setScrubPt] = useState<{ x: number; y: number; pct: number; label: string } | null>(
    null,
  );
  const [pressStart, setPressStart] = useState<{ x: number; y: number; idx: number } | null>(null);

  const up = plPct >= 0;
  const col = up ? "#2DD36F" : "#FF5468";

  const series = points && points.length >= 4 ? points : null;
  const hasReal = series !== null;

  if (!hasReal && !preview) {
    return (
      <div className="ch" style={{ height }}>
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeContent: "center",
            gap: 6,
            textAlign: "center",
          }}
        >
          <span className="mu" style={{ fontSize: 12, fontWeight: 600 }}>
            No price history yet
          </span>
          <span className="mu" style={{ fontSize: 11, opacity: 0.7 }}>
            Recording from {new Date().toLocaleDateString()}
          </span>
        </div>
      </div>
    );
  }

  // Decorative preview keeps the old generator; real charts use the series.
  let vals: number[];
  if (series) {
    vals = series;
  } else {
    const r = seededRand(hashStr(id) * 131 + 7);
    vals = [];
    let v = 44;
    for (let i = 0; i < 40; i++) {
      v += (r() - 0.5) * 9 + ((up ? 64 : 34) - v) * (i / 40) * 0.12;
      v = Math.max(22, Math.min(80, v));
      vals.push(v);
    }
  }

  // Scale to the data, including the call's own levels so the target and
  // invalidation guides sit where they actually are.
  const levels = [entry, target ?? undefined, invalidation].filter(
    (n): n is number => typeof n === "number" && Number.isFinite(n) && n > 0,
  );
  const all = [...vals, ...levels];
  const rawMin = Math.min(...all);
  const rawMax = Math.max(...all);
  const pad = (rawMax - rawMin) * 0.16 || rawMax * 0.02 || 1;
  const lo = rawMin - pad;
  const hi = rawMax + pad;
  const Y = (v: number) => height - 12 - ((v - lo) / (hi - lo || 1)) * (height - 26);
  const X = (i: number) => 10 + (i / Math.max(1, vals.length - 1)) * (width - 20);

  const pts: [number, number][] = vals.map((v, i) => [X(i), Y(v)]);
  const d = pts.map((q, i) => (i ? "L" : "M") + q[0].toFixed(1) + " " + q[1].toFixed(1)).join("");
  const last = pts[pts.length - 1]!;
  // The entry marker is the recorded point closest to the call's entry price,
  // not a fixed index like the old version used.
  let entryIdx = 0;
  if (series && typeof entry === "number" && entry > 0) {
    let best = Infinity;
    vals.forEach((v, i) => {
      const dist = Math.abs(v - entry);
      if (dist < best) {
        best = dist;
        entryIdx = i;
      }
    });
  }
  const entryPt = pts[Math.min(entryIdx, pts.length - 1)] ?? pts[0]!;

  const svgToVx = (clientX: number): number => {
    if (!svgRef.current) return clientX;
    const rect = svgRef.current.getBoundingClientRect();
    const sc = Math.max(rect.width / width, rect.height / height);
    const vL = width - rect.width / sc;
    return (clientX - rect.left) / sc + vL;
  };

  const nearestPoint = (vx: number): { idx: number; dist: number } => {
    let bestIdx = 0;
    let bestDist = 1e9;
    pts.forEach((q, j) => {
      const dist = Math.abs(q[0] - vx);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = j;
      }
    });
    return { idx: bestIdx, dist: bestDist };
  };

  const markAt = (vx: number): { idx: number; price: number; pct: number } | null => {
    const np = nearestPoint(vx);
    if (np.dist > 24) return null;
    const idx = np.idx;
    const price = vals[idx] ?? 0;
    const first = vals[0] ?? 1;
    return { idx, price, pct: ((price - first) / first) * 100 };
  };

  const handleDown = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (!scrubbable || !svgRef.current) return;
    setPressStart({ x: ev.clientX, y: ev.clientY, idx: nearestPoint(svgToVx(ev.clientX)).idx });
    handleMove(ev);
  };

  const handleMove = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (!scrubbable || !svgRef.current) return;
    const vx = svgToVx(ev.clientX);
    const m = markAt(vx);
    if (!m) return;
    const q = pts[m.idx]!;
    setScrubPt({
      x: q[0],
      y: q[1],
      pct: m.pct,
      label: `${vals.length} pts`,
    });
  };

  const handleUp = (ev: React.PointerEvent<SVGSVGElement>) => {
    if (!pressStart) {
      setScrubPt(null);
      return;
    }
    const dx = Math.abs(ev.clientX - pressStart.x);
    const dy = Math.abs(ev.clientY - pressStart.y);
    // A tap: little movement and a mark nearby. Fire the callback so the
    // parent can open a live chat anchored to this mark.
    if (dx < 12 && dy < 12 && onMarkTap) {
      const m = markAt(svgToVx(ev.clientX));
      if (m) onMarkTap(m.idx, m.price, m.pct);
    }
    setPressStart(null);
    setScrubPt(null);
  };

  return (
    <div className="ch" data-scrub={scrubbable ? "" : undefined} style={{ height }}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMaxYMid slice"
        role="img"
        aria-label={`${symbol} price since call, ${up ? "up" : "down"} ${Math.abs(plPct).toFixed(1)} percent`}
        onPointerMove={handleMove}
        onPointerDown={handleDown}
        onPointerLeave={() => {
          setPressStart(null);
          scrubbable && setScrubPt(null);
        }}
        onPointerUp={handleUp}
        onPointerCancel={() => {
          setPressStart(null);
          scrubbable && setScrubPt(null);
        }}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={col} stopOpacity=".3" />
            <stop offset="1" stopColor={col} stopOpacity="0" />
          </linearGradient>
        </defs>
        {typeof target === "number" && target > 0 && (
          <>
            <line x1="0" x2={width} y1={Y(target)} y2={Y(target)} stroke="#2DD36F" strokeDasharray="3 5" opacity=".5" />
            <text x={width - 10} textAnchor="end" y={Y(target) - 6} fontSize="11" fontWeight="700" fill="#8e8e99">
              {targetLabel}
            </text>
          </>
        )}
        {typeof invalidation === "number" && invalidation > 0 && (
          <>
            <line
              x1="0"
              x2={width}
              y1={Y(invalidation)}
              y2={Y(invalidation)}
              stroke="#FF5468"
              strokeDasharray="3 5"
              opacity=".5"
            />
            <text x={width - 10} textAnchor="end" y={Y(invalidation) - 6} fontSize="11" fontWeight="700" fill="#8e8e99">
              Invalidation
            </text>
          </>
        )}
        <path d={`${d}L${last[0]} ${height}L${pts[0]![0]} ${height}Z`} fill={`url(#${gradId})`} />
        <path
          className="cl"
          pathLength={1}
          d={d}
          fill="none"
          stroke={col}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={entryPt[0]} cy={entryPt[1]} r="5" fill="#fff" stroke="#7B4DFF" strokeWidth="3" />
        <circle className="pulse" cx={last[0]} cy={last[1]} r="6" fill="none" stroke={col} strokeWidth="2" />
        <circle cx={last[0]} cy={last[1]} r="5" fill={col} />
        {scrubbable && scrubPt && (
          <g style={{ pointerEvents: "none" }}>
            <line x1={scrubPt.x} x2={scrubPt.x} y1={0} y2={height} stroke="#fff" strokeOpacity=".3" />
            <circle cx={scrubPt.x} cy={scrubPt.y} r="6" fill="#fff" stroke={col} strokeWidth="3" />
            <text
              x={Math.max(18, Math.min(width - 140, scrubPt.x - 50))}
              y={16}
              fontSize="13"
              fontWeight="800"
              fill="#fff"
            >
              {scrubPt.pct >= 0 ? "+" : "−"}
              {Math.abs(scrubPt.pct).toFixed(1)}% · {scrubPt.label}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

export function BottomSheet({
  open,
  onClose,
  title = "Dialog",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}) {
  const sheetRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const first = sheetRef.current?.querySelector<HTMLElement>("button,a,input");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="scrim"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={sheetRef} className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="grab" />
        {children}
      </div>
    </div>
  );
}

const WALLETS = [
  { name: "Phantom", color: "#AB9FF2" },
  { name: "Solflare", color: "#FFD33D" },
];

export function WalletModal({
  open,
  onClose,
  onSuccess,
  demoHandles,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** Seeded identities, only supplied when the API has the demo switch on. */
  demoHandles?: string[];
}) {
  const { connect, select, wallets, publicKey, wallet } = useWallet();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [showDev, setShowDev] = useState(false);
  const [devAddr, setDevAddr] = useState("");
  const [devSig, setDevSig] = useState("");

  async function handlePick(name: string) {
    setBusy(true);
    setErr(null);
    try {
      const adapter = wallets.find((w) => w.adapter.name.toLowerCase().includes(name.toLowerCase()));
      if (adapter) {
        select(adapter.adapter.name);
      }
      await connect();
      const addr = publicKey?.toString();
      if (!addr) {
        setErr(`${name} connected — click again or sign nonce to link.`);
        setBusy(false);
        return;
      }
      const nonceRes = await api.walletNonce(addr);
      const signer = wallet?.adapter as unknown as { signMessage?: (msg: Uint8Array) => Promise<Uint8Array> };
      if (!signer?.signMessage) {
        throw new Error(`${name} does not support message signing in this browser.`);
      }
      const signed = await signer.signMessage(new TextEncoder().encode(nonceRes.message));
      const b64 = btoa(Array.from(new Uint8Array(signed)).map((b) => String.fromCharCode(b)).join(""));
      await api.walletLink(addr, b64);
      onSuccess();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : `Could not connect ${name}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleDevLink() {
    if (!devAddr.trim() || !devSig.trim()) {
      setErr("Address and signature are required.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api.walletLink(devAddr.trim(), devSig.trim());
      onSuccess();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Wallet link failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleDemo(handle: string) {
    setBusy(true);
    setErr(null);
    try {
      await api.session(handle);
      onSuccess();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : `Could not sign in as @${handle}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Connect a wallet">
      <h2>Connect a wallet</h2>
      <p className="mu">You sign every action. Tally never holds your keys.</p>
      {WALLETS.map((w) => {
        const detected = wallets.some((x) => x.adapter.name.toLowerCase().includes(w.name.toLowerCase()));
        return (
          <button
            key={w.name}
            type="button"
            className="wl pr"
            disabled={busy}
            onClick={() => handlePick(w.name)}
          >
            <i style={{ background: w.color }} />
            {w.name}
            <span className="mu" style={{ marginLeft: "auto", fontWeight: 600 }}>
              {detected ? "Detected" : "Install / Connect"}
            </span>
          </button>
        );
      })}
      {err && (
        <p className="l" style={{ fontSize: 13, marginTop: 12 }}>
          {err}
        </p>
      )}
      {demoHandles && demoHandles.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <p className="lbl" style={{ margin: 0 }}>
            Demo identities
          </p>
          <p className="mu" style={{ fontSize: 13, margin: "4px 0 8px" }}>
            No wallet needed on this instance. Pick a seeded account.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {demoHandles.map((handle) => (
              <button
                key={handle}
                type="button"
                className="chip"
                disabled={busy}
                onClick={() => handleDemo(handle)}
              >
                @{handle}
              </button>
            ))}
          </div>
        </div>
      )}
      <div style={{ marginTop: 12 }}>
        <button
          type="button"
          className="mu"
          style={{ background: "none", border: 0, cursor: "pointer", fontSize: 13, textDecoration: "underline" }}
          onClick={() => setShowDev((s) => !s)}
        >
          {showDev ? "Hide dev signature" : "Dev mode: manual signature"}
        </button>
        {showDev && (
          <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
            <input
              className="fld"
              placeholder="Base58 Solana address"
              value={devAddr}
              onChange={(e) => setDevAddr(e.target.value)}
            />
            <input
              className="fld"
              placeholder="Base64 signature of nonce"
              value={devSig}
              onChange={(e) => setDevSig(e.target.value)}
            />
            <button type="button" className="btn pu sm" disabled={busy} onClick={handleDevLink}>
              {busy ? "Linking…" : "Link wallet (dev)"}
            </button>
          </div>
        )}
      </div>
      <button type="button" className="btn dk" onClick={onClose} style={{ width: "100%", marginTop: 14 }}>
        Cancel
      </button>
    </BottomSheet>
  );
}

export function Splash({ onDone }: { onDone: () => void }) {
  const [out, setOut] = useState(false);

  useEffect(() => {
    const finish = () => {
      setOut(true);
      setTimeout(onDone, 850);
    };
    const reduced = window.matchMedia("(prefers-reduced-motion:reduce)").matches;
    const t = setTimeout(finish, reduced ? 900 : 2300);
    const onKey = (e: KeyboardEvent) => {
      if (["Enter", "Escape", " "].includes(e.key)) finish();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [onDone]);

  return (
    <div
      id="splash"
      className={out ? "out" : ""}
      role="status"
      aria-label="Loading Tally"
      onClick={() => {
        setOut(true);
        setTimeout(onDone, 850);
      }}
    >
      <svg viewBox="12 20 84 60" aria-hidden="true">
        <g stroke="#fff">
          <path pathLength={1} style={{ "--i": 0 } as React.CSSProperties} d="M26 28v44" />
          <path pathLength={1} style={{ "--i": 1 } as React.CSSProperties} d="M42 28v44" />
          <path pathLength={1} style={{ "--i": 2 } as React.CSSProperties} d="M58 28v44" />
          <path pathLength={1} style={{ "--i": 3 } as React.CSSProperties} d="M74 28v44" />
        </g>
        <path pathLength={1} style={{ "--i": 6 } as React.CSSProperties} stroke="#C6FF3D" d="M16 64L90 34" />
      </svg>
      <div className="w" aria-hidden="true">
        {["t", "a", "l", "l", "y"].map((ch, i) => (
          <span key={ch + i} style={{ "--i": i } as React.CSSProperties}>
            {ch}
          </span>
        ))}
      </div>
    </div>
  );
}
