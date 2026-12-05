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

test('verified organization receives an administrator-selected membership and can record stock in the named database', async ({ browser, request }) => {
  test.setTimeout(90_000);
  const prefix = 'http://127.0.0.1:8080/v1/projects/demo-reliefgrid/databases/ai-studio-ee8b156c-8810-4081-ab26-3116296b2532/documents';
  const options = { headers: { Authorization: 'Bearer owner' } };
  const label = 'Isolated organization ' + randomUUID().slice(0, 8);
  const actorEmail = 'reviewer-' + randomUUID() + '@example.com';
  const applicantEmail = 'applicant-' + randomUUID() + '@example.com';
  const adminContext = await browser.newContext();
  const applicantContext = await browser.newContext();
  const seeded: string[] = [];
  const seed = async (path: string, values: Record<string, unknown>) => {
    const fields = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, toFirestoreValue(value)]));
    expect((await request.patch(`${prefix}/${path}`, { ...options, data: { fields } })).ok()).toBeTruthy();
    seeded.push(path);
  };
  try {
    await seed('releaseControls/operations', { institutionalApproval: true });
    await seed('operationalSettings/global', { orgOnboarding: true, liveCommitments: true, emergencySuspension: false });
    const applicant = await applicantContext.newPage();
    await applicant.goto('/account');
    await addGoogleEmulatorAccount(applicant, applicantEmail);
    await applicant.goto('/ngo');
    await applicant.getByRole('textbox', { name: 'Organization name' }).fill(label);
    await applicant.getByRole('textbox', { name: 'Registration number' }).fill('TEST-REG');
    await applicant.getByRole('textbox', { name: 'Operating districts' }).fill('Sample district');
    await applicant.getByRole('textbox', { name: 'Contact email' }).fill(applicantEmail);
    await applicant.getByRole('button', { name: 'Submit Verification Application' }).click();
    await expect(applicant.getByText(label, { exact: true })).toBeVisible();

    const admin = await adminContext.newPage();
    await admin.goto('/account');
    await addGoogleEmulatorAccount(admin, actorEmail);
    const users = await (await request.get(`${prefix}/users`, options)).json();
    const reviewerUid = users.documents?.find((item: { fields: { email: { stringValue: string } } }) =>
      item.fields.email.stringValue === actorEmail)?.fields.uid.stringValue;
    expect(reviewerUid).toBeTruthy();
    await seed(`admins/${reviewerUid}`, { uid: reviewerUid });
    await admin.goto('/admin');
    await admin.getByRole('tab', { name: /Org Verification/ }).click();
    await expect(admin.getByText(label, { exact: true })).toBeVisible();
    await admin.getByRole('textbox', { name: 'Review reason' }).fill('Validated isolated test registration');
    await admin.getByRole('button', { name: 'Approve', exact: true }).click();
    await admin.getByRole('button', { name: 'Members', exact: true }).click();
    await admin.getByLabel('Membership role').selectOption('warehouse_manager');
    await admin.getByRole('button', { name: 'Save membership' }).click();
    await expect(admin.getByText('Membership saved.', { exact: true })).toBeVisible();
    const list = await (await request.get(`${prefix}/organizations`, options)).json();
    const org = list.documents?.find((item: { fields: { name: { stringValue: string } } }) => item.fields.name.stringValue === label);
    expect(org?.fields.verificationStatus.stringValue).toBe('verified');
    const orgId = org.fields.orgId.stringValue;
    const warehouseId = 'warehouse-' + randomUUID();
    await seed(`warehouses/${warehouseId}`, { orgId, warehouseId, status: 'active', name: 'Isolated warehouse' });

    await applicant.goto('/ngo/inventory');
    await applicant.getByRole('textbox', { name: 'Lot code' }).fill('P4-ISOLATED-LOT');
    await applicant.getByRole('spinbutton', { name: 'Quantity', exact: true }).fill('40');
    await applicant.getByRole('button', { name: 'Record Intake' }).click();
    await expect(applicant.getByText('P4-ISOLATED-LOT', { exact: true })).toBeVisible();
    await applicant.reload();
    await expect(applicant.getByText('P4-ISOLATED-LOT', { exact: true })).toBeVisible();

    await admin.getByRole('tab', { name: /Operational Feature Flags/ }).click();
    await admin.getByRole('textbox', { name: 'Mandatory audit reason for flag updates' }).fill('Isolated suspension test');
    await admin.getByRole('button', { name: 'Activate Emergency Suspension' }).click();
    await expect(admin.getByRole('button', { name: 'Lift Suspension' })).toBeVisible();
    const settings = (await (await request.get(`${prefix}/operationalSettings/global`, options)).json()).fields;
    expect(settings.emergencySuspension.booleanValue).toBe(true);
    expect(settings.orgOnboarding.booleanValue).toBe(true);
    expect(settings.liveCommitments.booleanValue).toBe(true);
    await applicant.reload();
    await expect(applicant.getByText('P4-ISOLATED-LOT', { exact: true })).toBeVisible();
    await expect(applicant.getByRole('button', { name: 'Record Intake' })).toHaveCount(0);
  } finally {
    await adminContext.close();
    await applicantContext.close();
    for (const path of seeded) await request.delete(`${prefix}/${path}`, options);
  }
});

