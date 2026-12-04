// ABOUTME: Releases one repository version from Conventional Commits on main.
// ABOUTME: Commits matching workspace package versions and publishes GitHub release notes.
export default {
  branches: [{ name: 'main' }],
  tagFormat: 'v${version}',
  npmPublish: false,
  plugins: [
    ['@semantic-release/commit-analyzer', { preset: 'conventionalcommits' }],
    [
      '@semantic-release/release-notes-generator',
      { preset: 'conventionalcommits' },
    ],
    ['@semantic-release/npm', { npmPublish: false }],
    [
      '@semantic-release/npm',
      { npmPublish: false, pkgRoot: 'apps/berlin-open-data-mcp' },
    ],
    [
      '@semantic-release/npm',
      { npmPublish: false, pkgRoot: 'apps/datawrapper-mcp' },
    ],
    [
      '@semantic-release/git',
      {
        assets: [
          'package.json',
          'apps/berlin-open-data-mcp/package.json',
          'apps/datawrapper-mcp/package.json',
        ],
        message: 'chore(release): ${nextRelease.version} [skip ci]',
      },
    ],
    [
      '@semantic-release/github',
      {
        successCommentCondition: false,
        releasedLabels: false,
        failCommentCondition: false,
      },
    ],
  ],
};
