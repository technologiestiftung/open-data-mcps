# Deploy an Berlin Open Data MCP on Vercel

Use one container per Git repository and connect each repository to its own Vercel project. If you want to deploy both Berlin Open Data and Datawrapper, repeat these steps in a separate repository for each. You can use the published images from the [repos packages overview](https://github.com/orgs/technologiestiftung/packages?repo_name=open-data-mcps).

## 1. Choose an image

Put a `Dockerfile` at the repository root. This repository uses the Berlin Open Data MCP:

```dockerfile
FROM ghcr.io/technologiestiftung/berlin-open-data-mcp:latest
EXPOSE 8080
```

For Datawrapper, use `ghcr.io/technologiestiftung/datawrapper-mcp:latest` instead. For production, replace `latest` with a specific tag from the [published packages](https://github.com/orgs/technologiestiftung/packages?repo_name=open-data-mcps).

## 2. Pin the Container framework

Add `vercel.json` alongside the `Dockerfile`:

```json
{
	"$schema": "https://openapi.vercel.sh/vercel.json",
	"framework": "container"
}
```

This selects Vercel's [Container runtime](https://vercel.com/docs/functions/runtimes/container) explicitly. You don't need `services` or `rewrites`: Vercel routes requests directly to the image.

## 3. Deploy and verify

Import the repository into Vercel and deploy from the repository root. For Berlin Open Data, request `GET /health` on the deployment domain. Expect HTTP 200 and `{"status":"ok","service":"berlin-open-data-mcp"}`.

Configure your MCP client with `https://<deployment-domain>/mcp`. A 404 at `/` is not a health check; use `/health` or initialize an MCP session at `/mcp` instead.

## Gotchas

Deploying several MCPs from one repository created errors. The servers in the images expect traffic on `/`. When deploying on Vercel there needs to be some kind of routing to separate the MCPs. This creates complexity that can be avoided by deploying each MCP in a separate repository. URL rewrites and transforms provided by Vercel did not work as expected. We happily accept pull requests that fix this.
