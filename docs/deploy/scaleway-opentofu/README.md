<!-- ABOUTME: Guides the client through Scaleway IAM, state bootstrap, and MCP deployment. -->
<!-- ABOUTME: Covers GitHub deployment, optional DNS, verification, rollback, and teardown. -->

# Deploy the MCPs on Scaleway with OpenTofu

Deploy Berlin Open Data and Datawrapper to Scaleway Serverless Containers using [published images](https://github.com/orgs/technologiestiftung/packages?repo_name=open-data-mcps). No Docker build is needed. The MCP endpoints are public.

First, **bootstrap** the state bucket and, if needed, the Scaleway project. Then **deploy** the namespace and containers. GitHub Actions only runs the deployment; it never runs bootstrap. You can also [deploy locally](#deploy-locally-instead).

To change what runs after setup, edit [`images.auto.tfvars`](./images.auto.tfvars) in the repository root.

## Prerequisites

Install these tools or check that they are already available:

- [mise](https://mise.jdx.dev/getting-started.html) installs and runs the pinned version of OpenTofu. The commands below do not require shell activation.
- [curl](https://curl.se/) sends the HTTP requests for the local smoke check.
- [jq](https://jqlang.org/) reads the OpenTofu outputs and checks the MCP responses.

> [!TIP]
> If mise is hooked into your shell, you can drop the `mise exec --` prefix and run `tofu` directly.

Use a Scaleway organization where you or an IAM administrator can create applications, policies, and API keys. Prefer a dedicated project for this deployment.

Copy the example into the root of a separate deployment repository. If you use GitHub Actions, use `main` as its default branch. From a checkout of `open-data-mcps`, run:

```sh
cp -R docs/deploy/scaleway-opentofu/. /path/to/your-deployment-repo/
```

This copies the hidden files too, including the provider lock files and ignore rules. Run the remaining commands from your deployment repository root.

## 1. Create the bootstrap key

In the **Scaleway console**:

1. In **Organization settings**, copy the organization ID.
2. In **IAM & API keys → Applications**, select [**Create application**](https://www.scaleway.com/en/docs/iam/principals/create-application/). Name it `open-data-mcps-bootstrap` and copy its application ID. You will need this ID for the bucket policy; it is not an API access key.
3. In **IAM → Policies**, attach a policy to the bootstrap application:
   - To **use an existing project**, grant `ObjectStorageFullAccess` for that project.
   - To **create a project**, grant `ProjectManager` at organization scope and `ObjectStorageFullAccess` with **All Projects** scope so it applies to the project when OpenTofu creates it.
4. In **IAM → API keys**, select **Generate API key** and choose the bootstrap application. Save the access key and secret key. Scaleway displays the secret only when you create the key.

On your machine:

```sh
mise trust
mise install
cp -n .env.example .env
```

In `.env`, set `SCW_ACCESS_KEY` and `SCW_SECRET_KEY` to the bootstrap credentials, and set `SCW_DEFAULT_ORGANIZATION_ID` to your organization ID. Keep `TF_VAR_region=fr-par` unless the bucket and containers will use another supported region. Never commit `.env` or put credentials in an OpenTofu variable file.

## 2. Create the project and state bucket

By default, bootstrap creates the `open-data-mcps` project. To use an existing project instead, set `existing_project_id` in `bootstrap/bootstrap.auto.tfvars` **before the first apply** and keep that value for future runs.

```sh
mise exec -- tofu -chdir=bootstrap init -lockfile=readonly
mise exec -- tofu -chdir=bootstrap apply
```

Review the plan before you confirm. OpenTofu creates a private, versioned bucket. Copy the following outputs into `.env`:

| OpenTofu output | `.env` variable     |
| --------------- | ------------------- |
| `project_id`    | `TF_VAR_project_id` |
| `state_bucket`  | `STATE_BUCKET`      |

Bootstrap state is local for now. Keep it until you verify the migration in the next step.

## 3. Create the deployment key and migrate bootstrap state

The deployment key can manage the containers and their state, but not the project or bucket. Use it for GitHub Actions and routine local deploys. Moving bootstrap state to the bucket lets an administrator manage the project and bucket from another checkout.

### In the Scaleway console

1. In **IAM → Applications**, create a separate deployment application and copy its application ID.
2. In **IAM → Policies**, give that application these permissions **only for the project from step 2**:
   - `ContainersFullAccess`
   - `ObjectStorageBucketsRead`
   - `ObjectStorageObjectsRead`, `ObjectStorageObjectsWrite`, and `ObjectStorageObjectsDelete`
3. Generate an API key for the deployment application. Choose the deployment project as its **preferred Project for Object Storage**. Save the key for GitHub or local deployment.
4. Use the same Object Storage project preference for the **bootstrap** key when it accesses remote state. If you use the bootstrap key elsewhere, create a separate key for that application instead of changing its existing key's preference.

### On your machine

Add the two application IDs to `bootstrap/bootstrap.auto.tfvars`. Keep `existing_project_id` if you set it in step 2. These IDs are not credentials. If you use an IAM user for bootstrap, prefix its ID with `user_id:` instead.

```hcl
bootstrap_principal   = "application_id:<bootstrap-application-uuid>"
deploy_application_id = "<deployment-application-uuid>"
```

Keep the **bootstrap** key active in `.env`. Apply the bucket policy before migrating. The policy limits the deployment application to the deployment state and its lock.

```sh
mise exec -- tofu -chdir=bootstrap apply
cp bootstrap/backend.tf.example bootstrap/backend.tf
mise run state -- bootstrap init -migrate-state -lockfile=readonly
mise run state -- bootstrap state list
```

Confirm the migration when prompted. The state listing must include the bucket and its policy. The bucket now holds `bootstrap/terraform.tfstate`; the deployment uses `deployment/terraform.tfstate`. Both use S3 lockfiles. Do not commit state or upload state or saved plans as workflow artifacts.

## 4. Deploy with GitHub Actions

Copy the [workflow template](./scaleway-workflow.yml) into GitHub's workflow directory in **your deployment repository**:

```sh
mkdir -p .github/workflows
cp scaleway-workflow.yml .github/workflows/scaleway.yml
```

In **GitHub → Settings → Environments**, create an environment named `scaleway`. Allow deployments from `main` only. If your GitHub plan supports it, require a reviewer.

| Kind     | Name             | Value                                         |
| -------- | ---------------- | --------------------------------------------- |
| Secret   | `SCW_ACCESS_KEY` | Deployment application's access key           |
| Secret   | `SCW_SECRET_KEY` | Deployment application's secret key           |
| Variable | `STATE_BUCKET`   | `state_bucket` from bootstrap                 |
| Variable | `SCW_PROJECT_ID` | `project_id` from bootstrap                   |
| Variable | `SCW_REGION`     | `region` from bootstrap; defaults to `fr-par` |

Set the environment secrets and variables **before** merging the copied workflow into `main`. Do not put the bootstrap key in GitHub. Protect `main` if deployments must go through pull request review.

Pull requests validate without cloud credentials. Merging a change to the images or other deployment files starts a deployment. Changes only to docs or bootstrap, and publishing an image upstream, do not trigger a deploy. To retry, open **Actions → Scaleway MCP deployment → Run workflow** and select `main`. Both triggers deploy the current `main` when the deploy job starts.

## 5. Verify the MCP URLs

Wait for the **Plan, apply, and verify** step to pass. It checks `/health`, initializes the MCP connection, and calls `tools/list` for both servers. Use the `mcp_urls` output in your MCP clients. Datawrapper users supply their own API key to the MCP client, not to the deployment.

## Add custom domains (optional)

Deploy once using Scaleway's default hostnames. In the apply log, find the `default_hostnames` output. If you deployed locally, run `mise run state -- deploy output default_hostnames`.

At the DNS provider for `odis-berlin.de`, add these CNAME records. The target must be a hostname, without `https://` or a path. If your DNS provider has a proxy toggle, leave the records DNS-only for Scaleway verification.

| CNAME hostname                   | Target from `default_hostnames` |
| -------------------------------- | ------------------------------- |
| `open-data.mcp.odis-berlin.de`   | `berlin-open-data-mcp`          |
| `datawrapper.mcp.odis-berlin.de` | `datawrapper-mcp`               |

Wait until both records resolve publicly. For example, run `dig @1.1.1.1 +short CNAME open-data.mcp.odis-berlin.de` and repeat for the Datawrapper hostname. Then add `deployment.auto.tfvars` to the root of your deployment repository:

```hcl
custom_domains = {
  berlin-open-data-mcp = "open-data.mcp.odis-berlin.de"
  datawrapper-mcp      = "datawrapper.mcp.odis-berlin.de"
}
```

Deploy again. OpenTofu binds the domains and Scaleway issues the TLS certificates. The MCP and health outputs now use the custom domains. The default Scaleway hostnames remain available. If TLS fails, see [Scaleway's custom-domain troubleshooting](https://www.scaleway.com/en/docs/serverless-containers/troubleshooting/custom-domain-in-error-status/).

## Deploy locally instead

After step 3, switch `.env` to the **deployment** key. Keep the bootstrap key in your credential manager and leave the bucket, project, and region values unchanged. Local deploys and GitHub Actions share the same state and lock.

```sh
mise run state -- deploy init -input=false -lockfile=readonly
mise run state -- deploy plan -lock-timeout=5m
mise run state -- deploy apply -lock-timeout=5m
mise run smoke
mise run state -- deploy output mcp_urls
```

Review the plan before confirming the apply. If the smoke check passes, use the `mcp_urls` output in your clients.

## Update or roll back an image

1. Open [`images.auto.tfvars`](./images.auto.tfvars) in the repository root. Set `berlin_image` or `datawrapper_image` to a published release tag or digest.
2. Merge the change into `main` and check the deployment run. If you deploy locally, run [the local deployment commands](#deploy-locally-instead) instead.

To roll back, revert the image change and merge the revert. Do not restore an older state file or rerun bootstrap.

### Let Renovate propose image updates (optional)

Enable [Renovate](https://docs.renovatebot.com/getting-started/installing-onboarding/) for your deployment repository and add this `renovate.json` at its root. It watches both image pins in `images.auto.tfvars` and proposes updates to `vX.Y.Z` tags after a **seven-day cooldown**. The cooldown starts at the upstream GitHub release because Renovate's Docker datasource does not read GHCR tag timestamps.

```json
{
	"$schema": "https://docs.renovatebot.com/renovate-schema.json",
	"enabledManagers": ["custom.regex"],
	"customManagers": [
		{
			"customType": "regex",
			"managerFilePatterns": ["/^images\\.auto\\.tfvars$/"],
			"matchStrings": [
				"(?:^|\\r?\\n)[ \\t]*(?:berlin_image|datawrapper_image)[ \\t]*=[ \\t]*\"(?<depName>ghcr\\.io/technologiestiftung/(?:berlin-open-data-mcp|datawrapper-mcp)):(?<currentValue>[^\"@\\s]+)\""
			],
			"datasourceTemplate": "github-releases",
			"packageNameTemplate": "technologiestiftung/open-data-mcps"
		}
	],
	"packageRules": [
		{
			"matchDatasources": ["github-releases"],
			"matchPackageNames": ["technologiestiftung/open-data-mcps"],
			"matchFileNames": ["images.auto.tfvars"],
			"allowedVersions": "/^v[0-9]+\\.[0-9]+\\.[0-9]+$/",
			"minimumReleaseAge": "7 days",
			"internalChecksFilter": "strict",
			"automerge": false
		}
	]
}
```

If you already have Renovate configured, add the custom manager and package rule to your config. If you restrict `enabledManagers`, add `custom.regex` alongside the existing managers.

Renovate does not merge these updates. Before merging, check that the proposed tags are available in [GHCR](https://github.com/orgs/technologiestiftung/packages?repo_name=open-data-mcps): the GitHub release can exist even if image publication failed. Merging the PR into `main` triggers the deployment.

## Remove a deployment

**Remove the MCPs:** With the deployment key active, run `mise run state -- deploy destroy -lock-timeout=5m` locally. Review the plan before confirming. This removes the domain bindings, containers, and namespace. Remove the unused CNAME records at your DNS provider. The bucket and project remain.

**Retire the state bucket:** Do this only after removing the MCPs.

1. Switch to the bootstrap key and keep protected backups of both state files. If you are in a fresh checkout, copy `bootstrap/backend.tf.example` to `bootstrap/backend.tf`, set the original bucket and region in `.env`, and run `mise run state -- bootstrap init -input=false -lockfile=readonly`. Keep the original non-secret bootstrap inputs.
2. In that initialized checkout, remove the generated `bootstrap/backend.tf` and run `mise run state -- bootstrap init -migrate-state`. Verify the local migration with `mise run state -- bootstrap state list`.
3. Confirm that the bucket contains only this deployment's state. In **Object Storage**, delete the objects, all versions, and delete markers. Then run `mise exec -- tofu -chdir=bootstrap destroy` and review the plan before confirming.
4. Revoke the deployment key and remove the GitHub secrets when you no longer need them.
