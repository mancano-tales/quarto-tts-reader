import { defineConfig, devices } from '@playwright/test';

// BROWSER_CHANNEL=msedge (or chrome) uses the browser already installed, with nothing to download.
const channel = process.env.BROWSER_CHANNEL;
const installed = [{ name: channel, use: { channel } }];
const all = [
  { name: 'chromium', use: devices['Desktop Chrome'] },
  { name: 'firefox', use: devices['Desktop Firefox'] },
  { name: 'webkit', use: devices['Desktop Safari'] },
  { name: 'iphone', use: devices['iPhone 15'] },
  { name: 'android', use: devices['Pixel 7'] },
];
export default defineConfig({
  testMatch: '*.spec.mjs',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  projects: channel ? installed : all,
});
