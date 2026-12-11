# ABOUTME: Dockerfile for Datawrapper MCP standalone HTTP server
# ABOUTME: Packages production dependencies separately from build tools

FROM node:26.14.0-bookworm-slim AS base
WORKDIR /app

FROM base AS tooling
COPY package.json ./
RUN npm install --global --allow-scripts=pnpm "$(node -p "require('./package.json').packageManager")"
COPY pnpm-workspace.yaml pnpm-lock.yaml ./
COPY .husky/install.mjs ./.husky/
COPY packages/mcp-http/package.json ./packages/mcp-http/
COPY apps/datawrapper-mcp/package.json ./apps/datawrapper-mcp/

FROM tooling AS dependencies
RUN --mount=type=cache,id=open-data-pnpm,target=/pnpm/store,sharing=locked \
    pnpm install --store-dir /pnpm/store --frozen-lockfile

FROM dependencies AS build
COPY packages/mcp-http/tsconfig.json packages/mcp-http/tsconfig.build.json ./packages/mcp-http/
COPY packages/mcp-http/src ./packages/mcp-http/src
RUN pnpm --filter @technologiestiftung/mcp-http run build
COPY apps/datawrapper-mcp/tsconfig.json apps/datawrapper-mcp/tsconfig.build.json ./apps/datawrapper-mcp/
COPY apps/datawrapper-mcp/src ./apps/datawrapper-mcp/src
WORKDIR /app/apps/datawrapper-mcp
RUN pnpm run build

FROM tooling AS production-dependencies
RUN --mount=type=cache,id=open-data-pnpm,target=/pnpm/store,sharing=locked \
    pnpm install --store-dir /pnpm/store --prod --frozen-lockfile

FROM base AS runtime
ENV NODE_ENV=production PORT=8080
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=production-dependencies /app/packages/mcp-http ./packages/mcp-http
COPY --from=build /app/packages/mcp-http/dist ./packages/mcp-http/dist
COPY --from=production-dependencies /app/apps/datawrapper-mcp/node_modules ./apps/datawrapper-mcp/node_modules
COPY --from=production-dependencies /app/apps/datawrapper-mcp/package.json ./apps/datawrapper-mcp/
COPY --from=build /app/apps/datawrapper-mcp/dist ./apps/datawrapper-mcp/dist
COPY apps/datawrapper-mcp/data ./apps/datawrapper-mcp/data
WORKDIR /app/apps/datawrapper-mcp

EXPOSE 8080
CMD ["node", "dist/http-server.js"]
