import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, useAsync, type Alpha, type CallView } from "../api.ts";
import { useApp } from "../App.tsx";
import CallCard from "../components/CallCard.tsx";
import { Card, Empty, Pill, SectionTitle, Spinner } from "../components/ui.tsx";

type Filter = "all" | "open" | "wrong";

export default function Feed() {
  const { me } = useApp();
  const [filter, setFilter] = useState<Filter>("all");
  const [priceNote, setPriceNote] = useState<string | null>(null);
  const [priceDegraded, setPriceDegraded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Pagination state
  const [items, setItems] = useState<CallView[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRefreshing(true);
    api
      .refreshPrices()
      .then((res) => {
        if (cancelled) return;
        setPriceDegraded(Boolean(res.degraded) || res.updated < res.requested);
        if (res.degraded) setPriceNote("price feed unavailable — showing seeded prices");
        else if (res.resolved > 0) {
          setPriceNote(`${res.updated} prices live · ${res.resolved} call${res.resolved === 1 ? "" : "s"} auto-resolved`);
        } else setPriceNote(`${res.updated} of ${res.requested} prices live`);
      })
      .catch(() => {
        if (!cancelled) {
          setPriceNote("price feed offline — seeded prices stand");
          setPriceDegraded(true);
        }
      })
      .finally(() => !cancelled && setRefreshing(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchFeed = async (cursorParam: number | null, append: boolean) => {
    try {
      setError(null);
      const res = await api.feed(cursorParam != null ? String(cursorParam) : undefined, 50);
      if (cancelledRef.current) return;
      const newItems = res.items;
      setItems((prev) => (append ? [...prev, ...newItems] : newItems));
      setAlpha(res.alpha);
      setCursor(res.nextCursor);
      setHasMore(res.nextCursor !== null);
    } catch (err) {
      if (cancelledRef.current) return;
      setError(err instanceof Error ? err.message : "feed load failed");
    }
  };

  const cancelledRef = useRef(false);
  const [alpha, setAlpha] = useState<Alpha[]>([]);
  useEffect(() => {
    cancelledRef.current = false;
    setCursor(null);
    setItems([]);
    fetchFeed(null, false);
    return () => {
      cancelledRef.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const loadMore = () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    fetchFeed(cursor, true).finally(() => setLoadingMore(false));
  };

  const shown = useMemo(() => {
    if (filter === "open") return items.filter((i) => i.call.status === "open");
    if (filter === "wrong") return items.filter((i) => i.call.status === "invalidated");
    return items;
  }, [items, filter]);

  const counts = {
    all: items.length,
    open: items.filter((i) => i.call.status === "open").length,
    wrong: items.filter((i) => i.call.status === "invalidated").length,
  };

  return (
    <div className="mx-auto max-w-[1080px]">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.015em] text-ink">Calls</h1>
          <p className="mt-1 max-w-xl text-[12.5px] leading-relaxed text-muted">
            Ranked by verified record, not engagement. Every call carries a thesis, a horizon and an
            invalidation — and every exit is disclosed whether the poster likes it or not.
          </p>
        </div>
      </header>

      {priceNote && priceDegraded && (
        // Stale prices are a data-integrity state, not a timestamp. They get a
        // banner that is impossible to scroll past without noticing.
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/[0.07] px-3 py-2">
          <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-warn" />
          <p className="text-[12px] leading-snug text-warn">
            <span className="font-medium">Prices are not live.</span> {priceNote}. Deltas below may be stale.
          </p>
        </div>
      )}

      <div className="mt-4 flex items-center gap-1 border-b border-line pb-3">
        {(
          [
            ["all", "All"],
            ["open", "Open"],
            ["wrong", "Wrong"],
          ] as [Filter, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            aria-pressed={filter === key}
            className={`rounded-md px-2.5 py-1 text-[12.5px] transition-colors focus-ring ${
              filter === key ? "bg-white/[0.06] font-medium text-ink" : "text-muted hover:text-ink"
            }`}
          >
            {label}
            <span className="num ml-1.5 text-[11px] text-faint">{counts[key]}</span>
          </button>
        ))}
        {priceNote && !priceDegraded && (
          <span className="ml-auto text-[11px] text-muted">
            {refreshing && <span className="mr-1.5 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />}
            {priceNote}
          </span>
        )}
      </div>

      {/* Wrong calls are not buried: they get a standing summary line, in the
          weight the accountability claim deserves. */}
      {counts.wrong > 0 && (
        <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
          <span className="num font-medium text-warn">{counts.wrong}</span> of these calls hit invalidation and
          stay in the feed, counted as losses.
        </p>
      )}

      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_240px] xl:grid-cols-[minmax(0,1fr)_268px]">
        <div className="min-w-0 space-y-3">
          {loadingMore && <Spinner label="Loading more calls" />}
          {error && (
            <div className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-[12.5px] text-danger">{error}</div>
          )}
          {!loadingMore && shown.length === 0 && items.length === 0 && (
            <Empty
              title={
                filter === "wrong"
                  ? "No invalidated calls"
                  : filter === "open"
                    ? "No open calls"
                    : "No calls yet"
              }
              body={
                filter === "wrong"
                  ? "Nothing has hit its invalidation recently. Switch to All to see the full feed."
                  : filter === "open"
                    ? "Every call in the feed is closed. Switch to All to see them."
                    : "Nobody has posted a call yet. Post one — thesis, horizon and invalidation required."
              }
            />
          )}
          {shown.map((item) => (
            <CallCard key={item.call.id} item={item} showReasons />
          ))}
          {hasMore && (
            <button
              onClick={loadMore}
              disabled={loadingMore}
              className="w-full py-3 px-4 rounded-lg border border-line bg-surface text-[12.5px] text-muted hover:bg-white/[0.025] hover:text-ink transition-colors disabled:opacity-50"
            >
              {loadingMore ? "Loading more…" : "Load more calls →"}
            </button>
          )}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <AlphaPanel alpha={alpha} />
          <Card className="p-3.5">
            <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-faint">Ranking</div>
            <ul className="mt-2 space-y-1.5 text-[11.5px] leading-relaxed text-muted">
              <li className="flex justify-between gap-3">
                <span>Track record</span> <span className="num text-ink">55%</span>
              </li>
              <li className="flex justify-between gap-3">
                <span>Freshness</span> <span className="num text-ink">25%</span>
              </li>
              <li className="flex justify-between gap-3">
                <span>Circle endorsements</span> <span className="num text-ink">15%</span>
              </li>
              <li className="flex justify-between gap-3">
                <span>Circle Alpha</span> <span className="num text-ink">5%</span>
              </li>
            </ul>
            <p className="mt-2.5 border-t border-line-soft pt-2.5 text-[11px] leading-relaxed text-faint">
              Expand “why this is here” on any call to audit its position.
            </p>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function AlphaPanel({ alpha }: { alpha: Alpha[] }) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-line-soft px-3.5 py-2.5">
        <span className="text-[10px] font-medium uppercase tracking-[0.09em] text-faint">Circle Alpha</span>
        <Pill tone="accent">CONSENSUS</Pill>
      </div>
      <div className="divide-y divide-line-soft">
        {alpha.length === 0 && (
          <p className="px-3.5 py-4 text-[11.5px] leading-relaxed text-faint">
            No consensus signals. This fires only when three or more <em>distinct</em> members call the same
            token inside a 72-hour window.
          </p>
        )}
        {alpha.map((signal) => (
          <div key={`${signal.tokenMint}:${signal.circleId ?? "global"}`} className="px-3.5 py-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="num text-[13px] font-semibold text-ink">{signal.tokenSymbol}</span>
              <span className="num text-[11px] text-accent">{signal.memberCount} members</span>
            </div>
            {signal.circleName && <p className="mt-0.5 text-[10.5px] text-muted">in {signal.circleName}</p>}
            <div className="mt-1 flex flex-wrap gap-x-1.5 gap-y-1">
              {signal.members.map((m) => (
                <Link key={m.identityId} to={`/u/${m.handle}`} className="text-[11px] text-muted hover:text-ink">
                  @{m.handle}
                </Link>
              ))}
            </div>
            <p className="mt-1 text-[10.5px] text-muted">within {signal.windowHours}h · one call per member</p>
          </div>
        ))}
      </div>
    </Card>
  );
}
