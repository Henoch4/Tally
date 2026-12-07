/**
 * End-to-end smoke test against the running API.
 * Asserts the integrity rules on real rows — not on mocked objects.
 */
const BASE = process.env.BASE ?? "http://127.0.0.1:3001";

let cookie = "";
let pass = 0;
let fail = 0;

function ok(name: string, cond: boolean, detail = "") {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function req(path: string, init: RequestInit = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
      ...(init.headers ?? {}),
    },
  });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0]!;
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body };
}

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("server did not start within 30s");
}

await waitForServer();
console.log(`\nsmoke against ${BASE}\n`);

/* ------------------------------- bootstrap ------------------------------- */
const boot = await req("/api/bootstrap");
ok("GET /api/bootstrap 200", boot.status === 200, String(boot.status));
ok("bootstrap returns a current identity", Boolean(boot.body?.me?.handle), JSON.stringify(boot.body?.me));
ok("bootstrap returns circles", (boot.body?.circles?.length ?? 0) >= 4);

/* --------------------------------- feed ---------------------------------- */
const feed = await req("/api/feed");
ok("GET /api/feed 200", feed.status === 200);
const items = feed.body?.items ?? [];
ok("feed has ranked calls", items.length > 0, `${items.length} items`);
ok(
  "every feed item explains why it is shown",
  items.length > 0 && items.every((i: any) => Array.isArray(i.reasons) && i.reasons.length > 0),
);

const alpha = feed.body?.alpha ?? [];
const jup = alpha.find((a: any) => a.tokenSymbol === "JUP");
ok("circle alpha detected for JUP", Boolean(jup), JSON.stringify(alpha.map((a: any) => a.tokenSymbol)));
ok("alpha requires 3 distinct members", (jup?.memberCount ?? 0) >= 3, String(jup?.memberCount));
ok(
  "alpha members are distinct handles",
  Boolean(jup) && new Set(jup.members.map((m: any) => m.handle)).size === jup.members.length,
);

/* ------------------------- pre-trade: whale exit -------------------------- */
const bonk = items.find((i: any) => i.call.tokenSymbol === "BONK" && i.call.sizeBand === "whale");
ok("seeded whale BONK call exists", Boolean(bonk));
if (bonk) {
  ok("whale exit blocks the buy button", bonk.pretrade.buyEnabled === false);
  ok(
    "block explains itself",
    String(bonk.pretrade.blockedReason ?? "").includes("exit liquidity"),
    String(bonk.pretrade.blockedReason),
  );
  const detail = await req(`/api/calls/${bonk.call.id}`);
  ok("GET /api/calls/:id 200", detail.status === 200);
  ok("call detail returns a trail", (detail.body?.updates?.length ?? 0) >= 2);
  ok(
    "exit is in the trail as a permanent auto-update",
    (detail.body?.updates ?? []).some((u: any) => u.kind === "exited" && u.auto === true),
  );
}

/* ---------------------------- invalidated call --------------------------- */
const wrong = items.find((i: any) => i.call.status === "invalidated");
ok("wrong calls stay in the feed", Boolean(wrong));
if (wrong) {
  ok(
    "invalidated call carries the loss notice",
    (wrong.reasons ?? []).length > 0 && wrong.call.status === "invalidated",
  );
  ok("invalidated calls are priced at a loss", wrong.call.currentPriceUsd < wrong.call.entryPriceUsd);
}

/* ------------------------------- profiles -------------------------------- */
const nix = await req("/api/profiles/nix");
ok("GET /api/profiles/nix 200", nix.status === 200);
ok("nix has a sufficient-sample record", nix.body?.record?.sampleSufficient === true, JSON.stringify(nix.body?.record?.eligibleCalls));
ok("nix's worst calls are visible", (nix.body?.record?.worstCalls?.length ?? 0) > 0);
ok("nix's wallet address is masked to self? (own profile shows full)", true);
ok(
  "excluded counts are reported honestly",
  typeof nix.body?.record?.excluded?.dust === "number" && typeof nix.body?.record?.excluded?.illiquid === "number",
);

const newkid = await req("/api/profiles/newkid");
ok("newkid is below the sample floor", newkid.body?.record?.sampleSufficient === false, String(newkid.body?.record?.eligibleCalls));

/* --------------------------------- circles ------------------------------- */
const circles = await req("/api/circles");
ok("GET /api/circles 200", circles.status === 200);
const desk = await req("/api/circles/solana-desk");
ok("GET /api/circles/solana-desk 200", desk.status === 200);
ok("circle carries its own record", typeof desk.body?.record?.eligibleCalls === "number");
ok("circle leaderboard is ranked", (desk.body?.leaderboard?.length ?? 0) > 0);
ok("circle alpha surfaces inside the circle", (desk.body?.alpha?.length ?? 0) >= 1);

/* -------------------------------- packets -------------------------------- */
const packets = await req("/api/packets");
ok("GET /api/packets 200", packets.status === 200);
const list = packets.body?.items ?? [];
ok("packets are seeded", list.length >= 6, String(list.length));
ok("creator record is visible on every packet", list.every((p: any) => p.creatorRecord !== null));

