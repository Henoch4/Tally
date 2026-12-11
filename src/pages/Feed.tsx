import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, type CallView } from "../api.ts";
import { useApp } from "../App.tsx";
import CallCard from "../components/CallCard.tsx";
import { Avatar, TokenBadge } from "../components/TallyUI.tsx";
import { Spinner } from "../components/ui.tsx";

type Tab = "For you" | "Circles" | "Following";
const TABS: Tab[] = ["For you", "Circles", "Following"];

export default function Feed() {
  const { me, boot } = useApp();
  const [tab, setTab] = useState<Tab>("For you");
  const [items, setItems] = useState<CallView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [displayScore, setDisplayScore] = useState(0);

  const tabsRef = useRef<HTMLDivElement | null>(null);
  const indRef = useRef<HTMLElement | null>(null);

  const targetScore = Math.round(me?.record?.score ?? 82);

  useEffect(() => {
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 900);
      setDisplayScore(Math.round(targetScore * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [targetScore]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .refreshPrices()
      .catch(() => null)
      .finally(() => {
        if (cancelled) return;
        api
          .feed(undefined, 50)
          .then((res) => {
            if (cancelled) return;
            setItems(res.items);
            setCursor(res.nextCursor);
            setHasMore(res.nextCursor !== null);
            setError(null);
          })
          .catch((err) => {
            if (cancelled) return;
            setError(err instanceof Error ? err.message : "Failed to load feed");
          })
          .finally(() => {
            if (!cancelled) setLoading(false);
          });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Charts fill in on their own. The server records history from a free API
   * that only allows a few calls at a time, so a cold instance has no series
   * for the first minute or two. Poll until every visible token has one, then
   * stop — no point asking forever.
   */
  useEffect(() => {
    if (items.length === 0) return;
    const missing = () => {
      const need = new Set<string>();
      for (const item of items) {
        if (!item.spark || item.spark.length < 4) need.add(item.call.tokenMint);
      }
      return [...need];
    };
    if (missing().length === 0) return;

    let cancelled = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      if (cancelled) return;
      const want = missing();
      if (want.length === 0) return;
      try {
        const res = await api.sparks(want);
        if (cancelled) return;
        const filled = Object.entries(res.sparks).filter(([, series]) => series.length >= 4);
        if (filled.length > 0) {
          const lookup = new Map<string, number[]>(filled);
          setItems((prev) =>
            prev.map((item) => {
              const series = lookup.get(item.call.tokenMint);
              return series ? { ...item, spark: series } : item;
            }),
          );
        }
      } catch {
        // Offline or throttled: try again next tick, up to the cap.
      }
      attempt += 1;
      if (attempt < 12 && missing().length > 0) {
        timer = setTimeout(tick, attempt < 4 ? 6_000 : 15_000);
      }
    };

    timer = setTimeout(tick, 2_500);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [items]);

  useEffect(() => {
    const box = tabsRef.current;
    const ind = indRef.current;
    if (!box || !ind) return;
    const activeBtn = box.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!activeBtn) return;
    ind.style.width = `${activeBtn.offsetWidth}px`;
    ind.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
  }, [tab]);

  const followeeIds = useMemo(
    () => new Set((boot?.follows ?? []).map((f) => f.followeeId)),
    [boot?.follows],
  );

  const shown = useMemo(() => {
    if (tab === "Circles") return items.filter((i) => i.circle !== null || i.call.visibility === "circle");
    if (tab === "Following") return items.filter((i) => followeeIds.has(i.author.id));
    return items;
  }, [items, tab, followeeIds]);

  const spotlight = useMemo(() => {
    return [...items]
      .map((item) => ({
        item,
        pl:
          item.call.entryPriceUsd > 0
            ? ((item.call.currentPriceUsd - item.call.entryPriceUsd) / item.call.entryPriceUsd) * 100
            : 0,
      }))
      .sort((a, b) => b.pl - a.pl)
      .slice(0, 4);
  }, [items]);

  const loadMore = () => {
    if (loadingMore || !hasMore || cursor == null) return;
    setLoadingMore(true);
    api
      .feed(String(cursor), 50)
      .then((res) => {
        setItems((prev) => [...prev, ...res.items]);
        setCursor(res.nextCursor);
        setHasMore(res.nextCursor !== null);
      })
      .finally(() => setLoadingMore(false));
  };

  return (
    <>
      <section className="hd st" style={{ "--k": 0 } as React.CSSProperties}>
        <div>
          <h1 className="pt st">Calls</h1>
          <div className="big">
            <span>{displayScore}</span>
            <small>/100</small>
          </div>
          <p className="d g">▲ 3 this week</p>
        </div>
        <Link className="btn pu pr" to="/new">
          New call
        </Link>
      </section>

      <h2 className="h st" style={{ "--k": 1 } as React.CSSProperties}>
        ★ Spotlight{" "}
        <span className="live">
          <i />
          Live
        </span>
      </h2>

      <div className="spot st" style={{ "--k": 2 } as React.CSSProperties}>
        {spotlight.map(({ item, pl }) => (
          <Link key={item.call.id} className="sp pr" to={`/u/${item.author.handle}`}>
            <div className="u">
              <Avatar handle={item.author.handle} src={item.author.avatarUrl ?? null} size={28} />@{item.author.handle}
            </div>
            <div className="v" style={{ color: pl >= 0 ? "var(--color-gn)" : "var(--color-rd)" }}>
              <TokenBadge symbol={item.call.tokenSymbol} mint={item.call.tokenMint} size={34} />
              {pl >= 0 ? "▲" : "▼"} {Math.abs(pl).toFixed(1)}%
            </div>
          </Link>
        ))}
      </div>

      <div ref={tabsRef} className="tabs st" role="group" aria-label="Feed filter" style={{ "--k": 3 } as React.CSSProperties}>
        <i ref={indRef} className="ind" />
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            className="tab pr"
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>

      {loading && <Spinner label="Loading calls" />}
      {error && (
        <div className="alert" role="alert">
          <b>Could not load feed</b>
          {error}
        </div>
      )}

      {!loading && !error && (
        <>
          {shown.map((item, idx) => (
            <CallCard
              key={item.call.id}
              item={item}
              style={{ "--k": Math.min(idx + 4, 12) } as React.CSSProperties}
            />
          ))}

          {shown.length === 0 && (
            <div className="empty">
              {me && me.demoMode === false ? (
                <>
                  Real mode — seeded demo calls are hidden.
                  <br />
                  <Link className="btn pu" style={{ marginTop: 14 }} to="/new">
                    Post the first call
                  </Link>
                </>
              ) : (
                <>
                  No calls here yet.
                  <br />
                  <Link className="btn pu" style={{ marginTop: 14 }} to="/new">
                    Post the first call
                  </Link>
                </>
              )}
            </div>
          )}

          {hasMore && tab === "For you" && (
            <button
              type="button"
              className="btn dk pr"
              style={{ width: "100%", marginTop: 8 }}
              disabled={loadingMore}
              onClick={loadMore}
            >
              {loadingMore ? "Loading…" : "Load more calls"}
            </button>
          )}
        </>
      )}
    </>
  );
}
