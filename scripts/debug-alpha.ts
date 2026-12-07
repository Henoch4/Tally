import { q } from "../server/db.ts";
import { detectCircleAlpha } from "../server/domain/circleAlpha.ts";

const calls = q.publicCalls();
const ids = new Map(q.identities().map((i) => [i.id, i]));

console.log("public calls:", calls.length);
console.log(
  "JUP calls:",
  calls
    .filter((c) => c.tokenSymbol === "JUP")
    .map((c) => ({
      status: c.status,
      author: ids.get(c.authorId)?.handle,
      visibility: c.visibility,
      entryAt: new Date(c.entryAt).toISOString(),
    })),
);

const signals = detectCircleAlpha(calls, ids);
console.log("signals:", signals.map((s) => [s.tokenSymbol, s.memberCount, s.windowHours]));

const byToken = new Map<string, Set<string>>();
for (const call of calls) {
  if (call.status === "invalidated") continue;
  const set = byToken.get(call.tokenSymbol) ?? new Set();
  set.add(call.authorId);
  byToken.set(call.tokenSymbol, set);
}
console.log(
  "distinct authors per token:",
  [...byToken.entries()].map(([t, s]) => `${t}:${s.size}`).join(" "),
);