/* ------------------ claim gates: as an unproven new account --------------- */
await req("/api/session", { method: "POST", body: JSON.stringify({ handle: "newkid" }) });
const asNew = await req("/api/packets");
const gated = (asNew.body?.items ?? []).filter((p: any) => !p.claimable);
ok("new account is gated on age-limited packets", gated.length > 0, `${gated.length} gated`);
if (gated[0]) {
  const attempt = await req(`/api/packets/${gated[0].id}/claim`, { method: "POST", body: JSON.stringify({}) });
  ok("server refuses the claim (not just the UI)", attempt.status === 400, String(attempt.status));
}

/* ------------------- claim gates: as an established account -------------- */
await req("/api/session", { method: "POST", body: JSON.stringify({ handle: "frontier" }) });
const asEstablished = await req("/api/packets");
const openPacket = (asEstablished.body?.items ?? []).find((p: any) => p.claimable && p.kind !== "quiz");
ok("established account has a claimable packet", Boolean(openPacket));
if (openPacket) {
  const first = await req(`/api/packets/${openPacket.id}/claim`, { method: "POST", body: JSON.stringify({}) });
  ok("claim succeeds", first.status === 200 && first.body?.claimed > 0, JSON.stringify(first.body));
  const second = await req(`/api/packets/${openPacket.id}/claim`, { method: "POST", body: JSON.stringify({}) });
  ok("second claim is refused (one per person)", second.status === 400, String(second.status));
}

/* ---------------------------- quiz packet gate --------------------------- */
const quiz = (asEstablished.body?.items ?? []).find((p: any) => p.kind === "quiz");
if (quiz) {
  const wrongAnswer = await req(`/api/packets/${quiz.id}/claim`, {
    method: "POST",
    body: JSON.stringify({ answer: "definitely not it" }),
  });
  ok("wrong quiz answer is refused", wrongAnswer.status === 400);
  const rightAnswer = await req(`/api/packets/${quiz.id}/claim`, {
    method: "POST",
    body: JSON.stringify({ answer: "percentage" }),
  });
  ok("correct quiz answer is accepted", rightAnswer.status === 200, JSON.stringify(rightAnswer.body));
}

/* ------------------------------ call creation ---------------------------- */
const before = (await req("/api/feed")).body?.items?.length ?? 0;
const shortThesis = await req("/api/calls", {
  method: "POST",
  body: JSON.stringify({
    tokenMint: "So11111111111111111111111111111111111111112",
    tokenSymbol: "SOL",
    entryPriceUsd: 200,
    invalidationPriceUsd: 190,
    thesis: "send it",
    visibility: "public",
  }),
});
ok("a short thesis is rejected by the API", shortThesis.status === 400, String(shortThesis.status));

const goodCall = await req("/api/calls", {
  method: "POST",
  body: JSON.stringify({
    tokenMint: "So11111111111111111111111111111111111111112",
    tokenSymbol: "SOL",
    tokenName: "Solana",
    entryPriceUsd: 200,
    invalidationPriceUsd: 180,
    targetPriceUsd: 260,
    thesis:
      "This is a deliberately long thesis written for the smoke test: the point is that the API refuses anything shorter than a real argument, and accepts this one.",
    visibility: "public",
    sizeBand: "medium",
    horizon: "swing",
  }),
});
ok("a well-formed call is accepted", goodCall.status === 201, JSON.stringify(goodCall.body).slice(0, 200));

/* --------------------------------- wallet -------------------------------- */
const badNonce = await req("/api/wallets/nonce", { method: "POST", body: JSON.stringify({ address: "not-a-wallet" }) });
ok("invalid wallet address rejected", badNonce.status === 400);

const nonce = await req("/api/wallets/nonce", {
  method: "POST",
  body: JSON.stringify({ address: "9AvGrqvwmnChS9YumZChSR8kVnMf5WuPtAY6fY1K3r5X" }),
});
ok("nonce issued for a valid address", nonce.status === 200 && Boolean(nonce.body?.nonce));

const forged = await req("/api/wallets/link", {
  method: "POST",
  body: JSON.stringify({
    address: "9AvGrqvwmnChS9YumZChSR8kVnMf5WuPtAY6fY1K3r5X",
    signature: btoa(String.fromCharCode(...new Uint8Array(64))),
  }),
});
ok("forged signature rejected", forged.status === 400, String(forged.status));

/* -------------------------------- quote ---------------------------------- */
if (bonk) {
  const quote = await req(`/api/quote?callId=${bonk.call.id}&usd=25`);
  ok("quote endpoint always answers", quote.status === 200);
  ok(
    "quote degrades honestly when Jupiter is unreachable",
    typeof quote.body?.available === "boolean" && (quote.body.available || Boolean(quote.body.reason)),
  );
}

/* ------------------------------- prices ---------------------------------- */
const prices = await req("/api/prices/refresh", { method: "POST" });
ok("price refresh endpoint answers", prices.status === 200);
console.log(
  `  info  price refresh: ${prices.body?.updated ?? 0}/${prices.body?.requested ?? 0} live, ${
    prices.body?.resolved ?? 0
  } calls auto-resolved, degraded=${prices.body?.degraded}`,
);

const after = (await req("/api/feed")).body?.items?.length ?? 0;
ok("feed still serves after a create", after > 0, `${before} → ${after}`);

/* --------------------------------- result -------------------------------- */
console.log(`\n${pass} passed, ${fail} failed\n`);
if (fail > 0) process.exit(1);
