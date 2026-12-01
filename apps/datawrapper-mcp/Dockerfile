# ABOUTME: Dockerfile for Datawrapper MCP standalone HTTP server
# ABOUTME: Lightweight image for visualization chart creation service

FROM node:26.14.0-bookworm-slim

WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/datawrapper-mcp/package.json ./apps/datawrapper-mcp/
RUN npm install --global --allow-scripts=pnpm "$(node -p "require('./package.json').packageManager")" \
    && pnpm install --frozen-lockfile

COPY apps/datawrapper-mcp ./apps/datawrapper-mcp
WORKDIR /app/apps/datawrapper-mcp
RUN pnpm run build

EXPOSE 8080

ENV PORT=8080
CMD ["node", "dist/http-server.js"]