test('supplier pledge and volunteer application survive refresh under the operational gate', async ({ browser, request }) => {
  const prefix = 'http://127.0.0.1:8080/v1/projects/demo-reliefgrid/databases/ai-studio-ee8b156c-8810-4081-ab26-3116296b2532/documents';
  const options = { headers: { Authorization: 'Bearer owner' } };
  const incidentId = 'support-' + randomUUID();
  const taskId = 'task-' + randomUUID();
  const fixture: Record<string, Record<string, unknown>> = {
    'releaseControls/operations': { institutionalApproval: true },
    'operationalSettings/global': { publicIncidentInfo: true, liveCommitments: true, volunteerRegistration: true, emergencySuspension: false },
    [`incidents/${incidentId}`]: {
      incidentId, title: 'Isolated support operation', titleHi: 'परीक्षण अभियान', district: 'Sample district',
      state: 'Sample state', status: 'active', publicVisible: true, isSimulation: false,
    },
    [`tasks/${taskId}`]: {
      taskId, incidentId, orgId: 'isolated-org', title: 'Isolated desk support', category: 'admin',
      status: 'open', district: 'Sample district', isHazardousOrSpecialized: false, minAge18: false,
      requiredLanguages: [], requiredQualifications: [], slotsNeeded: 2, slotsFilled: 0,
      shiftStartIso: new Date(Date.now() + 3_600_000).toISOString(),
      shiftEndIso: new Date(Date.now() + 2 * 3_600_000).toISOString(),
    },
  };
  const context = await browser.newContext();
  try {
    for (const [path, values] of Object.entries(fixture)) {
      const fields = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, toFirestoreValue(value)]));
      expect((await request.patch(`${prefix}/${path}`, { ...options, data: { fields } })).ok()).toBeTruthy();
    }
    const page = await context.newPage();
    await page.goto('/account');
    await addGoogleEmulatorAccount(page, 'support-' + randomUUID() + '@example.com');
    await page.goto('/supplier');
    await page.getByRole('spinbutton', { name: 'Quantity offered' }).fill('3');
    await page.getByLabel('Packaging unit').selectOption('case_12l');
    await page.getByLabel('Available until').fill(new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10));
    await page.getByRole('button', { name: 'Send supply offer' }).click();
    await expect(page.getByRole('cell', { name: '36 liter', exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('cell', { name: '36 liter', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await expect(page.getByRole('cell', { name: 'withdrawn', exact: true })).toBeVisible();

    await page.goto('/volunteer');
    await page.getByLabel('Availability', { exact: true }).fill('Weekend desk support');
    await page.getByRole('button', { name: 'Save Profile & Safety Policy' }).click();
    await expect(page.getByText('Volunteer profile saved.', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Availability', { exact: true })).toHaveValue('Weekend desk support');
    await expect(page.getByRole('heading', { name: 'Isolated desk support', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Apply for task', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Request assignment', exact: true }).click();
    await expect(page.getByText('status: proposed', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText('status: proposed', { exact: true })).toBeVisible();
  } finally {
    await context.close();
    for (const path of Object.keys(fixture)) await request.delete(`${prefix}/${path}`, options);
  }
});
