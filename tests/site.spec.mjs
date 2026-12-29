// The public page (site/), with the player taken from the extension as site/build.sh does.
import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.said = [];
    const voices = [{ name: 'Test', lang: 'en-US', localService: true, default: true, voiceURI: 'en' }];
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { speaking: false, getVoices: () => voices,
      cancel() {}, speak(u) { if (u.text) { window.said.push(u.text); setTimeout(() => u.onstart && u.onstart({}), 5); } } } });
    window.SpeechSynthesisUtterance = function (text) { this.text = text; };
    window.Audio = function () { this.play = () => Promise.resolve(); this.pause = () => {}; };
  });
  await page.route('https://site.test/**', (route) => {
    const { pathname } = new URL(route.request().url());
    const file = pathname.startsWith('/tts-reader/') ? '../_extensions' + pathname : '../site' + (pathname === '/' ? '/index.html' : pathname);
    return route.fulfill({ path: fileURLToPath(new URL(file, import.meta.url)) });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://site.test/', { waitUntil: 'load' });
  expect(errors).toEqual([]);
});

test('the page reads itself, and gives way to a sample', async ({ page }) => {
  await page.getByRole('button', { name: 'Read this page to me' }).click();
  await expect.poll(() => page.evaluate(() => window.said[0])).toBe('Click any word. It reads from there.');
  await expect(page.locator('#tts-play')).toHaveText(/Pause/);
  const sample = page.getByRole('button', { name: 'af_heart' });
  await sample.click();
  await expect(sample).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#tts-play')).toHaveText(/Resume/);
  await page.locator('#tts-play').click();
  await expect(sample).toHaveAttribute('aria-pressed', 'false');
});

test('one set of instructions at a time, by click or by arrow', async ({ page }) => {
  await expect(page.locator('#google')).toBeVisible();
  await expect(page.locator('#local')).toBeHidden();
  await page.getByRole('tab', { name: 'Azure key' }).click();
  await expect(page.locator('#azure')).toBeVisible();
  await expect(page.locator('#google')).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#local')).toBeVisible();
});

test('nothing leaves a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 340, height: 640 });
  await expect(page.locator('#tts-voice')).toBeHidden();
  await page.getByRole('button', { name: 'Reading options' }).click();
  await expect(page.locator('#tts-voice')).toBeVisible();
  await page.locator('#tts-reader-bar summary', { hasText: 'Reading' }).click();
  await expect(page.getByLabel('Adapt for listening')).toBeChecked();
  const panel = await page.locator('.tts-opts-panel').boundingBox();
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(340);
  expect(panel.y).toBeGreaterThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(340);
});
