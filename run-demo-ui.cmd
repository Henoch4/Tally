@echo off
set VITE_API_PORT=3040
set VITE_DEMO_MODE=1
bun run dev:web --port 5174 --host
