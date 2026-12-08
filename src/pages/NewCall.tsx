import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../App.tsx";
import { Card } from "../components/ui.tsx";

const MIN_THESIS = 80;

const BANDS = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
  { value: "whale", label: "Whale" },
] as const;

const HORIZONS = [
  { value: "scalp", label: "Scalp — hours to days" },
  { value: "swing", label: "Swing — one to six weeks" },
  { value: "long", label: "Long term — six months+" },
] as const;

export default function NewCall() {
  const { boot, me } = useApp();
  const navigate = useNavigate();

  if (!boot || !me) return null;

  const [form, setForm] = useState({
    tokenSymbol: "",
    tokenMint: "",
    tokenName: "",
    entryPriceUsd: "",
    invalidationPriceUsd: "",
    targetPriceUsd: "",
    sizeBand: "medium",
    horizon: "swing",
    thesis: "",
    visibility: "public",
    circleId: "",
    liquidityUsd: "250000",
    paidPromotion: false,
    promotionNote: "",
  });
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // Only circles you belong to: the API rejects posting into anyone else's.
  const myCircles = boot.circles.filter((circle) => boot.myCircleIds?.includes(circle.id));

  const set = (key: keyof typeof form, value: any) => setForm((f) => ({ ...f, [key]: value }));

  const entry = Number(form.entryPriceUsd);
  const stop = Number(form.invalidationPriceUsd);
  const stopValid = entry > 0 && stop > 0 && stop < entry;
  const stopPct = stopValid ? ((stop - entry) / entry) * 100 : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors([]);
    try {
      const res = await fetch("/api/calls", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...form,
          entryPriceUsd: Number(form.entryPriceUsd),
          invalidationPriceUsd: Number(form.invalidationPriceUsd),
          targetPriceUsd: form.targetPriceUsd ? Number(form.targetPriceUsd) : null,
          liquidityUsd: Number(form.liquidityUsd),
          circleId: form.circleId || null,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setErrors(body.details ?? [body.error ?? "could not post the call"]);
        return;
      }
      navigate(`/call/${body.call.id}`);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : "network error"]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-[760px]">
      <header className="border-b border-line pb-4">
        <h1 className="text-[22px] font-semibold tracking-[-0.015em] text-ink">Post a call</h1>
        <p className="mt-1 max-w-xl text-[12.5px] leading-relaxed text-muted">
          A call is not a tweet. Thesis, horizon and invalidation are mandatory, and the invalidation
          must sit below entry — otherwise it is decoration, not risk management.
        </p>
        <p className="mt-1.5 text-[11.5px] text-faint">
          Posting as <span className="text-muted">@{me.handle}</span>. Anything you post here is
          permanent, including the losses.
        </p>
      </header>

      {errors.length > 0 && (
        <div className="mt-4 rounded-xl border border-danger/30 bg-danger/[0.06] px-3.5 py-3">
          <div className="text-[11px] font-medium uppercase tracking-[0.09em] text-danger">Not accepted</div>
          <ul className="mt-1.5 space-y-0.5">
            {errors.map((err) => (
              <li key={err} className="text-[12px] leading-relaxed text-danger/90">
                · {err}
              </li>
            ))}
          </ul>
        </div>
      )}

      <form onSubmit={submit} className="mt-4 space-y-4">
        <Card className="p-4">
          <SectionLabel>The token</SectionLabel>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Ticker">
              <input
                value={form.tokenSymbol}
                onChange={(e) => set("tokenSymbol", e.target.value.toUpperCase())}
                placeholder="JUP"
                className="input"
              />
            </Field>
            <Field label="Name">
              <input
                value={form.tokenName}
                onChange={(e) => set("tokenName", e.target.value)}
                placeholder="Jupiter"
                className="input"
              />
            </Field>
            <Field label="Mint address" className="sm:col-span-2" hint="Base58 Solana mint">
              <input
                value={form.tokenMint}
                onChange={(e) => set("tokenMint", e.target.value)}
                placeholder="JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN"
                className="input num"
              />
            </Field>
          </div>
        </Card>

        <Card className="p-4">
          <SectionLabel>The position</SectionLabel>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Field label="Entry (USD)">
              <input
                value={form.entryPriceUsd}
                onChange={(e) => set("entryPriceUsd", e.target.value)}
                inputMode="decimal"
                placeholder="1.12"
                className="input num"
              />
            </Field>
            <Field label="Invalidation (USD)" hint={stopPct != null ? `${stopPct.toFixed(1)}% below entry` : "required"}>
              <input
                value={form.invalidationPriceUsd}
                onChange={(e) => set("invalidationPriceUsd", e.target.value)}
                inputMode="decimal"
                placeholder="1.03"
                className="input num"
              />
            </Field>
            <Field label="Target (USD)" hint="optional">
              <input
                value={form.targetPriceUsd}
                onChange={(e) => set("targetPriceUsd", e.target.value)}
                inputMode="decimal"
                placeholder="1.41"
                className="input num"
              />
            </Field>
            <Field label="Size band" hint="a band, never an exact amount" htmlFor="size-band">
              <select id="size-band" value={form.sizeBand} onChange={(e) => set("sizeBand", e.target.value)} className="input">
                {BANDS.map((b) => (
                  <option key={b.value} value={b.value}>
                    {b.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Horizon" htmlFor="horizon">
              <select id="horizon" value={form.horizon} onChange={(e) => set("horizon", e.target.value)} className="input">
                {HORIZONS.map((h) => (
                  <option key={h.value} value={h.value}>
                    {h.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Liquidity (USD)" hint="below $50k will not count">
              <input
                value={form.liquidityUsd}
                onChange={(e) => set("liquidityUsd", e.target.value)}
                inputMode="numeric"
                className="input num"
              />
            </Field>
          </div>
        </Card>

        <Card className="p-4">
          <SectionLabel>The thesis</SectionLabel>
          <div className="mt-3">
            <textarea
              value={form.thesis}
              onChange={(e) => set("thesis", e.target.value)}
              rows={6}
              placeholder="Why this setup, why now, what would prove you wrong. No ticker spam."
              className="input resize-y leading-relaxed"
            />
            <div className="mt-1.5 flex items-center justify-between text-[11px]">
              <span className={form.thesis.trim().length < MIN_THESIS ? "text-faint" : "text-accent"}>
                {form.thesis.trim().length} / {MIN_THESIS} characters minimum
              </span>
              {form.thesis.trim().length > 0 && form.thesis.trim().length < MIN_THESIS && (
                <span className="text-warn">{MIN_THESIS - form.thesis.trim().length} more</span>
              )}
            </div>
          </div>
        </Card>

        <Card className="p-4">
          <SectionLabel>Visibility and disclosure</SectionLabel>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Who sees this" htmlFor="visibility">
              <select id="visibility" value={form.visibility} onChange={(e) => set("visibility", e.target.value)} className="input">
                <option value="public">Public feed</option>
                <option value="circle">Circle only</option>
                <option value="private">Private (only me)</option>
              </select>
            </Field>
            <Field
              label="Circle"
              hint={form.visibility === "circle" ? "required for circle-only calls" : "optional — counts toward that circle's consensus"}
              htmlFor="circle-id"
            >
              <select id="circle-id" value={form.circleId} onChange={(e) => set("circleId", e.target.value)} className="input">
                <option value="">No circle</option>
                {myCircles.map((circle) => (
                  <option key={circle.id} value={circle.id}>
                    {circle.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <label className="mt-3 flex items-start gap-2.5 rounded-lg border border-line bg-white/[0.02] px-3 py-2.5">
            <input
              type="checkbox"
              checked={form.paidPromotion}
              onChange={(e) => set("paidPromotion", e.target.checked)}
              className="mt-0.5"
            />
            <span>
              <span className="block text-[12.5px] text-ink">This is paid promotion</span>
              <span className="block text-[11px] leading-snug text-faint">
                Must be tagged here. Untagged paid promotion is a bannable offence.
              </span>
            </span>
          </label>

          {form.paidPromotion && (
            <div className="mt-2.5">
              <Field label="Who paid, and what for">
                <input
                  value={form.promotionNote}
                  onChange={(e) => set("promotionNote", e.target.value)}
                  placeholder="Growth team, monthly retainer, position unchanged"
                  className="input"
                />
              </Field>
            </div>
          )}
        </Card>

        <div className="flex items-center justify-between gap-3 pb-4">
          <p className="max-w-md text-[11px] leading-relaxed text-faint">
            Posting opens the call trail immediately. Exits and reductions will be posted
            automatically and cannot be deleted.
          </p>
          <button
            type="submit"
            disabled={busy}
            className="shrink-0 rounded-lg bg-accent px-4 py-2 text-[13px] font-medium text-black transition-colors hover:bg-accent/90 focus-ring disabled:opacity-60"
          >
            {busy ? "Posting…" : "Publish call"}
          </button>
        </div>
      </form>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="text-[10px] font-medium uppercase tracking-[0.09em] text-faint">{children}</div>;
}

function Field({
  label,
  hint,
  children,
  className = "",
  htmlFor,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <label className={`block ${className}`} htmlFor={htmlFor}>
      <span className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-[11.5px] text-muted">{label}</span>
        {hint && <span className="text-[10px] text-faint">{hint}</span>}
      </span>
      {children}
    </label>
  );
}
