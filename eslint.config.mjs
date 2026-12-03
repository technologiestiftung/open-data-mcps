// ABOUTME: Checks JavaScript and TypeScript with Unicorn's unopinionated rules.
// ABOUTME: Parses TypeScript syntax without loading a second TypeScript compiler.
import { defineConfig, globalIgnores } from 'eslint/config';
import babelParser from '@babel/eslint-parser';
import unicorn from 'eslint-plugin-unicorn';
import globals from 'globals';

export default defineConfig([
  globalIgnores(['**/dist/**', '**/node_modules/**']),
  {
    files: ['**/*.{js,cjs,mjs,ts}'],
    extends: [unicorn.configs.unopinionated],
    languageOptions: { globals: globals.node },
    rules: {
      // MCP transports use callback properties rather than DOM EventTarget methods.
      'unicorn/prefer-add-event-listener': [
        'error',
        {
          excludedPackages: [
            '@modelcontextprotocol/sdk/server/streamableHttp.js',
          ],
        },
      ],
    },
  },
  {
    files: ['apps/*/src/index.ts'],
    rules: {
      // MCP entrypoints also export the server used by the HTTP transport.
      'unicorn/no-exports-in-scripts': 'off',
    },
  },
  {
    files: [
      'apps/datawrapper-mcp/src/tests/test-choropleth-integration.ts',
      'apps/datawrapper-mcp/src/tests/verify-basemap-keys.ts',
    ],
    rules: {
      // Standalone API checks report configuration failures with an exit status.
      'unicorn/no-process-exit': 'off',
    },
  },
  {
    files: ['**/*.ts'],
    languageOptions: {
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: {
          babelrc: false,
          configFile: false,
          parserOpts: { plugins: ['typescript'] },
        },
      },
    },
  },
]);
