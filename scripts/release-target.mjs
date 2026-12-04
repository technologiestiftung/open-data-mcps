// ABOUTME: Selects the immutable commit and version tag for image publishing.
// ABOUTME: Blocks stale workflow reruns from publishing an earlier main commit.
export function releaseTarget(result, triggeringSha, mainSha) {
  if (!result && triggeringSha !== mainSha) {
    throw new Error('main advanced; run publication from the current workflow');
  }
  return result
    ? { tag: result.nextRelease.gitTag, sha: result.nextRelease.gitHead }
    : { tag: '', sha: triggeringSha };
}
