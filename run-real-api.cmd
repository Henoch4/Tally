@echo off
set PORT=3023
set TALLY_DB=data/tally.db
set SOLANA_NETWORK=devnet
bun run server/index.ts
