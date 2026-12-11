/**
 * Verified mint → pool map, so a cold start can draw charts without spending
 * its first GeckoTerminal call on pool discovery.
 *
 * The free candle tier allows roughly five calls before it throttles, so
 * skipping discovery matters: 11 saved calls is the difference between charts
 * appearing in two minutes and five.
 *
 * These were resolved through GeckoTerminal's own token index and each one was
 * checked to be *base-token-correct* — the deepest pool for SOL was a
 * `MONERO / SOL` pool, which would have drawn SOL's chart upside down.
 *
 * `pool-cache.json` (written at runtime) takes precedence; unknown mints are
 * still resolved live, so this list only has to be warm, not complete. Values
 * other than the pool address are the reserves observed at resolution time and
 * are replaced the first time the pool is used.
 */
export interface SeedPool {
  pool: string;
  symbol: string;
  dex: string;
  liquidityUsd: number;
  priceUsd: number;
}

export const SEED_POOLS: Record<string, SeedPool> = {
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: {
    pool: "C8Gr6AUuq9hEdSYJzoEpNcdjpojPZwqG5MtQbeouNNwg",
    symbol: "JUP",
    dex: "meteora",
    liquidityUsd: 0,
    priceUsd: 0,
  },
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: {
    pool: "EP2ib6dYdEeqD8MfE2ezHCxX3kP3K2eLKkirfPm5eyMx",
    symbol: "$WIF",
    dex: "raydium",
    liquidityUsd: 3_268_497,
    priceUsd: 0,
  },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: {
    pool: "31p1hptjhFo6ZD8oBqkfutNXQKGGPyi7YcEAfsyKW777",
    symbol: "Bonk",
    dex: "meteora",
    liquidityUsd: 0,
    priceUsd: 0,
  },
  jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL: {
    pool: "G2FiE1yn9N9ZJx5e1E2LxxMnHvb1H3hCuHLPfKJ98smA",
    symbol: "JTO",
    dex: "orca",
    liquidityUsd: 0,
    priceUsd: 0,
  },
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: {
    pool: "9n3dSLrERZQp95dHXywft7xV8D8xnGFLaUHtEhQVaXaC",
    symbol: "PYTH",
    dex: "raydium-clmm",
    liquidityUsd: 0,
    priceUsd: 0,
  },
  "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R": {
    pool: "6UmmUiYoBjSrhakAobJw8BvkmJtDVxaeBtbt7rxWo1mg",
    symbol: "RAY",
    dex: "raydium",
    liquidityUsd: 0,
    priceUsd: 0,
  },
  orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE: {
    pool: "2p7nYbtPBgtmY69NsE8DAW6szpRJn7tQvDnqvoEWQvjY",
    symbol: "ORCA",
    dex: "orca",
    liquidityUsd: 0,
    priceUsd: 0,
  },
  "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv": {
    pool: "FAqh648xeeaTqL7du49sztp9nfj5PjRQrfvaMccyd9cz",
    symbol: "PENGU",
    dex: "orca",
    liquidityUsd: 0,
    priceUsd: 0,
  },
  "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr": {
    pool: "FRhB8L7Y9Qq41qZXYLtC2nw8An1RJfLLxRF2x9RwLLMo",
    symbol: "POPCAT",
    dex: "raydium",
    liquidityUsd: 0,
    priceUsd: 0,
  },
  MEW1gQWJ3nEXg2qgERiKu7FAFj79PHvQVREQUzScPP5: {
    pool: "879F697iuDJGMevRkRcnW21fcXiAeLJK1ffsw2ATebce",
    symbol: "MEW",
    dex: "raydium",
    liquidityUsd: 0,
    priceUsd: 0,
  },
  TNSRxcUxoT9xBG3de7PiJyTDYu7kskLqcpddxnEJAS6: {
    pool: "239mYnB7VDhtTe4WeXUqDUBKJ1RooTvyJofqkk9SFXir",
    symbol: "TNSR",
    dex: "meteora",
    liquidityUsd: 0,
    priceUsd: 0,
  },
};
