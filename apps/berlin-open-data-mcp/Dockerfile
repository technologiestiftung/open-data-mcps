# ABOUTME: Dockerfile for Berlin Open Data MCP standalone HTTP server
# ABOUTME: Includes Chrome dependencies for Puppeteer-based data fetching

FROM node:26.14.0-bookworm-slim AS base
WORKDIR /app

FROM base AS tooling
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    unzip \
    && rm -rf /var/lib/apt/lists/*
COPY package.json ./
RUN npm install --global --allow-scripts=pnpm "$(node -p "require('./package.json').packageManager")"
COPY pnpm-workspace.yaml pnpm-lock.yaml ./
COPY .husky/install.mjs ./.husky/
COPY packages/mcp-http/package.json ./packages/mcp-http/
COPY apps/berlin-open-data-mcp/package.json ./apps/berlin-open-data-mcp/

FROM tooling AS dependencies
RUN --mount=type=cache,id=open-data-pnpm,target=/pnpm/store,sharing=locked \
    PUPPETEER_SKIP_DOWNLOAD=true pnpm install --store-dir /pnpm/store --frozen-lockfile

FROM dependencies AS build
COPY packages/mcp-http/tsconfig.json packages/mcp-http/tsconfig.build.json ./packages/mcp-http/
COPY packages/mcp-http/src ./packages/mcp-http/src
RUN pnpm --filter @technologiestiftung/mcp-http run build
ENV PUPPETEER_CACHE_DIR=/opt/puppeteer
WORKDIR /app/apps/berlin-open-data-mcp
RUN pnpm exec puppeteer browsers install chrome
COPY apps/berlin-open-data-mcp/tsconfig.json apps/berlin-open-data-mcp/tsconfig.build.json ./
COPY apps/berlin-open-data-mcp/src ./src
RUN pnpm run build

FROM tooling AS production-dependencies
RUN --mount=type=cache,id=open-data-pnpm,target=/pnpm/store,sharing=locked \
    PUPPETEER_SKIP_DOWNLOAD=true pnpm install --store-dir /pnpm/store --prod --frozen-lockfile

FROM base AS runtime
# Install Chrome dependencies for Puppeteer
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libc6 \
    libcairo2 \
    libcups2 \
    libdbus-1-3 \
    libexpat1 \
    libfontconfig1 \
    libgbm1 \
    libgcc1 \
    libglib2.0-0 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libstdc++6 \
    libx11-6 \
    libx11-xcb1 \
    libxcb1 \
    libxcomposite1 \
    libxcursor1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxi6 \
    libxrandr2 \
    libxrender1 \
    libxss1 \
    libxtst6 \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PORT=8080 PUPPETEER_CACHE_DIR=/opt/puppeteer
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=production-dependencies /app/packages/mcp-http ./packages/mcp-http
COPY --from=build /app/packages/mcp-http/dist ./packages/mcp-http/dist
COPY --from=production-dependencies /app/apps/berlin-open-data-mcp/node_modules ./apps/berlin-open-data-mcp/node_modules
COPY --from=production-dependencies /app/apps/berlin-open-data-mcp/package.json ./apps/berlin-open-data-mcp/
COPY --from=build /app/apps/berlin-open-data-mcp/dist ./apps/berlin-open-data-mcp/dist
COPY --from=build /opt/puppeteer /opt/puppeteer
COPY apps/berlin-open-data-mcp/data ./apps/berlin-open-data-mcp/data
WORKDIR /app/apps/berlin-open-data-mcp

EXPOSE 8080
CMD ["node", "dist/http-server.js"]
