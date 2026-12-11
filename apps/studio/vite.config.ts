import { join } from 'node:path';

import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import { configDefaults, defineConfig } from 'vitest/config';

import { repoDevApi } from './server/dev-api.ts';

const REPO_ROOT = join(import.meta.dirname, '../..');

/** Keeps the browser tests on the local dev server, away from the fit3-archive mirror. */
const SKIP_ARCHIVE = { VITE_FIT3_ARCHIVE: '' };

/**
 * The browser tests run in the installed Google Chrome: Playwright's own Chromium build crashes the
 * page when a folder handle is stored in IndexedDB, which the viewer does to reopen the last face.
 */
const TEST_BROWSER_CHANNEL = 'chrome';

/**
 * Browser test files run one at a time: they share one origin-private file system, and
 * new-face.test.tsx empties its `faces` folder, which would pull it out from under a face another
 * file has open.
 */
const SHARE_FILE_SYSTEM_IN_TURNS = false;

/** The browser tests' viewport, as large as the page that holds their iframe so it is not scaled. */
const BROWSER_VIEWPORT = { width: 1440, height: 900 } as const;

export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    repoDevApi(REPO_ROOT),
  ],
  resolve: { tsconfigPaths: true },
  server: { port: 5317 },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['tests/**/*.test.ts'],
          exclude: [...configDefaults.exclude],
          environment: 'node',
          testTimeout: 30_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'browser',
          include: ['tests/**/*.test.tsx'],
          env: SKIP_ARCHIVE,
          testTimeout: 60_000,
          fileParallelism: SHARE_FILE_SYSTEM_IN_TURNS,
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({
              launchOptions: { channel: TEST_BROWSER_CHANNEL },
              contextOptions: { viewport: BROWSER_VIEWPORT },
            }),
            viewport: BROWSER_VIEWPORT,
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
});
