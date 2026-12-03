// ABOUTME: Releases one repository version from Conventional Commits on main.
// ABOUTME: Commits the root package version and publishes GitHub release notes.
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
      '@semantic-release/git',
      {
        assets: ['package.json'],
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
