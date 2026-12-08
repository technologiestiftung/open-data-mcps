// ABOUTME: Merges a released main commit into staging without rewriting history.
// ABOUTME: Reports conflicts for pull-request fallback and surfaces other Git failures.
import { execFile } from "node:child_process";
import { appendFile } from "node:fs/promises";
import { promisify } from "node:util";

const exec = promisify(execFile);

export async function backmerge(releaseSha, { cwd, env }) {
	async function git(...args) {
		return (await exec("git", args, { cwd, env })).stdout.trim();
	}
	if (await git("status", "--porcelain")) {
		throw new Error("Backmerge requires a clean working tree");
	}
	await git(
		"fetch",
		"origin",
		"refs/heads/main:refs/remotes/origin/main",
		"refs/heads/staging:refs/remotes/origin/staging",
	);
	if ((await git("rev-parse", "origin/main")) !== releaseSha) {
		throw new Error(
			"main advanced; backmerge from the current release workflow",
		);
	}
	await git("switch", "--detach", "origin/staging");
	try {
		await git(
			"merge",
			"--no-ff",
			releaseSha,
			"-m",
			"chore: backmerge main into staging",
		);
	} catch (error) {
		if (!(await git("ls-files", "--unmerged"))) {
			throw error;
		}
		await git("merge", "--abort");
		return { conflict: true };
	}
	await git("push", "origin", "HEAD:refs/heads/staging");
	return { conflict: false };
}

if (import.meta.main) {
	const { RELEASE_SHA, GITHUB_OUTPUT } = process.env;
	if (!RELEASE_SHA || !GITHUB_OUTPUT) {
		throw new Error(
			"Release commit and GitHub Actions output path are required",
		);
	}
	const result = await backmerge(RELEASE_SHA, {
		cwd: process.cwd(),
		env: process.env,
	});
	await appendFile(GITHUB_OUTPUT, `conflict=${result.conflict}\n`);
}
