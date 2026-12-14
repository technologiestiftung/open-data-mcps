<!-- ABOUTME: Explains how to deploy a published MCP image to Scaleway Containers. -->
<!-- ABOUTME: Covers CLI permissions, target IDs, deployment, and browser scaling limits. -->

# Deploy an MCP on Scaleway

Deploy a [published MCP image](https://github.com/orgs/technologiestiftung/packages?repo_name=open-data-mcps) with the Scaleway CLI. No Docker build or `npm install` is needed.

## 1. Prepare CLI access

Create an API key for an IAM application or user. In **IAM → Policies**, grant that principal **`ContainersFullAccess`**, scoped to the destination project. Existing keys inherit the policy. This permits namespace/container operations, including deletion; the script never deletes resources.

Organization-scoped `ProjectReadOnly` is optional for reading project metadata, not required for deployment. See [permission sets](https://www.scaleway.com/en/docs/iam/policies-permissions/permission-sets/).

Install [mise](https://mise.jdx.dev/getting-started.html), then:

```sh
mise trust
mise install
cp -n env.sample .env
```

Fill in `SCW_ACCESS_KEY` and `SCW_SECRET_KEY` in `.env`. Mise loads it automatically; never commit it.

`SCW_DEFAULT_ORGANIZATION_ID`, `SCW_DEFAULT_PROJECT_ID`, and `SCW_DEFAULT_REGION` override matching `config.json` fields. Unset variables fall back to JSON; empty or invalid overrides fail validation.

## 2. Configure the target

Fill in `config.json` with your target:

| Field            | Where to find it in Scaleway                                     |
| ---------------- | ---------------------------------------------------------------- |
| `organizationId` | Organization settings → Organization ID                          |
| `projectId`      | Selected project's dashboard/settings → Project ID, not its name |
| `region`         | Namespace region: Paris/PAR is `fr-par`                          |
| `namespaceId`    | Serverless → Containers → namespace → Namespace ID               |

To create a namespace instead, leave `namespaceId` empty and set `namespaceName`.

Set `containerName`, `privacy` (`public` or `private`), and `image`. Examples:

- Berlin: `ghcr.io/technologiestiftung/berlin-open-data-mcp:staging`
- Datawrapper: `ghcr.io/technologiestiftung/datawrapper-mcp:staging`

Use a **different container name for each MCP**. Reusing a name with `deploy` updates that existing service.

## 3. Deploy and verify

```sh
mise run create   # Create missing resources; leave an existing container unchanged
mise run deploy   # Create or update the configured container
```

Copy the endpoint from the container's Scaleway overview. `/health` should return HTTP 200 with the selected service name; private containers require authentication. Point your MCP client to `https://<endpoint>/mcp`. A 404 at `/` is not a health check.

`mise run check` runs dependency-free offline tests; it does not deploy.

## 4. Deploy through GitHub Actions

Add `SCW_ACCESS_KEY` and `SCW_SECRET_KEY` as **repository Actions secrets** under **Settings → Secrets and variables → Actions**. No GitHub environment or uploaded `.env` is needed.

The Deploy workflow below runs after relevant pushes to `main`, or manually with `create`/`deploy`. Fill in `config.json` before running it.

```yaml
name: Deploy to Scaleway

on:
  push:
    branches: [main]
    paths:
      - config.json
      - deploy.ts
      - deployment/**
      - mise.toml
      - .github/workflows/deploy.yml
  workflow_dispatch:
    inputs:
      command:
        description: Create missing resources or deploy configuration changes
        type: choice
        options: [deploy, create]
        default: deploy
        required: true

permissions:
  contents: read

concurrency:
  group: scaleway-deploy
  cancel-in-progress: false

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: jdx/mise-action@v5
        with:
          version: "2026.8.14"
      - name: Validate deployment settings
        run: node deploy.ts check
      - name: Apply deployment
        env:
          SCW_ACCESS_KEY: ${{ secrets.SCW_ACCESS_KEY }}
          SCW_SECRET_KEY: ${{ secrets.SCW_SECRET_KEY }}
          COMMAND: ${{ inputs.command || 'deploy' }}
        run: node deploy.ts "$COMMAND"
```

## Gotchas

- **Browser scaling:** Berlin's browser-backed downloads timed out under concurrent load. `concurrentRequests: 1` is a soft autoscaling target, not a strict per-instance browser limit. New instances do not take over in-flight work. Enforce strict limits in the application and test actual downloads, not just health checks. See [the investigation](https://github.com/technologiestiftung/open-data-mcps/issues/16).
- **Cold starts and timeouts:** `minScale: 0` allows cold starts; warm instances cost more. Increasing the container timeout does not change application-level browser timeouts.
- **Mutable tags:** Prefer immutable versions/digests. To refresh a moved `staging`/`latest` tag, use `mise exec -- scw container container redeploy CONTAINER_ID region=REGION --wait`, substituting your ID and region.

## Alternatives

- You can also use **Terraform/OpenTofu** to deploy these mcps for the sake of simplicity we did not use these here, since it means to add other resources that track state of the deployments.
- You can use the scaleway SDK to deploy these mcps programmatically.
- You can also use the console to deploy these mcps.
