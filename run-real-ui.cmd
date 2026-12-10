@echo off
set VITE_API_PORT=3023
set VITE_DEMO_MODE=
bun run dev:web --port 5173 --host
