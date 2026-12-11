# Open Data MCPs Berlin

A collection of MCP (Model Context Protocol) servers and tools for working with Berlin's open data ecosystem.

## Structure

This repository contains multiple components:

### `/apps/berlin-open-data-mcp`

MCP server for natural language discovery and fetching of Berlin's open datasets. Connects to the Berlin Open Data Portal (daten.berlin.de) and enables:

- Natural language dataset search with smart query expansion
- Data fetching with smart sampling for large datasets
- Format support: CSV, JSON, Excel (XLS/XLSX), GeoJSON, KML, and WFS
- GeoJSON coordinate transformation (EPSG:25833 → WGS84)
- ZIP archive detection (provides direct download URLs)
- Browser automation for JavaScript-rendered downloads

See [apps/berlin-open-data-mcp/README.md](apps/berlin-open-data-mcp/README.md) for details.

### `/apps/datawrapper-mcp`

MCP server for creating data visualizations using the Datawrapper API. Enables automatic chart creation from Berlin open data through conversational AI:

- Bar charts (vertical/horizontal)
- Line charts (single and multi-series)
- Maps (GeoJSON visualization with automatic Berlin bounds)
- Smart defaults for titles, labels, and axes

See [apps/datawrapper-mcp/README.md](apps/datawrapper-mcp/README.md) for setup and API token configuration.

### `/packages/mcp-http`

Private workspace package shared by both applications. It owns HTTP startup, MCP transport handling, browser preflight/CORS, and health responses. The transport contract is tested once here; each application retains a real-client smoke test for its own tools and identity.

## Local development

