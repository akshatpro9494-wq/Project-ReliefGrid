import { defineConfig } from '@playwright/test';

const useEmulators = process.env.RELIEFGRID_BROWSER_RECOVERY === '1';
const isDevelopment = useEmulators || process.env.RELIEFGRID_BROWSER_SIMULATION === '1';
const port = isDevelopment ? 3000 : 8787;
const url = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: 'tests/browser',
  timeout: 25_000,
  workers: 2,
  use: {
    baseURL: url,
    launchOptions: process.env.RELIEFGRID_BROWSER_PATH ? { executablePath: process.env.RELIEFGRID_BROWSER_PATH } : undefined,
  },
  webServer: {
    command: isDevelopment ? 'npm run dev' : 'npm run dev:worker -- --local --ip 127.0.0.1',
    env: useEmulators ? { VITE_RELIEFGRID_EMULATORS: '1', DISABLE_HMR: 'true' } : undefined,
    url: `${url}/api/health`,
    timeout: 60_000,
    reuseExistingServer: false,
  },
});
