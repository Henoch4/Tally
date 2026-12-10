import { useState } from "react";
import { Link } from "react-router-dom";
import { api, remaining, useAsync, type Packet } from "../api.ts";
import { Card, Empty, Pill, ScoreBadge, Spinner } from "../components/ui.tsx";

const KIND: Record<Packet["kind"], { label: string; blurb: string; tone: "accent" | "warn" | "neutral" }> = {
  equal: { label: "EQUAL SPLIT", blurb: "Same amount to every claimer.", tone: "neutral" },
  random: { label: "RANDOM SPLIT", blurb: "Triangular distribution around the mean.", tone: "neutral" },
  "first-n": { label: "FIRST N", blurb: "First come, first served.", tone: "neutral" },
  quiz: { label: "QUIZ", blurb: "Claim by answering a question about the thesis.", tone: "accent" },
  call: { label: "CALL PACKET", blurb: "Pays out if the linked call hits target.", tone: "warn" },
};

export default function Packets() {
  const { data, loading, error, reload } = useAsync(() => api.packets(), []);
  const [claimed, setClaimed] = useState<Record<string, { amount: number; status: string; txSignature: string | null }>>({});

  return (
    <div className="mx-auto max-w-[1080px]">
      <header className="border-b border-line pb-4">
        <h1 className="text-[22px] font-semibold tracking-[-0.015em] text-ink">Packets</h1>
        <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-muted">
          Claimable drops into a circle. The point is the daily habit and the first funded wallet — not
          charity. Every claim is gated so a fresh sybil batch cannot drain the pool.
        </p>
      </header>

      {loading && <Spinner label="Loading packets" />}
      {error && (
        <div className="mt-3 rounded-lg border border-danger/30 bg-danger/5 p-3 text-[12.5px] text-danger">{error}</div>
      )}

      {!loading && !error && (data?.items ?? []).length === 0 && (
        <div className="mt-5">
          <Empty
            title="No packets are live"
            body="A packet is a claimable drop into a circle. When someone seeds one it appears here with its claim rules stated up front."
          />
        </div>
      )}

      <div className="mt-5 grid gap-3 md:grid-cols-2">
        {(data?.items ?? []).map((packet) => {
          const serverClaim = (data?.myClaims ?? []).find((c: any) => c.packetId === packet.id);
          const serverClaimed =
            serverClaim && serverClaim.status !== "failed"
              ? {
                  amount: serverClaim.amount,
                  status: serverClaim.status,
                  txSignature: serverClaim.txHash ?? null,
                }
              : undefined;
          return (
            <PacketCard
              key={packet.id}
              packet={packet}
              claimed={claimed[packet.id] ?? serverClaimed}
              onClaimed={(result) => {
                setClaimed((prev) => ({ ...prev, [packet.id]: result }));
                reload();
              }}
            />
          );
        })}
      </div>

      <Card className="mt-6 p-4">
        <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-faint">Claim rules, stated</div>
        <ul className="mt-2 grid gap-1.5 text-[11.5px] leading-relaxed text-muted sm:grid-cols-2">
          <li>· account age gate, set per packet</li>
          <li>· one claim per person, enforced server-side</li>
          <li>· slot count caps the pool</li>
          <li>· new accounts get a smaller maximum claim</li>
          <li>· quiz packets require the right answer</li>
          <li>· claims are settled from each packet's escrow wallet</li>
        </ul>
      </Card>
    </div>
  );
}

