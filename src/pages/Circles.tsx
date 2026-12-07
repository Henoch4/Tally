import { Link } from "react-router-dom";
import { api, useAsync } from "../api.ts";
import { Card, Empty, Pill, ScoreBadge, Spinner } from "../components/ui.tsx";

export default function Circles() {
  const { data, loading, error } = useAsync(() => api.circles(), []);
  const items = data?.items ?? [];

  return (
    <div className="mx-auto max-w-[1080px]">
      <header className="border-b border-line pb-4">
        <h1 className="text-[22px] font-semibold tracking-[-0.015em] text-ink">Circles</h1>
        <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-muted">
          Small groups, roughly 5–150 people. Density is what makes a feed trustworthy — and a circle
          carries its own record, so a shady one cannot hide behind its loudest member.
        </p>
      </header>

      {loading && <Spinner label="Loading circles" />}
      {error && (
        <div className="mt-4 rounded-lg border border-danger/30 bg-danger/5 p-3 text-[12.5px] text-danger">{error}</div>
      )}
      {!loading && items.length === 0 && (
        <div className="mt-6">
          <Empty title="No circles yet" body="Circles are the entry point for a cold start — density beats reach." />
        </div>
      )}

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {items.map((circle) => (
          <Link
            key={circle.id}
            to={`/c/${circle.slug}`}
            className="group flex flex-col rounded-xl border border-line bg-surface p-4 transition-colors hover:border-line/80 hover:bg-raised focus-ring"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="min-w-0 truncate text-[14px] font-semibold text-ink">{circle.name}</h2>
              {circle.record && <ScoreBadge record={circle.record} />}
            </div>

            {(circle.paid || circle.visibility === "request") && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {circle.paid && <Pill tone="warn">PAID ${circle.priceUsd}/MO</Pill>}
                {circle.visibility === "request" && <Pill>BY REQUEST</Pill>}
              </div>
            )}

            <p className="mt-2 line-clamp-2 text-[12px] leading-relaxed text-muted">{circle.description}</p>

            <div className="mt-auto flex items-center gap-3.5 border-t border-line-soft pt-2.5 text-[11px] text-faint">
              <span className="whitespace-nowrap">
                <span className="num text-muted">{circle.memberCount}</span> members
              </span>
              <span className="whitespace-nowrap">
                <span className="num text-muted">{circle.openCalls}</span> open
              </span>
              <span className="whitespace-nowrap">
                <span className="num text-muted">{circle.record?.eligibleCalls ?? 0}</span> scored
              </span>
              <span className="ml-auto whitespace-nowrap text-muted group-hover:text-accent">enter →</span>
            </div>
          </Link>
        ))}
      </div>

      <Card className="mt-6 p-4">
        <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-faint">Circle reputation</div>
        <p className="mt-1.5 max-w-3xl text-[12px] leading-relaxed text-muted">
          A circle's score is computed from its members' realised calls using the same filters as an
          individual record — dust excluded, illiquid tokens excluded, minimum sample enforced. Paid circles
          must show the owner's full Track Record at the paywall, losses included.
        </p>
      </Card>
    </div>
  );
}
