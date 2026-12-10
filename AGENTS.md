<!-- ABOUTME: Guides development and verification of the two MCP applications. -->
<!-- ABOUTME: Records workspace commands, transport constraints, and private agent-state rules. -->

# Repository instructions

## Purpose and layout

This pnpm workspace contains two independently runnable TypeScript MCP servers:

- `apps/berlin-open-data-mcp`: Berlin dataset search, fetching, sampling, aggregation, and geodata processing. API/query logic, format readers, WFS support, and Puppeteer browser fetching live in `src/`; lookup datasets live in `data/`.
- `apps/datawrapper-mcp`: Datawrapper chart and map creation, inspection, updates, deletion, and PNG export. Tool handlers, schemas, API client, chart builder, and styling live in `src/`; geographic lookup data lives in `data/`.
- Each app has `src/tests/`, `tsconfig.json`, a README, and a Dockerfile. Compiled output goes to its `dist/` directory.
- Root configuration owns workspace tooling, formatting, linting, hooks, and releases. `scripts/` contains release orchestration and its tests; `.github/workflows/test.yml` defines CI and image publication.

Read the root README and the relevant app README for feature details. Check actual package scripts and configuration before copying commands from examples.

## Setup and commands

Run from the repository root unless stated otherwise. `mise.toml` pins Node.js `26.14.0` and pnpm `12.25.1`; use those tools rather than a system runtime.

Render deployments use the application package metadata to select Node.js. Keep the `engines.node` and `engines.pnpm` fields in both application `package.json` files aligned with the root package and `mise.toml` whenever updating the toolchain.

```sh
mise trust
mise install
# Only if a local .env does not already exist:
cp .env.example .env
mise exec -- pnpm install --frozen-lockfile
```

Mise loads the root `.env`, including for commands run from app directories. The applications do not load environment files themselves; production runtimes must supply environment variables. Keep credentials out of tracked files.

| Task                       | Command after `mise exec --`                    |
| -------------------------- | ----------------------------------------------- |
| Build both apps            | `pnpm run build`                                |
| Build Berlin only          | `pnpm run build:bod-mcp`                        |
| Build Datawrapper only     | `pnpm run build:datawrapper`                    |
| Regular app tests          | `pnpm test`                                     |
| Berlin regular tests       | `pnpm --filter berlin-opendata-mcp-server test` |
| Datawrapper regular tests  | `pnpm --filter datawrapper-mcp test`            |
| Release verification       | `pnpm run test:release`                         |
| Lint                       | `pnpm run lint`                                 |
| Formatting check           | `pnpm run format:check`                         |
| Check a documentation file | `pnpm exec prettier --check AGENTS.md`          |

Berlin's build installs Chrome through Puppeteer before compiling. Dependency installation also depends on the versioned SheetJS CDN tarball recorded in the lockfile. Account for these network requirements when diagnosing setup failures.

Add dependencies with pnpm and `--save-exact`; keep the workspace lockfile consistent. Do not edit generated `dist/` output.

## Code and transports

- Both apps use strict TypeScript with ESM/NodeNext. Relative source imports use `.ts`; compilation rewrites them to `.js`. Keep syntax compatible with Node's direct TypeScript execution and `erasableSyntaxOnly`.
- Tool registration and handlers live in each app's `src/index.ts`; input validation lives in `src/schemas.ts`. HTTP transport entrypoints are `src/http-server.ts`.
- Berlin supports stdio via its `start`/`dev` scripts. Keep stdout reserved for MCP protocol messages in stdio mode; send diagnostics to stderr. Datawrapper's supported start script is HTTP, not stdio.
- HTTP uses Streamable HTTP at `/mcp`, with `/health` for health checks. Initialization creates a session; subsequent requests use `mcp-session-id`. GET `/mcp` returns 405: do not assume an SSE endpoint exists.
- Datawrapper tools accept `api_key` per call, not a server-wide API token. Chart publishing is manual in Datawrapper; the MCP server does not expose a publishing tool.

Build first, then start HTTP servers in separate terminals:

```sh
mise exec -- pnpm run start:bod-mcp
mise exec -- env PORT=3001 pnpm run start:datawrapper
```

Both default to port 3000 outside containers; use `PORT` to avoid conflicts. For Berlin source development, use `mise exec -- pnpm --filter berlin-opendata-mcp-server run dev:http` or `run dev` for stdio.

## Verification

- Tests use Vitest. Regular `pnpm test` excludes Berlin's `search.integration.test.ts`; Datawrapper includes `src/tests/**/*.test.ts`. Regular tests do not require Datawrapper credentials or create live charts.
- Run live Berlin tests explicitly with `mise exec -- pnpm --filter berlin-opendata-mcp-server run test:integration`. They call the real portal and run in a separate, non-blocking CI job because availability and firewall behavior can vary.
- Standalone Datawrapper API checks such as `src/tests/test-choropleth-integration.ts` are outside the regular test pattern, require `DATAWRAPPER_API_TOKEN`, and can create real charts. They are not routine credential-free tests.
- For executable changes, reproduce failures and run focused tests, then the relevant build, regular tests, and lint checks. Run `test:release` when changing release behavior. Documentation-only changes need direct accuracy review, not application suites or tests asserting document contents.
- Preserve surrounding formatting and avoid unrelated reformatting. Prettier uses the root configuration (two spaces, single quotes, semicolons), formats supported staged files, and runs as a blocking CI check. ESLint uses Unicorn's unopinionated preset and Babel for TypeScript parsing; app builds perform TypeScript checking.
- Local installs enable Husky's pre-commit hook, which runs Prettier formatting on supported staged files followed by non-mutating ESLint checks on staged JavaScript and TypeScript through lint-staged and mise. Keep hooks enabled.

## CI and releases

CI checks action locking, builds, regular tests, release verification, lint, formatting, and both production Docker images. If changing workflow action references, regenerate `.github/workflows/actions.lock` with `gh actions-lock` and verify with `gh actions-lock --verify`.

Use Conventional Commits. After blocking CI checks on `main`, semantic-release determines one repository-wide version: `fix` produces a patch, `feat` a minor, and breaking changes a major. Documentation/chore commits alone do not release; documentation-only commits use `[skip ci]`.

Release configuration lives in `release.config.mjs` and `scripts/release*.mjs`. Releases synchronize the root and both app package versions, create a `vX.Y.Z` tag, and publish GitHub release notes, not npm packages. `pnpm run release` requires GitHub Actions context; use `test:release` for local verification instead.

PRs build images without publishing them. Verified main/staging/tag pushes publish both images to GHCR; main updates `main`/`latest` aliases, and staging updates `staging`. Docker builds use the repository root as context, both runtime images listen on port 8080, and Berlin's Chrome image targets Linux AMD64. See the root README for build commands and publishing/retry details.

## Documentation

Don't write documentation on your own! README.md should be written by humans.

## Private agent workflow state

Store handoffs, journals, plans, memory, and other agent workflow state under the repository-root `.agents/` directory. This state is private/local and must not be committed or included in client-facing deliverables. Root `.gitignore` ignores `/.agents/`; do not force-add its contents. Keep human-facing documentation separate from agent workflow state.
