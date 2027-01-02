import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = 'http://127.0.0.1:4173';
const output = process.env.SCREENSHOT_DIR || 'regression-screenshots';
const widths = [320, 390, 768, 920, 1024, 1440];
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
async function visible(locator) {
  await locator.waitFor({ state: 'visible', timeout: 10000 });
}
async function layout(page, width) {
  const viewport = await page.evaluate(() => ({
    scroll: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    width: document.documentElement.clientWidth
  }));
  assert(viewport.scroll <= viewport.width + 1, 'Horizontal overflow at ' + width + 'px: ' + JSON.stringify(viewport));
  await visible(page.locator('h1').first());
}
async function anchors(page) {
  assert.deepEqual(await page.locator('a[href^="#"]').evaluateAll(links => links
    .map(a => a.getAttribute('href')).filter(h => h.length > 1 && !document.getElementById(decodeURIComponent(h.slice(1))))), [], 'Broken internal anchor');
}
async function avatar(page) {
  const img = page.locator('header img.brand-avatar');
  await visible(img);
  await img.evaluate(el => el.decode());
  assert(await img.evaluate(el => el.naturalWidth > 0 && el.getBoundingClientRect().width >= 30), 'Avatar missing or disproportionately small');
}
try {
  for (const width of widths) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      
      
      if (url.origin === origin && ['GET', 'HEAD'].includes(route.request().method())) return route.continue();
      return route.abort();
    });
    const goto = async route => {
      const res = await page.goto(origin + route, { waitUntil: 'networkidle' });
      assert(res?.ok(), 'Failed route ' + route);
    };
    try {
      await goto('/');
      await layout(page, width);
      await anchors(page);
      await avatar(page);
      assert.equal(await page.locator('.project-card').count(), 5, 'Artwork gallery incomplete');
      const toggle = page.locator('.nav-toggle');
      if (await toggle.isVisible()) {
        await toggle.click();
        assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
        await visible(page.locator('#primary-navigation'));
        await page.keyboard.press('Escape');
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        assert(await toggle.evaluate(el => document.activeElement === el), 'Menu focus not restored');
      } else {
        await visible(page.locator('#primary-navigation a[href="#work"]'));
      }
      const trigger = page.locator('.hero-artwork-button');
      await trigger.click();
      const dialog = page.getByRole('dialog');
      await visible(dialog);
      const close = dialog.getByRole('button', { name: 'Close enlarged artwork' });
      assert(await close.evaluate(el => document.activeElement === el), 'Lightbox initial focus');
      await page.keyboard.press('Shift+Tab');
      assert(await dialog.getByRole('link').evaluate(el => document.activeElement === el), 'Lightbox focus trap');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert(await trigger.evaluate(el => document.activeElement === el), 'Lightbox focus restoration');
      await page.evaluate(() => window.scrollTo(0,0));
      await page.screenshot({ path: path.join(output, 'home-' + width + '.png') });
      assert.deepEqual(errors, [], 'Uncaught browser errors at ' + width);
      console.log('PASS ' + width + 'px');
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
