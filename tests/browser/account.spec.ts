import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { toFirestoreValue } from '../../src/worker/firestoreRest';

test.describe.configure({ timeout: 60_000 });

test.skip(process.env.RELIEFGRID_BROWSER_RECOVERY !== '1', 'Requires the local Firebase Auth and Firestore emulators.');

async function openGooglePopup(page: Page) {
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('main').getByRole('button', { name: 'Sign in with Google' }).click(),
  ]);
  await expect(popup.getByText('Sign-in with Google.com', { exact: true })).toBeVisible();
  return popup;
}

async function addGoogleEmulatorAccount(page: Page, email: string) {
  const popup = await openGooglePopup(page);
  await popup.getByText('Add new account').click();
  await popup.locator('#email-input').fill(email);
  await popup.locator('#display-name-input').fill('Profile verification');
  await popup.getByRole('button', { name: 'Sign in with Google.com' }).click();
  await expect(page.getByLabel('Display name')).toHaveValue('Profile verification', { timeout: 20_000 });
}

test('Google emulator account creates and updates a Firestore profile across independent browser contexts', async ({ browser }) => {
  const email = `profile-${randomUUID()}@example.com`;
  const first = await browser.newContext();
  const second = await browser.newContext();
  try {
    const page = await first.newPage();
    await page.goto('/account');
    await addGoogleEmulatorAccount(page, email);
    await page.getByLabel('Display name').fill('Cloud profile verification');
    await page.getByRole('button', { name: 'Save name' }).click();
    await expect(page.getByRole('status')).toHaveText('Profile saved.');
    await page.reload();
    await expect(page.getByLabel('Display name')).toHaveValue('Cloud profile verification');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('main').getByRole('button', { name: 'Sign in with Google' })).toBeVisible();

    const newPage = await second.newPage();
    await newPage.goto('/account');
    const reauth = await openGooglePopup(newPage);
    await reauth.getByText(email, { exact: true }).click();
    await expect(newPage.getByLabel('Display name')).toHaveValue('Cloud profile verification');
    await newPage.goto('/admin');
    await expect(newPage.getByText('This workspace is available to authorized coordinators and administrators.')).toBeVisible();
    await newPage.goto('/citizen');
    await expect(newPage.getByRole('heading', { name: 'Assistance requests are closed' })).toBeVisible();
  } finally {
    await first.close();
    await second.close();
  }
});

test('citizen offline submission survives sync, refresh and a different session, and can be withdrawn', async ({ browser, request }) => {
  const prefix = 'http://127.0.0.1:8080/v1/projects/demo-reliefgrid/databases/ai-studio-ee8b156c-8810-4081-ab26-3116296b2532/documents';
  const options = { headers: { Authorization: 'Bearer owner' } };
  const email = `citizen-${randomUUID()}@example.com`;
  const incidentId = `incident-${randomUUID()}`;
  const fixtures = {
    'releaseControls/operations': { institutionalApproval: true },
    'operationalSettings/global': { publicIncidentInfo: true, citizenRequests: true, emergencySuspension: false },
    [`incidents/${incidentId}`]: {
      incidentId, title: 'Isolated relief incident', titleHi: 'परीक्षण अभियान', status: 'active',
      publicVisible: true, district: 'Sample district', state: 'Sample state', isSimulation: false,
    },
  };
  const context = await browser.newContext();
  const fresh = await browser.newContext();
  try {
    for (const [path, values] of Object.entries(fixtures)) {
      const fields = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, toFirestoreValue(value)]));
      expect((await request.patch(`${prefix}/${path}`, { ...options, data: { fields } })).ok()).toBeTruthy();
    }
    const page = await context.newPage();
    await page.goto('/account');
    await addGoogleEmulatorAccount(page, email);
    await page.goto('/citizen');
    await expect(page.getByLabel('Estimated quantity needed')).toBeVisible();
    await page.getByLabel('Estimated quantity needed').fill('3');
    await page.getByLabel('Ward, village or nearby landmark').fill('Isolated Ward 7');
    await page.getByLabel('Brief need description (no Aadhaar or medical diagnoses)').fill('Three sealed water bottles for the isolated browser test.');
    await page.getByRole('checkbox', { name: /I consent/ }).check();
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Save Offline to Sync Queue' }).click();
    await expect(page.getByText('Saved on this device. Waiting to send.')).toBeVisible();
    await expect(page.getByRole('button', { name: /Isolated Ward 7/ })).toHaveCount(0);
    await context.setOffline(false);
    await page.getByRole('button', { name: /Saved updates.*Online/i }).click();
    await page.getByRole('button', { name: 'Sync Pending Now' }).click();
    await expect(page.getByRole('button', { name: /Retry Request/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Close sync queue' }).click();
    await page.reload();
    await page.getByRole('button', { name: /Isolated Ward 7/ }).click();
    await expect(page.getByRole('button', { name: 'Withdraw request' })).toBeVisible();
    const requestId = await page.getByRole('cell', { name: /^req_[a-f0-9-]+$/ }).innerText();
    expect((await request.get(`${prefix}/assistanceRequests/${requestId}`)).status()).toBe(403);
    const stored = await request.get(`${prefix}/assistanceRequests/${requestId}`, options);
    expect((await stored.json()).fields.createdAt.timestampValue).toBeTruthy();
    await page.getByRole('button', { name: 'Withdraw request' }).click();
    await expect(page.getByRole('table').getByText('withdrawn', { exact: true })).toBeVisible();

    const signedOut = await fresh.newPage();
    await signedOut.goto('/account');
    const popup = await openGooglePopup(signedOut);
    await popup.getByText(email, { exact: true }).click();
    await expect(signedOut.getByLabel('Display name')).toBeVisible();
    await signedOut.goto('/citizen');
    await signedOut.getByRole('button', { name: /Isolated Ward 7/ }).click();
    await expect(signedOut.getByRole('table').getByText('withdrawn', { exact: true })).toBeVisible();
  } finally {
    await context.close();
    await fresh.close();
    for (const path of Object.keys(fixtures)) await request.delete(`${prefix}/${path}`, options);
  }
});
