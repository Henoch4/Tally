import { wipe } from "./db.ts";

/**
 * Demo mode: wipe + seed deterministic demo data on server boot,
 * then reseed every 24h so the demo stays clean while running.
 *
 * seed.ts executes its seeding logic at module level (top-level await),
 * so we dynamic-import it after wipe() to control ordering.
 */
export async function runDemo(): Promise<void> {
  wipe();
  await import("./seed.ts");
  console.log("[demo] seeded dummy data");
}

// 24-hour auto-reset so the demo stays clean while running.
const RESET_INTERVAL_MS = 24 * 60 * 60 * 1000;
setInterval(() => {
  wipe();
  void import("./seed.ts").catch((err) => console.error("[demo] reseed failed:", err));
}, RESET_INTERVAL_MS);
console.log("[demo] auto-reset enabled every 24h");
