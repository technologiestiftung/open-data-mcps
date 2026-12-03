// ABOUTME: Exercises version calculation and workspace-version commits with real Git.
// ABOUTME: Publishes only to a temporary bare repository, never GitHub or npm.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import semanticRelease from 'semantic-release';
import config from '../release.config.mjs';
import { releaseTarget } from './release-target.mjs';

const exec = promisify(execFile);
const projectRoot = path.resolve(import.meta.dirname, '..');
const packagePaths = [
  'package.json',
  'apps/berlin-open-data-mcp/package.json',
  'apps/datawrapper-mcp/package.json',
];

test('releases patch, minor, and major versions with matching package and Git tags', async (t) => {
  const fixture = await mkdtemp(path.join(os.tmpdir(), 'mcp-release-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const cwd = path.join(fixture, 'repo');
  const remote = path.join(fixture, 'remote.git');
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    GIT_AUTHOR_NAME: 'Release checks',
    GIT_AUTHOR_EMAIL: 'release-checks@example.invalid',
    GIT_COMMITTER_NAME: 'Release checks',
    GIT_COMMITTER_EMAIL: 'release-checks@example.invalid',
    NPM_CONFIG_CACHE: path.join(fixture, 'npm-cache'),
  };
  await mkdir(cwd);
  async function git(...args) {
    const { stdout } = await exec('git', args, { cwd, env });
    return stdout.trim();
  }
  await exec('git', ['init', '--bare', '--initial-branch=main', remote], {
    env,
  });
  await git('init', '--initial-branch=main');
  for (const packagePath of packagePaths) {
    await mkdir(path.dirname(path.join(cwd, packagePath)), { recursive: true });
    await writeFile(
      path.join(cwd, packagePath),
      `${JSON.stringify({ name: packagePath === 'package.json' ? 'release-checks' : path.basename(path.dirname(packagePath)), version: '1.0.0', private: true }, null, 2)}\n`,
    );
  }
  await writeFile(
    path.join(cwd, 'pnpm-workspace.yaml'),
    "# ABOUTME: Includes both applications in the release fixture workspace.\n# ABOUTME: Exercises frozen installs across prepared application versions.\npackages:\n  - 'apps/*'\n",
  );
  await writeFile(
    path.join(cwd, '.gitignore'),
    '# ABOUTME: Excludes dependencies from the Git release fixture.\n# ABOUTME: Keeps the dependency-resolution link outside release commits.\nnode_modules\n',
  );
  await writeFile(
    path.join(cwd, 'pnpm-lock.yaml'),
    "# ABOUTME: Locks the dependency-free release fixture.\n# ABOUTME: Verifies version commits remain compatible with frozen installs.\nlockfileVersion: '9.0'\nimporters:\n  .: {}\n  apps/berlin-open-data-mcp: {}\n  apps/datawrapper-mcp: {}\n",
  );
  await git(
    'add',
    ...packagePaths,
    '.gitignore',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
  );
  await git('commit', '-m', 'chore: initialize release fixture');
  await git('tag', 'v1.0.0');
  await git('remote', 'add', 'origin', pathToFileURL(remote).href);
  await git('push', '-u', 'origin', 'main', '--tags');
  const modules = path.join(cwd, 'node_modules');
  await symlink(path.join(projectRoot, 'node_modules'), modules, 'dir');

  let logs = '';
  const output = new Writable({
    write(chunk, encoding, callback) {
      logs += String(chunk);
      callback();
    },
  });
  const options = {
    ...config,
    ci: false,
    repositoryUrl: pathToFileURL(remote).href,
    // GitHub publication is outside the local Git fixture.
    plugins: config.plugins.filter(
      (plugin) =>
        (Array.isArray(plugin) ? plugin[0] : plugin) !==
        '@semantic-release/github',
    ),
  };
  for (const [message, version] of [
    ['fix: handle a resource', '1.0.1'],
    ['feat: expose a tool', '1.1.0'],
    ['feat!: require a resource identifier', '2.0.0'],
  ]) {
    await git('commit', '--allow-empty', '-m', message);
    await git('push', 'origin', 'main');
    const triggeringSha = await git('rev-parse', 'HEAD');
    const result = await semanticRelease(options, {
      cwd,
      env,
      stdout: output,
      stderr: output,
    });
    assert.ok(result, logs);
    assert.equal(result.nextRelease.version, version);
    const sha = await git('rev-parse', 'HEAD');
    assert.equal(result.nextRelease.gitHead, sha);
    assert.equal(await git('rev-parse', `v${version}`), sha);
    for (const packagePath of packagePaths) {
      assert.equal(
        JSON.parse(await readFile(path.join(cwd, packagePath), 'utf8')).version,
        version,
        `prepared ${packagePath}`,
      );
      assert.equal(
        JSON.parse(await git('show', `v${version}:${packagePath}`)).version,
        version,
        `tagged ${packagePath}`,
      );
    }
    assert.deepEqual(
      new Set(
        (
          await git('diff-tree', '--no-commit-id', '--name-only', '-r', sha)
        ).split('\n'),
      ),
      new Set(packagePaths),
    );
    assert.equal(await git('status', '--porcelain'), '');
    assert.equal(
      await git('ls-remote', 'origin', `refs/tags/v${version}`),
      `${sha}\trefs/tags/v${version}`,
    );
    assert.match(await git('log', '-1', '--format=%s'), /\[skip ci\]$/);
    assert.deepEqual(releaseTarget(result, triggeringSha, sha), {
      tag: `v${version}`,
      sha,
    });
    if (version === '1.0.1') {
      // Recreate a workflow rerun from its triggering commit in this fixture.
      await git('reset', '--hard', triggeringSha);
      const rerun = await semanticRelease(options, {
        cwd,
        env,
        stdout: output,
        stderr: output,
      });
      assert.equal(rerun, false);
      const remoteHead = (
        await git('ls-remote', 'origin', 'refs/heads/main')
      ).split(/\s+/, 1)[0];
      assert.throws(
        () => releaseTarget(rerun, triggeringSha, remoteHead),
        /main advanced/,
      );
      await git('reset', '--hard', sha);
    }
  }

  await git('commit', '--allow-empty', '-m', 'chore: maintain tooling');
  await git('push', 'origin', 'main');
  const head = await git('rev-parse', 'HEAD');
  assert.equal(
    await semanticRelease(options, {
      cwd,
      env,
      stdout: output,
      stderr: output,
    }),
    false,
  );
  assert.equal(await git('rev-parse', 'HEAD'), head);
  assert.deepEqual(releaseTarget(false, head, head), { tag: '', sha: head });
  // Unlink only the fixture's dependency link before pnpm manages its directory.
  await unlink(modules);
  await exec('pnpm', ['install', '--frozen-lockfile'], { cwd, env });
});