function PacketCard({
  packet,
  claimed,
  onClaimed,
}: {
  packet: Packet;
  claimed?: { amount: number; status: string; txSignature: string | null };
  onClaimed: (result: { amount: number; status: string; txSignature: string | null }) => void;
}) {
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const kind = KIND[packet.kind];
  const empty = packet.slotsLeft === 0;
  const needsAnswer = packet.kind === "quiz" && answer.trim().length === 0;

  const claim = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await api.claim(packet.id, answer);
      onClaimed({
        amount: res.claimed,
        status: res.status,
        txSignature: res.txSignature,
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "claim failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex h-full flex-col overflow-hidden">
      <div className="border-b border-line-soft px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <Pill tone={kind.tone}>{kind.label}</Pill>
          <span className="text-[11px] text-muted">{remaining(packet.expiresAt)}</span>
        </div>
        <h3 className="mt-2 text-[13.5px] font-semibold leading-snug text-ink">{packet.title}</h3>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-faint">
          <Link to={`/u/${packet.creatorHandle}`} className="text-muted hover:text-ink">
            @{packet.creatorHandle}
          </Link>
          {packet.creatorRecord && <ScoreBadge record={packet.creatorRecord} compact />}
          {packet.circle && (
            <>
              <span>·</span>
              <Link to={`/c/${packet.circle.slug}`} className="hover:text-muted">
                {packet.circle.name}
              </Link>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3 px-4 py-3">
        <div>
          <div className="text-[10px] uppercase tracking-[0.08em] text-faint">Pool</div>
          <div className="num mt-0.5 text-[14px] font-semibold text-ink">
            {packet.totalAmount} {packet.tokenSymbol}
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-[0.08em] text-faint">Slots left</div>
          <div className="num mt-0.5 text-[14px] font-semibold text-ink">
            {packet.slotsLeft}
            <span className="text-[11px] text-faint"> / {packet.slots}</span>
          </div>
        </div>
        <div>
          <div className="text-[10px] uppercase tracking-[0.08em] text-faint">Per slot</div>
          <div className="num mt-0.5 text-[14px] font-semibold text-ink">
            {packet.perSlot.toFixed(packet.perSlot < 1 ? 4 : 2)}{" "}
            <span className="text-[11px] font-normal text-muted">{packet.tokenSymbol}</span>
          </div>
        </div>
      </div>

      <div className="mt-auto border-t border-line-soft px-4 py-3">
        {packet.kind === "quiz" && packet.rules.question && (
          <div className="mb-2.5">
            <label htmlFor={`answer-${packet.id}`} className="text-[11.5px] leading-relaxed text-muted">
              {packet.rules.question}
            </label>
            <input
              id={`answer-${packet.id}`}
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Your answer"
              disabled={Boolean(claimed)}
              className="mt-1.5 w-full rounded-md border border-line bg-raised px-2.5 py-1.5 text-[12px] text-ink placeholder:text-faint focus-ring"
            />
            {needsAnswer && !claimed && (
              <p aria-live="polite" className="mt-1 text-[10.5px] text-faint">
                Answer required to claim.
              </p>
            )}
          </div>
        )}

        {!claimed && !empty && !packet.claimable && packet.claimReason && (
          <p aria-live="polite" className="mb-2 text-[11.5px] leading-snug text-warn">
            {packet.claimReason}
          </p>
        )}

        {claimed ? (
          <div className={`rounded-lg px-2.5 py-2 ${
            claimed.status === "settled"
              ? "border border-accent/25 bg-accent/[0.07]"
              : "border border-danger/25 bg-danger/[0.07]"
          }`}>
            <div className={`text-[12px] font-medium ${
              claimed.status === "settled" ? "text-accent" : "text-danger"
            }`}>
              {claimed.status === "settled" ? "Claimed" : "Claim failed"}
              {claimed.amount.toFixed(4)} {packet.tokenSymbol}
            </div>
            {claimed.status === "settled" && claimed.txSignature && (
              <p className="mt-0.5 text-[10.5px] text-accent/70 truncate">
                Tx: {claimed.txSignature}
              </p>
            )}
            {claimed.status === "failed" && (
              <>
                <p className="mt-0.5 text-[10.5px] text-danger/70">
                  Settlement failed. Your slot and pool share were released — you can try again.
                </p>
                <button
                  onClick={claim}
                  disabled={busy || empty || !packet.claimable || needsAnswer}
                  className="mt-2 w-full rounded-lg bg-ink px-3 py-2 text-[12.5px] font-medium text-black transition-colors hover:bg-white focus-ring disabled:opacity-60"
                >
                  {busy ? "Retrying…" : "Try again"}
                </button>
              </>
            )}
          </div>
        ) : (
          <button
            onClick={claim}
            disabled={busy || empty || !packet.claimable || needsAnswer}
            className={`w-full rounded-lg px-3 py-2 text-[12.5px] font-medium transition-colors focus-ring ${
              !empty && packet.claimable && !needsAnswer
                ? "bg-ink text-black hover:bg-white"
                : "cursor-not-allowed border border-line bg-raised text-muted"
            }`}
          >
            {busy ? "Claiming…" : empty ? "Empty" : needsAnswer ? "Answer to claim" : "Claim"}
          </button>
        )}

        {err && <p aria-live="polite" className="mt-2 text-[11.5px] text-danger">{err}</p>}
      </div>
    </Card>
  );
}
