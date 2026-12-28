import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
/** A browser already on this computer, instead of Playwright's own. */
const executablePath = process.env.CHROMIUM_PATH || undefined;
/** Draws WebGL without a graphics card. */
const chromium = { launchOptions: { executablePath, args: ['--enable-unsafe-swiftshader'] } };

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: Boolean(process.env.CI),
  // No retries: a test that only passes sometimes should be fixed, not hidden.
  retries: 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    trace: 'retain-on-failure',
    // The opening has its own unit tests, and would slow every test here.
    contextOptions: { reducedMotion: 'reduce' },
  },
  projects: [
    { name: 'computer', use: { ...devices['Desktop Chrome'], ...chromium } },
    { name: 'android', use: { ...devices['Pixel 7'], ...chromium } },
    { name: 'iphone', use: devices['iPhone 15'], testIgnore: 'island.spec.js' },
  ],
  webServer: {
    command: `python3 -m http.server ${PORT} --bind 127.0.0.1 --directory _site`,
    port: PORT,
    reuseExistingServer: false,
    stderr: 'ignore',
  },
});
