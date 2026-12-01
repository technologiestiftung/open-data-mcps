# ABOUTME: Dockerfile for Berlin Open Data MCP standalone HTTP server
# ABOUTME: Includes Chrome dependencies for Puppeteer-based data fetching

FROM node:26.14.0-bookworm-slim

# Install Chrome dependencies for Puppeteer
RUN apt-get update && apt-get install -y \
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
    lsb-release \
    unzip \
    wget \
    xdg-utils \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/berlin-open-data-mcp/package.json ./apps/berlin-open-data-mcp/
RUN npm install --global --allow-scripts=pnpm "$(node -p "require('./package.json').packageManager")" \
    && pnpm install --frozen-lockfile

COPY apps/berlin-open-data-mcp ./apps/berlin-open-data-mcp
WORKDIR /app/apps/berlin-open-data-mcp
RUN pnpm run build

EXPOSE 8080

ENV PORT=8080
CMD ["node", "dist/http-server.js"]