Install [mise](https://mise.jdx.dev/getting-started.html), then run from the repository root:

```bash
mise trust
mise install
cp .env.example .env
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm run build
mise exec -- pnpm run typecheck
mise exec -- pnpm test
```

`mise.toml` pins Node.js and pnpm and loads the root `.env` for both applications,
including commands run from their subdirectories. Applications read variables
from the environment; they do not load `.env` files. With mise activated in your
shell, you can run `pnpm` directly instead of prefixing commands with `mise exec --`.
Production deployments must supply environment variables through their runtime.

Build before running source HTTP entrypoints: the apps import the shared package's compiled output. Root builds compile it before the applications. For an application-specific build including its shared dependency, use `pnpm run build:bod-mcp` or `pnpm run build:datawrapper` from the repository root. Rebuild after editing the shared HTTP source.

Use `pnpm run build` for production builds and `pnpm run typecheck` to check source and tests.

Local dependency installs configure a Husky pre-commit hook. Before each commit,
lint-staged formats supported staged files with Prettier and checks staged
JavaScript and TypeScript files with ESLint. Hook setup is skipped in CI and
production installs.

Relative TypeScript imports use `.ts` extensions. Development commands execute
TypeScript directly with Node.js, while builds rewrite those imports to `.js`
for the compiled output.

SheetJS is installed from a versioned upstream CDN tarball, with its checksum
recorded in the lockfile. Clean installs therefore depend on CDN availability;
[#10](https://github.com/ff6347/open-data-mcps/issues/10) tracks evaluating vendoring.

Start the HTTP servers in separate terminals:

```bash
mise exec -- pnpm run start:bod-mcp
mise exec -- env PORT=3001 pnpm run start:datawrapper
```

Both servers default to port 3000. Use `PORT` to avoid conflicts; see
[.env.example](.env.example) for optional configuration. Datawrapper API keys
are supplied per tool call, not as server configuration.

### Continuous integration

Pull requests, pushes to `main` or `staging`, and Git tags run the application builds, source/test type-checking, regular tests, ESLint, Prettier formatting checks, and both production Docker builds. The `Docker builds` check fails if either image fails to build. Repository maintainers can require this check for merging; the workflow does not configure branch protection. The live Berlin API tests run in a separate, non-blocking job because they depend on the portal's availability and firewall. No Datawrapper credentials are needed, and the tests do not create live charts.

ESLint runs as a blocking check and uses Unicorn's
`unopinionated` preset; Babel parses TypeScript syntax without loading another
TypeScript compiler. Both applications continue compiling with TypeScript 7.
Generated output is excluded, while source, tests, and scripts are linted.

Run the quality checks locally:

```bash
mise exec -- pnpm run typecheck
mise exec -- pnpm run lint
mise exec -- pnpm run format:check
```

Run the regular tests locally with `mise exec -- pnpm test`, or run the live tests
explicitly:

```bash
mise exec -- pnpm --filter berlin-opendata-mcp-server run test:integration
```

CI installs the pinned tools through the mise action. Workflow action dependencies
are locked in `.github/workflows/actions.lock`, and a separate blocking job checks
the lockfile with `gh actions-lock --verify`. After changing action references,
regenerate it with the [GitHub CLI extension](https://github.com/github/gh-actions-lock):

```bash
gh actions-lock
gh actions-lock --verify
```

### Releases

After the blocking CI checks pass on `main`, semantic-release calculates one
repository-wide version from Conventional Commits: `fix:` produces a patch,
`feat:` a minor, and `!` or a `BREAKING CHANGE` footer a major release. Commits
such as `chore:` and `docs:` do not trigger a release on their own.

The release commit synchronizes the root and both app `package.json` versions and is tagged `vX.Y.Z`; release notes are published on GitHub. Nothing is published to npm. Each MCP server advertises its app's package version in protocol discovery and response metadata, in both source and compiled execution. The workflow uses `GITHUB_TOKEN` with `contents: write` only for the release job; issue comments and labels are disabled. The token must be allowed to push the version commit to `main`. No branch-protection bypass is configured.

After a successful release, a separate backmerge job merges the released `main` commit into the current `staging` branch, preserving staging-only commits.
without overriding package-version conflicts. Conflicts abort the merge and open
one `main` → `staging` PR for manual resolution, requesting review from `ff6347`.
Merge that PR with a merge commit, not squash or rebase. Rejected pushes and
PR-creation failures fail the backmerge job without blocking production image
publication or rolling back the release.

Backmerging uses `GITHUB_TOKEN` with `contents: write` and `pull-requests: write`.
Repository settings must allow GitHub Actions to create pull requests, and branch
rules must permit the bot to push to `staging`; no bypass is configured. Direct
pushes with this token do not trigger staging CI or rebuild staging images.
According to [GitHub's token documentation](https://docs.github.com/en/actions/concepts/security/github_token#when-github_token-triggers-workflow-runs),
workflow-created PR checks require approval. Unattended downstream workflows
require a GitHub App token or an appropriately scoped personal access token.

The release job passes its tag and commit directly to image publishing in the
same workflow. This does not depend on bot-created tags triggering another run.
Images are built from the release commit and receive its full SHA tag and OCI
revision label. Runs for the same ref are serialized without automatic
cancellation so a version commit/tag is not interrupted by a later push.
Stale full-workflow reruns fail instead of moving image aliases backwards. To
retry registry publication after a release succeeds, rerun the failed publishing
jobs rather than the whole workflow.

Local release verification uses real Git and npm version preparation in a
temporary bare repository, without publishing to GitHub or npm:

```bash
mise exec -- pnpm run test:release
```

### Containers

CI builds both images for Linux AMD64. Pull requests never publish images. After
tests, lint, action-lock verification, and both image builds succeed,
pushes to `main`, `staging`,
or Git tags publish to:

- `ghcr.io/<repository-owner>/berlin-open-data-mcp`
- `ghcr.io/<repository-owner>/datawrapper-mcp`

The namespace follows the repository owner, so forks and the upstream repository
publish to their own GHCR packages. Main pushes publish `main`, `latest`, and
`sha-<full-commit>` tags, plus `vX.Y.Z` when a semantic release is created.
Staging pushes publish `staging` and `sha-<full-commit>` without creating a
semantic release or moving `main` or `latest`. A staging run whose commit is no
longer the branch head fails publication rather than moving the alias backwards.
Git tags publish their Docker-normalized name and
`sha-<full-commit>` without moving `latest`. Git tags named `main`, `staging`,
`latest`, or starting with `sha-` are reserved and rejected. Publishing reuses the successful
builds' GitHub Actions caches and authenticates with `GITHUB_TOKEN`; release
failures block main-branch publishing. No registry
credentials are supplied to pull-request builds.

Deploy these image tags to test the verified staging branch independently of
production:

```text
ghcr.io/technologiestiftung/berlin-open-data-mcp:staging
ghcr.io/technologiestiftung/datawrapper-mcp:staging
```

The `staging` alias moves as verified commits are published. Use each image's
`sha-<full-commit>` tag to pin a test deployment to an exact revision. Both
containers listen on port 8080 and expose the MCP endpoint at `/mcp`.

Build each service with the repository root as the Docker build context:

```bash
docker build --platform linux/amd64 -f apps/berlin-open-data-mcp/Dockerfile -t berlin-open-data-mcp .
docker build -f apps/datawrapper-mcp/Dockerfile -t datawrapper-mcp .
```

The images use separate dependency, build, and runtime stages. Dependency
installation uses a BuildKit pnpm-store cache, and source-only changes reuse the
dependency layers. Runtime images contain production dependencies, compiled code,
and required data files, without the application source, tests, or build tools.
Only the Berlin image includes Chrome, whose download is cached before source
compilation.

The Berlin image targets Linux AMD64 for Chrome for Testing. Each container
listens on port 8080. Supply environment variables with your
hosting platform or `docker run --env-file .env`; environment files are excluded
from the build context.

## Using the MCP Servers

The MCP servers are deployed independently and can be used in multiple ways:

### Deployed Services

| Service              | URL                                           | Description                 |
| -------------------- | --------------------------------------------- | --------------------------- |
| Berlin Open Data MCP | https://berlin-open-data-mcp.onrender.com/mcp | Dataset search and fetching |
| Datawrapper MCP      | https://datawrapper-mcp.onrender.com/mcp      | Chart creation              |

### Protocol and client compatibility

Both servers support MCP `2026-07-28` only. Clients must use per-request metadata and, over HTTP, the matching `MCP-Protocol-Version`, `Mcp-Method`, and tool-call `Mcp-Name` headers. The endpoints support `server/discover` and direct `tools/list` requests without an initialization handshake or session ID. Initialization-based clients using `2025-11-25` or earlier are rejected with an unsupported-version error.

Use a client or bridge that supports this protocol. For example, with `@ai-sdk/mcp` installed in your client project:

```javascript
import { createMCPClient } from "@ai-sdk/mcp";

const client = await createMCPClient({
	transport: { type: "http", url: "http://localhost:3000/mcp" },
});
try {
	const tools = await client.tools();
	console.log(Object.keys(tools));
} finally {
	await client.close();
}
```

Browser callers may connect from any HTTP or HTTPS website. `OPTIONS /mcp` returns a CORS preflight response allowing MCP POST headers; POST responses, including protocol errors, allow cross-origin reads. Cross-origin cookies and credentialed fetches are not supported. Datawrapper API keys remain explicit `api_key` tool arguments. Malformed and opaque (`null`) origins are rejected. GET, DELETE, and PUT on `/mcp` return 405.

## Getting started — Set up

To use the **Open-Data-MCP** and **Datawrapper-MCP** agents, you need at least:

1. **Access to a chat platform** (e.g., Le Chat, ChatGPT, Claude).
2. **An internet connection** (for remote access).

### Mistral Le Chat

Connect from [Le Chat](https://chat.mistral.ai/) using Custom MCP Connectors:

**Requirements:** Mistral account with Le Chat Pro

1. In the left sidebar, click **Intelligence**, then select **Connectors**
2. Click **+ Add Connector**
3. Select the **Custom MCP Connector** tab and fill in the details:
   1. **Berlin Open Data MCP**
      - Name: berlin-open-data
      - MCP Server URL: https://berlin-open-data-mcp.onrender.com/mcp
      - Authentication: No Authentication
   2. **Datawrapper MCP**
      - Name: datawrapper
      - MCP Server URL: https://datawrapper-mcp.onrender.com/mcp
      - Authentication: No Authentication
4. Click **Connect** to save
5. Open a new chat, click **+**, then **Connectors**, and enable the connectors you want to use

![Mistral Connector Picking GIF](docs/media/choose-connectors.gif)

### ChatGPT

1. Open the profile menu and go to **Settings → Apps → Advanced settings**
2. Enable **Developer mode**
3. Click **Create app** (top-right)
4. Fill in the form:
   1. **Berlin Open Data MCP**
      - Name: berlin-open-data
      - Description: Open Data MCP for Berlin
      - MCP Server URL: https://berlin-open-data-mcp.onrender.com/mcp
      - Authentication: No Authentication
   2. **Datawrapper MCP**
      - Name: datawrapper
      - Description: Datawrapper MCP
      - MCP Server URL: https://datawrapper-mcp.onrender.com/mcp
      - Authentication: No Authentication
5. Check the confirmation box, then click **Create**
6. In a new chat, click **+** → **More** and select the app you want to use

![ChatGPT MCP App Creation](docs/media/create-mcp-chatgpt-app.gif)

❗Make sure you activate the MCP for every new session.

### Claude Desktop

**Requirements:**

- Claude Pro, Team, or Enterprise plan (remote MCP servers not available on free tier)
- Internet connection

Add this to your Claude Desktop configuration file:

- **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`
- **Linux**: `~/.config/Claude/claude_desktop_config.json`

```json
{
	"mcpServers": {
		"berlin-data": {
			"command": "npx",
			"args": ["mcp-remote", "https://berlin-open-data-mcp.onrender.com/mcp"]
		},
		"datawrapper": {
			"command": "npx",
			"args": ["mcp-remote", "https://datawrapper-mcp.onrender.com/mcp"]
		}
	}
}
```

Restart Claude Desktop after updating the configuration.

### Claude.ai Web

**Requirements:**

- Claude Pro, Max, Team, or Enterprise plan
- Connectors feature access

Connect from [Claude.ai](https://claude.ai/) using Custom Connectors:

1. Go to **Settings** → **Connectors**
2. Click **Add custom connector** at the bottom
3. Add each server:

**Berlin Open Data MCP:**

| Field | Value                                           |
| ----- | ----------------------------------------------- |
| URL   | `https://berlin-open-data-mcp.onrender.com/mcp` |
| OAuth | Leave empty                                     |

**Datawrapper MCP:**

| Field | Value                                      |
| ----- | ------------------------------------------ |
| URL   | `https://datawrapper-mcp.onrender.com/mcp` |
| OAuth | Leave empty                                |

4. Click **Add** to save
5. Open a new chat, click **+**, select **Connectors**, and enable the connectors you want to use
6. When Claude asks to use a tool, click **Allow** (or **Always allow**)

### 🐻 BärGPT

The Open Data MCP and the Datawrapper MCP are fully integrated into BärGPT and can be added by select it from the list of available connectors.

### VS Code

**Requirements:**

- **VS Code** installed.
- **Basic knowledge of JSON files**

Add to your User Settings or `.vscode/settings.json`:

**Using the hosted endpoint (no install):**

```
{
  "mcpServers": {
    "xxx": {
      "url": "xxx",
      "type": "http"
    }
  }
}
```

**Using local installation:**

```
{
  "mcpServers": {
    "xxx": {
      "command": "npx",
      "args": ["xxx"]
    }
  }
}
```

## Having troubles? — FAQ and troubleshooting

- How to I activate the MCP in the LLM of my choice?

  Some chat platforms (e.g. ChatGPT) require you to **reactivate the MCP connectors in every new session**. Here’s how:

  1. Start a new chat.
  2. Click **+** (or "Apps"/"Connectors").
  3. Enable the **Berlin Open Data MCP** and/or **Datawrapper MCP** connectors.

- What data sources does the AI agent draw on?

  The **Open-Data-MCP** agent accesses datasets exclusively from the [Berlin Open Data Portal](https://daten.berlin.de/), which includes over 2500 public datasets on topics like transportation, environment, demographics, and urban planning.

  The **Datawrapper-MCP** agent uses the data you provide (e.g., from Open-Data-MCP or your own files) to create visualizations, it does not pull additional external data.

- What kind of data sets can the AI agent read and analyse?

  The **Open-Data-MCP** and **Datawrapper-MCP** agents support a wide range of common data formats, including:

  - **Tabular Data:** CSV, Excel (XLS/XLSX), JSON
  - **Geospatial Data:** GeoJSON, KML, WFS (Web Feature Service) layers
  - **Structured Data:** APIs or datasets with clear columns and rows

  If the dataset is really large, the agent might have troubles in processing in directly and a manual download and upload is necessary.

- Can values from existing datasets be aggregated and new tables generated?

  **Yes!** The **Open-Data-MCP** agent can aggregate values from datasets—such as sums, averages, counts, or grouped breakdowns—and generate new tables with the results.

- Is there a maximum limit on file sizes or table entries for downloading and processing?

  Yes, the **Open-Data-MCP** agent can process datasets up to **1000 rows** or **5000 WFS features** directly for preview, analysis, or aggregation. For larger datasets, you’ll need to download the file manually and, if necessary, filter or preprocess it before uploading it for further analysis. This limit ensures quick and reliable performance while handling most common use cases.

- Can geo-datasets be analysed and processed?

  Yes, the agents can:

  - Analyze **GeoJSON, KML, and WFS** data (e.g., school locations, air quality zones).
  - Create **maps or summaries** (e.g., "Count of trees per district").

  If you want to check out more helpful tools, have a look here:

  - Preview GeoJSON: [geojson.io](https://geojson.io/next/)
  - Explore WFS layers: [WFS Explorer](https://wfsexplorer.netlify.app/)

- The download link doesn’t work.

  Try these steps:

  1. **Check your internet connection**.
  2. **Refresh the page** or restart your chat tool.
  3. **Manually download** the dataset from [daten.berlin.de](https://daten.berlin.de/) and upload it to the agent.

  _☝🏼 Also, try asking the agent why the link isn't working._

**Open Data MCP**

- How do I search for datasets?

  Use **natural language** (e.g., German/English):

  - _“Find datasets about public transport in Pankow.”_
  - _“Show me air quality data from 2023 as CSV.”Tip:_ Use filters like **tags** (e.g., “Luftqualität”) or **organizations** (e.g., “SenUVK”).

- Why can’t the agent find my dataset?

  Possible reasons:

  - **Typo in your query**: Try simpler terms (e.g., “schools” instead of “educational institutions”).
  - **Dataset not machine-readable**: PDFs or scanned files can’t be processed.
  - **Portal delay**: Berlin’s open data syncs weekly—check [daten.berlin.de](https://daten.berlin.de/) for updates.

- Can I analyze data from other cities or countries with the Open Data MCP?

  No. The **Open-Data-MCP** only accesses **Berlin’s open data portal**. For other regions, you’d need a manual data upload.

**Data Wrapper MCP**

- What do I need to do to create a data visualisation in Datawrapper?

  Make sure that you have completed the set up with the API tokens and selected the required permissions (see above).

  Once you’ve done that you can simply as the agent for whatever visualisation you aim for, for example “Create a bar chart showing the number of nurseries per district”

- What types of graphics can be generated?

  The **Datawrapper-MCP** supports:

  - **Bar Charts**: Horizontal bars with variants (basic, stacked, split)
  - **Column Charts**: Vertical columns with variants (basic, grouped, stacked)
  - **Line Charts**: Single and multi-series line charts for time-series data
  - **Area Charts**: Filled area charts
  - **Scatter Plots**: X/Y scatter plots for correlation analysis
  - **Dot Plots**: Horizontal dot plots with legend
  - **Range Plots**: Show min/max ranges with labeled endpoints
  - **Arrow Plots**: Show change direction between two values
  - **Pie & Donut Charts**: Part-to-whole visualizations
  - **Election Donuts**: Parliament-style seat distribution charts
  - **Tables**: Formatted data tables
  - **Maps**: GeoJSON visualization (symbol maps, choropleth)

  _Need help choosing?_ Ask: _“What’s the best chart for my data?”_

  ![Chart Recommendation](docs/media/chart-recommendation.gif)

- Why can’t I access datawrapper?

  Check these:

  1. **API token**:
     - Is it correctly entered in your connector settings?
     - Did you include it in the current chat session?
  2. **Permissions**: Your token needs these rights:
     - `chart:read`, `chart:write`, `theme:read`, `user:read`, `visualization:read`
  3. **Account status**: Ensure your [Datawrapper account](https://app.datawrapper.de/) is active.

**Helpful Sidefacts for total beginners**

- What are JSON and GeoJSON files?

  **JSON** (JavaScript Object Notation) is a simple format to store data.

  **GeoJSON** is a standard format for encoding geographic data using JSON (JavaScript Object Notation), making it easy to store and share location-based information like points, lines, and polygons.

  Tools like [geojson.io](http://geojson.io) can help you to preview GeoJSON files on a map.

- How can I open a WFS File?

  To visualize, analyze or export a WFS file the AI agent has found, the [WFS explorer](https://wfsexplorer.netlify.app/) might be helpful to you.

- Can I use the agent without coding skills?

  Give it a try, the agents are designed for non-technical users:

  1. Ask in plain language (German/English).
  2. Follow the step-by-step guides in this FAQ.
  3. Also, try asking the agent for assistance.

## Limitations

To assess the quality of the individual features, we’ve carried out tests both automatically and manually using an AI programme of our choice. Below are some limitations of the agent we’ve encounterd during the testing process:

- The agent may generate **incorrect or incomplete answers**, particularly when datasets are too large for the agent to analyse directly. Make sure to always double-check the answers that are generated.
- In case the datasets is too large (more than around 2000 entries) it may be necessary to download and upload the file manually, as the AI cannot analyse them directly.
- Sometimes the retrieval of WFS Features is not possible.
- In some cases the retrieval and aggregation of CSV data is not possible, especially with large datasets.
- This is not a limitation of the MCP agent itself, but of course if the data sources such as the Berlin Open Data Portal lack machine-readable datasets, even the AI cannot work with that information. This underlines the importance of providing machine-readable data.
