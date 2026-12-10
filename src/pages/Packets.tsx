import { useState } from "react";
import { api, useAsync, type Packet } from "../api.ts";
import { useApp } from "../App.tsx";
import { TallyLogo } from "../components/TallyUI.tsx";
import { Spinner } from "../components/ui.tsx";

export default function Packets() {
  const { data, loading, error, reload } = useAsync(() => api.packets(), []);
  const { authenticated, openWallet } = useApp();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [claimedMap, setClaimedMap] = useState<Record<string, "claimed" | "failed">>({});
  const [claimErr, setClaimErr] = useState<string | null>(null);

  const items = data?.items ?? [];
  const myClaims = data?.myClaims ?? [];

  async function handleClaim(p: Packet) {
    if (!authenticated) {
      openWallet();
      return;
    }
    setBusyId(p.id);
    setClaimErr(null);
    try {
      await api.claim(p.id);
      setClaimedMap((prev) => ({ ...prev, [p.id]: "claimed" }));
      reload();
    } catch (e) {
      setClaimedMap((prev) => ({ ...prev, [p.id]: "failed" }));
      setClaimErr(e instanceof Error ? e.message : "Claim failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <h1 className="pt st">Packets</h1>
      <p className="mu st" style={{ margin: "-6px 0 16px" }}>
        Settled from each packet’s escrow wallet.
      </p>

      {loading && <Spinner label="Loading packets" />}
      {error && (
        <div className="alert" role="alert">
          <b>Could not load packets</b>
          {error}
        </div>
      )}
      {claimErr && (
        <div className="alert" role="alert">
          <b>Claim notice</b>
          {claimErr}
        </div>
      )}

      {!loading && !error && items.length === 0 && (
        <div className="empty">No packets are live right now.</div>
      )}

      <div className="grid2">
        {items.map((p, idx) => {
          const serverClaim = myClaims.find((c: any) => c.packetId === p.id);
          const status: "claimed" | "failed" | "pending" =
            claimedMap[p.id] ??
            (serverClaim?.status === "failed"
              ? "failed"
              : serverClaim
                ? "claimed"
                : "pending");

          return (
            <article
              key={p.id}
              className="card st"
              style={{ "--k": Math.min(idx + 1, 10) } as React.CSSProperties}
            >
              <div className={`blob ${status === "failed" ? "bad" : status === "claimed" ? "ok" : ""}`}>
                <TallyLogo size={34} raw />
              </div>
              <span className={`pill ${status === "claimed" ? "ok" : status === "failed" ? "bad" : "wait"}`}>
                {status === "claimed" ? "✓ Claimed" : status === "failed" ? "✕ Failed" : "… Pending"}
              </span>
              <b style={{ fontSize: 17, lineHeight: 1.15 }}>{p.title}</b>
              <span className="mu">
                {p.perSlot} {p.tokenSymbol}
              </span>
              {status === "failed" && (
                <button
                  type="button"
                  className="btn sm pu"
                  disabled={busyId === p.id}
                  onClick={() => handleClaim(p)}
                >
                  {busyId === p.id ? "Retrying…" : "Retry claim"}
                </button>
              )}
              {status === "pending" && (
                <button
                  type="button"
                  className="btn sm"
                  disabled={busyId === p.id || !p.claimable}
                  onClick={() => handleClaim(p)}
                >
                  {busyId === p.id ? "Claiming…" : p.claimable ? "Claim" : "Locked"}
                </button>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
