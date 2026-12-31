import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: 'tests/e2e', timeout: 90000, workers: 1, reporter: 'list', use: { baseURL: 'http://127.0.0.1:4173', launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } },
  webServer: { command: 'npx tsx tests/e2e/server.ts', url: 'http://127.0.0.1:4173/healthz', reuseExistingServer: false } });
