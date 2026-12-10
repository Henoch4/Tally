@echo off
set PORT=3040
set TALLY_DB=data/tally.demo.db
set DEMO_MODE=1
set SOLANA_NETWORK=devnet
bun run server/index.ts
