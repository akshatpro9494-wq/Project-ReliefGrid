import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const simulation = process.env.RELIEFGRID_BROWSER_SIMULATION === '1';
const captureDir = process.env.RELIEFGRID_CAPTURE_DIR;

test.describe('Crisis Field production', () => {
  test.skip(simulation, 'Production verification uses the Worker build.');

  test('home, appearance, language, keyboard navigation and reduced motion', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Every resource.');
    await expect(page.getByRole('link', { name: 'Call 112' })).toHaveAttribute('href', 'tel:112');
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('searchbox')).toBeFocused();
    await page.getByRole('searchbox').fill('Assistance');
    await page.getByRole('dialog').getByRole('button', { name: 'Assistance' }).click();
    await expect(page).toHaveURL(/\/citizen$/);
    await expect(page.getByRole('heading', { name: 'Relief assistance' })).toBeVisible();
    await page.getByRole('button', { name: 'Preferences' }).click();
    await page.getByLabel('Appearance').selectOption('dark');
    await page.getByLabel('Language').selectOption('hi');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'पसंद' })).toBeFocused();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-appearance', 'dark');
    await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('राहत सहायता');
    expect(await page.getByRole('main').evaluate((main) => parseFloat(getComputedStyle(main).transitionDuration) < 0.002)).toBeTruthy();
  });

  test('mobile navigation fits narrow phones and offers all public workspaces', async ({ page }) => {
    for (const width of [320, 360, 390, 430, 768, 1024, 1440, 1920, 2560]) {
      await page.setViewportSize({ width, height: 850 });
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'More' }).click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Volunteer' })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Organizations' }).click();
    await expect(page.getByRole('heading', { name: 'Organization registration' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sign in to register' })).toBeVisible();
  });

  test('deep links, authentication boundary and simulation isolation', async ({ page, request }) => {
    await page.goto('/admin/allocations?sim=1');
    await expect(page.getByText('This workspace is available to authorized coordinators and administrators.')).toBeVisible();
    await expect(page.getByRole('main').getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
    await expect(page.getByText('FICTIONAL DATA ONLY')).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Operations' })).toBeVisible();
    await page.goto('/map');
    await expect(page.getByRole('heading', { name: 'Relief centres and areas' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Public layers' })).toHaveCount(0);
    const health = await request.get('/api/health');
    expect(health.ok()).toBeTruthy();
    expect((await health.json()).worker.runtime).toBe('cloudflare-workers');
    expect((await request.get('/api/v1/auth/verify')).status()).toBe(401);
    expect((await request.get('/api/v1/benchmark')).status()).toBe(404);
    expect((await request.post('/api/v1/allocations/simulate-concurrency')).status()).toBe(404);
    expect((await request.get('/api/v1/unknown')).headers()['content-type']).toContain('application/json');
    expect((await request.get('/manifest.webmanifest')).ok()).toBeTruthy();
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`homepage automated accessibility · ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(result.violations).toEqual([]);
    });
  }

  test('warm offline navigation still opens the app shell', async ({ page, context }) => {
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBeTruthy();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await context.setOffline(true);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Every resource.');
  });
});

test('capture representative Crisis Field workspaces', async ({ page }) => {
  test.skip(!captureDir, 'Screenshots are collected in CI.');
  test.setTimeout(90_000);
  const folder = join(captureDir!, simulation ? 'exercise' : 'production');
  await mkdir(folder, { recursive: true });
  const routes = simulation
    ? [['ngo', 'Organization workspace'], ['ngo/inventory', 'Organization workspace'], ['ngo/consignments', 'Consignment timeline'], ['admin/allocations', 'Relief operations'], ['volunteer', 'Volunteer assignments'], ['map', 'Relief centres and areas']]
    : [['', 'Every resource.'], ['citizen', 'Relief assistance'], ['supplier', 'Supply contributions'], ['volunteer', 'Volunteer assignments'], ['ngo', 'Organization registration'], ['map', 'Relief centres and areas'], ['admin', 'Operations']];
  for (const mode of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: mode, reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const [route, heading] of routes) {
      await page.goto('/' + route + (simulation ? '?sim=1' : ''));
      if (simulation) await expect(page.getByText('FICTIONAL DATA ONLY')).toBeVisible();
      await expect(page.getByRole('heading', { name: heading, exact: route !== '' })).toBeVisible();
      await page.screenshot({ path: join(folder, (route.replace('/', '-') || 'home') + '-' + mode + '.png'), animations: 'disabled' });
    }
  }
  if (!simulation) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await page.getByRole('button', { name: 'More' }).click();
    await page.screenshot({ path: join(folder, 'mobile-navigation.png'), animations: 'disabled' });
  }
});

test.describe('Local exercise workflows', () => {
  test.skip(!simulation, 'Simulation fixtures are available only with the development server.');

  test('inventory search, expandable lot records and consignment timeline', async ({ page }) => {
    await page.goto('/ngo/inventory?sim=1');
    await expect(page.getByText('FICTIONAL DATA ONLY')).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    await page.getByRole('searchbox').fill('no-such-lot');
    await expect(page.getByText('No lots match your search.')).toBeVisible();
    await page.getByRole('searchbox').clear();
    await page.locator('tbody summary').first().click();
    await expect(page.locator('tbody details[open]').first()).toBeVisible();
    await page.getByRole('tab', { name: /Consignments/ }).click();
    await expect(page.getByRole('heading', { name: 'Consignment timeline' })).toBeVisible();
    await expect(page.locator('.field-timeline [aria-current="step"]')).toHaveCount(1);
  });

  test('simulation mode preserves offline drafts and queue controls', async ({ page }) => {
    await page.goto('/citizen?sim=1');
    await expect(page.getByText('FICTIONAL DATA ONLY')).toBeVisible();
    await page.getByLabel('Ward, village or nearby landmark').fill('Local exercise');
    await expect.poll(() => page.evaluate(async () => {
      const request = indexedDB.open('reliefgrid_offline_v1');
      return new Promise<boolean>((resolve) => {
        request.onerror = () => resolve(false);
        request.onsuccess = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains('drafts')) { db.close(); resolve(false); return; }
          const records = db.transaction('drafts').objectStore('drafts').getAll();
          records.onsuccess = () => { db.close(); resolve(records.result.some((item) => item.data.localityText === 'Local exercise')); };
        };
      });
    })).toBeTruthy();
    await page.reload();
    await expect(page.getByLabel('Ward, village or nearby landmark')).toHaveValue('Local exercise');
    await page.getByRole('button', { name: /Saved updates/ }).click();
    await expect(page.getByRole('dialog', { name: 'Saved updates' }).getByText('Simulate offline')).toBeVisible();
  });
});
