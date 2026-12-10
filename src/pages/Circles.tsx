import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, useAsync } from "../api.ts";
import { useApp } from "../App.tsx";
import { Spinner } from "../components/ui.tsx";

type CTab = "All" | "Free" | "Paid";
const CTABS: CTab[] = ["All", "Free", "Paid"];
const CIRCLE_COLORS = ["#F5C451", "#7FE3B0", "#FF9C7A", "#9DB0FF", "#D4B8FF"];

function monogram(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2 && parts[0]?.[0] && parts[1]?.[0]) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export default function Circles() {
  const { data, loading, error, reload } = useAsync(() => api.circles(), []);
  const { boot, authenticated, openWallet, reloadBoot } = useApp();
  const [ctab, setCtab] = useState<CTab>("All");
  const [joining, setJoining] = useState<string | null>(null);
  const [localJoined, setLocalJoined] = useState<Record<string, boolean>>({});
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const indRef = useRef<HTMLElement | null>(null);

  const items = data?.items ?? [];
  const myCircleIds = useMemo(() => new Set(boot?.myCircleIds ?? []), [boot?.myCircleIds]);

  useEffect(() => {
    const box = tabsRef.current;
    const ind = indRef.current;
    if (!box || !ind) return;
    const active = box.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!active) return;
    ind.style.width = `${active.offsetWidth}px`;
    ind.style.transform = `translateX(${active.offsetLeft}px)`;
  }, [ctab]);

  const filtered = useMemo(() => {
    if (ctab === "Free") return items.filter((c) => !c.paid);
    if (ctab === "Paid") return items.filter((c) => c.paid);
    return items;
  }, [items, ctab]);

  async function handleJoin(slug: string, id: string) {
    if (!authenticated) {
      openWallet();
      return;
    }
    setJoining(id);
    try {
      await api.joinCircle(slug);
      setLocalJoined((prev) => ({ ...prev, [id]: true }));
      reloadBoot();
      reload();
    } catch {
      // ignore or let user see unchanged state
    } finally {
      setJoining(null);
    }
  }

  return (
    <>
      <h1 className="pt st">Circles</h1>
      <div ref={tabsRef} className="tabs st" role="group" aria-label="Filter circles">
        <i ref={indRef} className="ind" />
        {CTABS.map((t) => (
          <button
            key={t}
            type="button"
            className="tab pr"
            aria-pressed={ctab === t}
            onClick={() => setCtab(t)}
          >
            {t}
          </button>
        ))}
      </div>

      {loading && <Spinner label="Loading circles" />}
      {error && (
        <div className="alert" role="alert">
          <b>Could not load circles</b>
          {error}
        </div>
      )}

      {!loading &&
        !error &&
        filtered.map((c, idx) => {
          const isJoined = localJoined[c.id] ?? myCircleIds.has(c.id);
          const color = CIRCLE_COLORS[idx % CIRCLE_COLORS.length];
          return (
            <div key={c.id} className="card cir st pr" style={{ "--k": Math.min(idx + 1, 10) } as React.CSSProperties}>
              <span className="ic" style={{ background: color }}>
                {monogram(c.name)}
              </span>
              <div>
                <h3>
                  <Link to={`/c/${c.slug}`}>{c.name}</Link>
                </h3>
                <p className="mu" style={{ fontSize: 13 }}>
                  {c.memberCount ?? 0} members · {c.paid ? `Paid · $${c.priceUsd} / mo` : "Free"}
                </p>
              </div>
              <button
                type="button"
                className={`btn sm ${isJoined ? "dk" : "pu"}`}
                disabled={joining === c.id}
                onClick={() => !isJoined && handleJoin(c.slug, c.id)}
              >
                {joining === c.id ? "Joining…" : isJoined ? "✓ Joined" : "Join"}
              </button>
            </div>
          );
        })}

      {!loading && !error && filtered.length === 0 && (
        <div className="empty">No circles in this filter yet.</div>
      )}
    </>
  );
}
