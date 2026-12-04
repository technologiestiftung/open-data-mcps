// ABOUTME: Runs repository releases in GitHub Actions after the blocking checks.
// ABOUTME: Exposes the release tag and commit to the image-publishing jobs.
import { appendFile } from 'node:fs/promises';
import semanticRelease from 'semantic-release';
import { releaseTarget } from './release-target.mjs';

const {
  GITHUB_OUTPUT,
  GITHUB_SERVER_URL,
  GITHUB_REPOSITORY,
  GITHUB_SHA,
  GITHUB_API_URL,
  GITHUB_TOKEN,
} = process.env;
if (
  !GITHUB_OUTPUT ||
  !GITHUB_SERVER_URL ||
  !GITHUB_REPOSITORY ||
  !GITHUB_SHA ||
  !GITHUB_API_URL ||
  !GITHUB_TOKEN
) {
  throw new Error('GitHub Actions release context is required');
}

const result = await semanticRelease({
  repositoryUrl: `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}.git`,
});
let mainSha = GITHUB_SHA;
if (!result) {
  const response = await fetch(
    `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/git/ref/heads/main`,
    {
      headers: {
        Authorization: `Bearer ${GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
      },
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!response.ok) {
    throw new Error(
      `Could not verify main before publishing (HTTP ${response.status})`,
    );
  }
  mainSha = (await response.json()).object?.sha;
}
const target = releaseTarget(result, GITHUB_SHA, mainSha);
await appendFile(GITHUB_OUTPUT, `tag=${target.tag}\nsha=${target.sha}\n`);
