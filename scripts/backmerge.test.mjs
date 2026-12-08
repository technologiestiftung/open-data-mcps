// ABOUTME: Exercises release backmerges against temporary local Git remotes.
// ABOUTME: Verifies staging history, conflict handling, and safe push failures.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { backmerge } from "./backmerge.mjs";

const exec = promisify(execFile);

async function fixture(t) {
	const root = await mkdtemp(path.join(os.tmpdir(), "mcp-backmerge-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	const cwd = path.join(root, "repo");
	const remote = path.join(root, "remote.git");
	await mkdir(cwd);
	const env = {
		...process.env,
		GIT_AUTHOR_NAME: "Backmerge checks",
		GIT_AUTHOR_EMAIL: "backmerge-checks@example.invalid",
		GIT_COMMITTER_NAME: "Backmerge checks",
		GIT_COMMITTER_EMAIL: "backmerge-checks@example.invalid",
	};
	async function git(...args) {
		return (await exec("git", args, { cwd, env })).stdout.trim();
	}
	await exec("git", ["init", "--bare", "--initial-branch=main", remote], {
		env,
	});
	await git("init", "--initial-branch=main");
	await writeFile(path.join(cwd, "package.json"), '{"version":"1.0.4"}\n');
	await git("add", "package.json");
	await git("commit", "-m", "chore: initialize fixture");
	await git("branch", "staging");
	await git("remote", "add", "origin", remote);
	await git("push", "origin", "main", "staging");
	await writeFile(path.join(cwd, "package.json"), '{"version":"1.1.0"}\n');
	await git("commit", "-am", "chore(release): 1.1.0 [skip ci]");
	const releaseSha = await git("rev-parse", "HEAD");
	await git("push", "origin", "main");
	return { cwd, remote, git, releaseSha, env };
}

test("backmerges the release while preserving staging-only commits", async (t) => {
	const { cwd, git, releaseSha, env } = await fixture(t);
	await git("switch", "staging");
	await writeFile(path.join(cwd, "staging.txt"), "staging work\n");
	await git("add", "staging.txt");
	await git("commit", "-m", "chore: advance staging");
	const stagingSha = await git("rev-parse", "HEAD");
	await git("push", "origin", "staging");
	const result = await backmerge(releaseSha, { cwd, env });
	assert.equal(result.conflict, false);
	await git("fetch", "origin");
	await git("merge-base", "--is-ancestor", releaseSha, "origin/staging");
	await git("merge-base", "--is-ancestor", stagingSha, "origin/staging");
	assert.equal(await git("show", "origin/staging:staging.txt"), "staging work");
	assert.equal(
		JSON.parse(await git("show", "origin/staging:package.json")).version,
		"1.1.0",
	);
	assert.equal(await git("rev-parse", "origin/main"), releaseSha);
	assert.doesNotMatch(await git("log", "-1", "--format=%s"), /\[skip ci\]/);
	const head = await git("rev-parse", "origin/staging");
	assert.deepEqual(await backmerge(releaseSha, { cwd, env }), {
		conflict: false,
	});
	assert.equal(await git("rev-parse", "HEAD"), head);
	assert.equal(await git("status", "--porcelain"), "");
});

test("merges a release when staging has no additional commits", async (t) => {
	const { cwd, git, releaseSha, env } = await fixture(t);
	const output = path.join(path.dirname(cwd), "github-output");
	const { stdout, stderr } = await exec(
		process.execPath,
		[path.join(import.meta.dirname, "backmerge.mjs")],
		{ cwd, env: { ...env, RELEASE_SHA: releaseSha, GITHUB_OUTPUT: output } },
	);
	assert.equal(stdout, "");
	assert.equal(stderr, "");
	assert.equal(await readFile(output, "utf8"), "conflict=false\n");
	await git("fetch", "origin");
	await git("merge-base", "--is-ancestor", releaseSha, "origin/staging");
	assert.equal(
		(await git("rev-list", "--parents", "-1", "HEAD")).split(" ").length,
		3,
	);
});

test("reports package-version conflicts without changing either remote branch", async (t) => {
	const { cwd, git, releaseSha, env } = await fixture(t);
	await git("switch", "staging");
	await writeFile(path.join(cwd, "package.json"), '{"version":"2.0.0"}\n');
	await git("commit", "-am", "chore: change staging version");
	const stagingSha = await git("rev-parse", "HEAD");
	await git("push", "origin", "staging");
	assert.deepEqual(await backmerge(releaseSha, { cwd, env }), {
		conflict: true,
	});
	assert.equal(await git("rev-parse", "origin/staging"), stagingSha);
	assert.equal(await git("rev-parse", "HEAD"), stagingSha);
	assert.equal(await git("status", "--porcelain"), "");
	assert.equal(
		await git("show", "origin/main:package.json"),
		'{"version":"1.1.0"}',
	);
});

test("rejects a stale release rather than backmerging an unexpected main", async (t) => {
	const { cwd, git, releaseSha, env } = await fixture(t);
	await git("commit", "--allow-empty", "-m", "feat: advance main");
	await git("push", "origin", "main");
	await assert.rejects(backmerge(releaseSha, { cwd, env }), /main advanced/);
});

test("preserves a concurrent staging push instead of overwriting it", async (t) => {
	const { cwd, remote, git, releaseSha, env } = await fixture(t);
	await git("switch", "staging");
	await git("commit", "--allow-empty", "-m", "chore: concurrent staging work");
	const competingSha = await git("rev-parse", "HEAD");
	await git("push", "origin", "HEAD:refs/heads/concurrent-staging");
	await writeFile(
		path.join(cwd, ".git", "hooks", "pre-push"),
		'#!/bin/sh\n# ABOUTME: Advances staging after push negotiation to exercise a race.\n# ABOUTME: Uses the local fixture remote without accessing GitHub.\ngit --git-dir="$BACKMERGE_TEST_REMOTE" update-ref refs/heads/staging "$BACKMERGE_TEST_SHA"\n',
		{ mode: 0o755 },
	);
	await assert.rejects(
		backmerge(releaseSha, {
			cwd,
			env: {
				...env,
				BACKMERGE_TEST_REMOTE: remote,
				BACKMERGE_TEST_SHA: competingSha,
			},
		}),
		/failed to push/,
	);
	assert.equal(
		await git("ls-remote", "origin", "refs/heads/staging"),
		`${competingSha}\trefs/heads/staging`,
	);
});

test("surfaces rejected pushes instead of treating them as merge conflicts", async (t) => {
	const { cwd, remote, git, releaseSha, env } = await fixture(t);
	const hook = path.join(remote, "hooks", "pre-receive");
	await writeFile(
		hook,
		'#!/bin/sh\n# ABOUTME: Rejects pushes to exercise protected staging behaviour.\n# ABOUTME: Keeps the fixture remote unchanged during the push failure check.\necho "staging is protected" >&2\nexit 1\n',
		{ mode: 0o755 },
	);
	const before = await git("ls-remote", "origin", "refs/heads/staging");
	await assert.rejects(
		backmerge(releaseSha, { cwd, env }),
		/staging is protected/,
	);
	assert.equal(await git("ls-remote", "origin", "refs/heads/staging"), before);
	assert.equal(
		await readFile(path.join(cwd, "package.json"), "utf8"),
		'{"version":"1.1.0"}\n',
	);
});
