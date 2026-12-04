// ABOUTME: Installs Git hooks for local development checkouts.
// ABOUTME: Keeps hook setup out of CI and production dependency installs.

import { existsSync } from 'node:fs';

if (
  process.env.CI !== 'true' &&
  process.env.NODE_ENV !== 'production' &&
  existsSync('.git')
) {
  const { default: husky } = await import('husky');
  const error = husky();
  if (error) throw new Error(error);
}
