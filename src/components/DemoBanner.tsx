export function DemoBanner() {
  return (
    <div className="bg-warn-dim text-warn border border-warn px-4 py-2 flex items-center gap-2">
      <span className="text-[10px] font-bold uppercase tracking-[0.09em]">
        DEMO MODE
      </span>
      Seeded dummy data (resets every 24h). Devnet only; no real SOL moves.
    </div>
  );
}
