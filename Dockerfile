FROM oven/bun:1.3.14
WORKDIR /app

# Install dependencies
COPY package.json ./
RUN bun install

# Copy source and build frontend
COPY . .
ENV VITE_DEMO_MODE=1
RUN bun run build

# Runtime configuration
ENV TALLY_DB=/var/data/tally.demo.db
ENV DEMO_MODE=1
ENV TALLY_DEMO_SWITCH=1
ENV SOLANA_NETWORK=devnet
ENV SOLANA_RPC_URL=https://api.devnet.solana.com
ENV PORT=10000

EXPOSE 10000
CMD ["bun", "run", "server/index.ts"]
