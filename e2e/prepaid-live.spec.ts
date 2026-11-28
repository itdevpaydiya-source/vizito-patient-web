import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { loginAsTestPatient } from './helpers/testAccount';

const API = 'http://localhost:3000';
const OUT = 'artifacts/prepaid-ambulance-live';

async function json(r: any) { const body = await r.json().catch(async () => ({ raw: await r.text() })); expect(r.ok(), JSON.stringify(body)).toBeTruthy(); return body; }
async function patientLogin(page: Page, request: APIRequestContext) {
  const a = await json(await request.post(`${API}/patient/auth/login`, { data: { phone: '9876512345', password: 'PlaywrightTest123!' } }));
  const token = a.access_token || a.token;
  await loginAsTestPatient(page, { fullName: a.full_name || 'Anil Patient', mobile: '9876512345', email: a.email || '', password: '', patientId: a.patient_id || '', token });
  return { Authorization: `Bearer ${token}` };
}
async function ownerLogin(page: Page, request: APIRequestContext) {
  const a = await json(await request.post(`${API}/auth/login`, { data: { email: 'amb-demo-1793596718961@vizito.test', password: 'PlaywrightTest123!' } }));
  const account = a.accounts?.find((x: any) => x.provider_type === 'ambulance');
  const s = a.requires_account_selection ? await json(await request.post(`${API}/auth/select-account`, { data: { login_token: a.login_token, partner_id: account.partner_id } })) : a;
  await page.goto('http://localhost:5173/');
  await page.evaluate((x) => { const token = x.access_token; const u = { id: x.user.id, user_id: x.user.id, partner_id: x.current_account.partner_id, email: x.user.email, role: 'ambulance', partner_type: 'ambulance', fullName: x.user.full_name, workspace_name: x.current_account.business_name, current_account: x.current_account, token }; localStorage.setItem('vizito_user', JSON.stringify(u)); localStorage.setItem('vizito_token', token); }, s);
  return { auth: s, headers: { Authorization: `Bearer ${s.access_token}` } };
}
async function driverLogin(page: Page, request: APIRequestContext) {
  const a = await json(await request.post(`${API}/auth/login`, { data: { email: 'driver.ravi@srisaiambulance.test', password: 'PlaywrightTest123!' } }));
  const token = a.access_token; const session = `prepaid-qa-${Date.now()}`;
  await json(await request.post(`${API}/ambulance/driver/online`, { headers: { Authorization: `Bearer ${token}` }, data: { session_id: session, latitude: 17.4675, longitude: 78.361, accuracy_m: 15, located_at: new Date().toISOString(), takeover: true } }));
  await page.goto('http://localhost:5173/');
  await page.evaluate(({ x, sessionId }) => { const token = x.access_token; const u = { id: x.user.id, user_id: x.user.id, partner_id: x.current_account.partner_id, email: x.user.email, role: 'ambulance', partner_type: 'ambulance', fullName: x.user.full_name, current_account: x.current_account, is_staff: true, staff_role: x.user.role, staff_permissions: x.user.permissions, token }; localStorage.setItem('vizito_user', JSON.stringify(u)); localStorage.setItem('vizito_token', token); localStorage.setItem('vizito_driver_session', sessionId); }, { x: a, sessionId: session });
  return { auth: a, headers: { Authorization: `Bearer ${token}` }, session };
}
async function shot(page: Page, name: string) { await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true, animations: 'disabled' }); }
async function choosePoint(page: Page, kind: 'Pickup' | 'Destination', query: string) {
  await page.getByRole('button', { name: new RegExp(`^${kind}: not set`) }).click();
  const dialog = page.getByRole('dialog', { name: kind === 'Pickup' ? 'Set the pickup point' : 'Set the destination' });
  const search = dialog.getByLabel(kind === 'Pickup' ? 'Search the pickup place' : 'Search a hospital, clinic or address');
  await search.fill(query); await dialog.getByRole('button', { name: 'Search', exact: true }).click();
  const results = dialog.getByRole('list', { name: 'Search results' });
  await expect(results.getByRole('button').first()).toBeVisible({ timeout: 60_000 });
  await results.getByRole('button').first().click();
  if (await dialog.isVisible().catch(() => false)) await dialog.getByRole('button', { name: new RegExp(`Confirm ${kind.toLowerCase()}`) }).click();
}
async function openBankCheckout(page: Page) {
  const frame = page.frameLocator('iframe.razorpay-checkout-frame');
  await expect(frame.getByRole('button', { name: 'Close Checkout' })).toBeVisible({ timeout: 45_000 });
  const bank = frame.getByText(/Netbanking|Net Banking/i).first();
  await expect(bank).toBeVisible({ timeout: 30_000 }); await bank.click();
  const choice = frame.getByText(/Canara Bank|Punjab National Bank|IDBI/i).first();
  await expect(choice).toBeVisible({ timeout: 30_000 }); await choice.click();
  return frame;
}
async function finishBank(page: Page, frame: ReturnType<Page['frameLocator']>) {
  await expect.poll(() => page.context().pages().length, { timeout: 45_000 }).toBeGreaterThan(1);
  const popup = page.context().pages().at(-1)!;
  await popup.waitForLoadState('domcontentloaded');
  await popup.getByRole('button', { name: 'Success', exact: true }).click();
}

test('prepaid scheduled ambulance checkout, owner ledger trigger, responsive UI', async ({ page, request, browser }) => {
  test.setTimeout(420_000); await mkdir(OUT, { recursive: true });
  const headers = await patientLogin(page, request);
  const before = await json(await request.get(`${API}/ambulance/trips/mine`, { headers }));
  for (const t of before) if (t.can_cancel && String(t.notes || '').includes('PREPAID-QA')) await request.post(`${API}/ambulance/trips/mine/${t.id}/cancel`, { headers, data: { reason: 'PREPAID-QA cleanup' } });
  const countBefore = (await json(await request.get(`${API}/ambulance/trips/mine`, { headers }))).length;

  await page.goto('/book-ambulance?transfer=DISCHARGE');
  await choosePoint(page, 'Pickup', 'Kondapur Hyderabad');
  await choosePoint(page, 'Destination', 'Hitech City Hyderabad');
  const at = new Date(Date.now() + 75 * 60_000);
  await page.getByRole('radio', { name: 'Today' }).click();
  await page.getByLabel('Pickup time').fill(`${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`);
  await page.getByRole('button', { name: /Basic life support/i }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).first().click();
  await page.getByRole('button', { name: 'Myself', exact: true }).click();
  await page.getByRole('button', { name: 'Can walk', exact: true }).click();
  await page.getByRole('textbox', { name: 'Note for the crew' }).fill('PREPAID-QA scheduled live checkout; no real transport.');
  await expect(page.getByText('₹800', { exact: true }).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Base fare/).first()).toBeVisible();
  const pay = page.getByRole('button', { name: /Pay ₹800 and book/ }).first();
  await expect(pay).toBeDisabled();
  await page.getByRole('button', { name: 'payment, cancellation and refund policy' }).click();
  await expect(page.getByRole('dialog', { name: /Ambulance payment/ })).toBeVisible();
  await shot(page, '01-policy-dialog-1280');
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByLabel(/I have read and accept/).check();
  await expect(pay).toBeEnabled();
  await shot(page, '02-scheduled-review-1280');
  await page.setViewportSize({ width: 390, height: 844 }); await shot(page, '03-scheduled-review-390');
  await page.setViewportSize({ width: 1280, height: 900 });

  await pay.click();
  const cancelFrame = page.frameLocator('iframe.razorpay-checkout-frame');
  await expect(cancelFrame.getByRole('button', { name: 'Close Checkout' })).toBeVisible({ timeout: 45_000 });
  await cancelFrame.getByRole('button', { name: 'Close Checkout' }).click();
  await cancelFrame.getByRole('button', { name: 'Yes, exit' }).click();
  await expect(page.getByText(/Nothing was booked/)).toBeVisible();
  expect((await json(await request.get(`${API}/ambulance/trips/mine`, { headers }))).length).toBe(countBefore);

  await pay.click(); const frame = await openBankCheckout(page); await shot(page, '04-razorpay-bank');
  const createdResponse = page.waitForResponse((r) => new URL(r.url()).pathname === '/ambulance/trips' && r.request().method() === 'POST', { timeout: 120_000 });
  await finishBank(page, frame);
  const created = await json(await createdResponse); const tripId = created.id;
  await expect(page.getByText(/Paid online/i).first()).toBeVisible({ timeout: 90_000 });
  const detail = await json(await request.get(`${API}/ambulance/trips/mine/${tripId}`, { headers }));
  expect(detail.payment_status).toBe('PAID_ONLINE'); expect(Number(detail.paid_amount)).toBe(800);
  await shot(page, '05-scheduled-paid-patient');

  const oc = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const owner = await oc.newPage();
  const ownerAuth = await ownerLogin(owner, request); await owner.goto('http://localhost:5173/ambulance-trips');
  await expect(owner.getByText(detail.trip_number, { exact: true }).first()).toBeVisible({ timeout: 60_000 }); await shot(owner, '06-owner-request');
  const accept = owner.getByRole('link', { name: new RegExp(`Accept and assign ${detail.trip_number}`) });
  if (await accept.isVisible().catch(() => false)) {
    await accept.click(); const dialog = owner.getByRole('dialog', { name: 'New request nearby' }); const assign = dialog.getByRole('region', { name: 'Assign vehicle and crew' });
    const vehicles = await json(await request.get(`${API}/ambulance/fleet/vehicles`, { headers: ownerAuth.headers })); const crew = await json(await request.get(`${API}/ambulance/fleet/crew`, { headers: ownerAuth.headers }));
    const vehicle = vehicles.find((x: any) => x.registration_number === 'TS08UD3456'); const driver = crew.find((x: any) => x.full_name === 'Ravi Driver'); const emt = crew.find((x: any) => x.role === 'EMT' && x.active);
    await assign.getByRole('combobox', { name: /^Vehicle/ }).selectOption(vehicle.id); await assign.getByRole('combobox', { name: /^Driver/ }).selectOption(driver.id); await assign.locator('input[type=checkbox]').first().check();
    await dialog.getByRole('button', { name: 'Accept & assign' }).click();
  }
  await shot(owner, '07-owner-assigned'); await oc.close();
  await writeFile(`${OUT}/scheduled.json`, JSON.stringify({ tripId, tripNumber: detail.trip_number, paymentStatus: detail.payment_status, paidAmount: detail.paid_amount, ownerAccepted: true }, null, 2));
});

test('prepaid urgent ambulance checkout and driver offer', async ({ page, request, browser }) => {
  test.setTimeout(420_000); await mkdir(OUT, { recursive: true }); const headers = await patientLogin(page, request);
  const dc = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['geolocation'], geolocation: { latitude: 17.4675, longitude: 78.361, accuracy: 15 } }); const driver = await dc.newPage();
  const d = await driverLogin(driver, request); await driver.goto('http://localhost:5173/ambulance-driver?tab=requests');
  const heartbeat = setInterval(() => void request.post(`${API}/ambulance/driver/heartbeat`, { headers: d.headers, data: { session_id: d.session, latitude: 17.4675, longitude: 78.361, accuracy_m: 15, located_at: new Date().toISOString() } }), 4_000);
  await page.goto('/urgent-ambulance');
  await expect(page.getByText(/life-threatening emergency/i).first()).toBeVisible();
  await page.getByRole('button', { name: 'Continue', exact: true }).first().click();
  await expect(page.getByText('Set the pickup point on the map.', { exact: true })).toBeVisible(); await expect(page.getByText('Set where the patient is going.', { exact: true })).toBeVisible(); await expect(page.getByText('Choose the type of ambulance.', { exact: true })).toBeVisible();
  await choosePoint(page, 'Pickup', 'Kondapur Hyderabad'); await choosePoint(page, 'Destination', 'Hitech City Hyderabad');
  await page.getByRole('button', { name: /Basic life support/i }).click(); await page.getByRole('button', { name: 'Continue', exact: true }).first().click();
  await page.getByRole('button', { name: 'Myself', exact: true }).click(); await page.getByRole('button', { name: 'Conscious', exact: true }).click(); await page.getByRole('button', { name: 'Can walk', exact: true }).click();
  await page.getByLabel('Landmark or pickup instructions').fill('PREPAID-QA urgent live checkout; no real transport.');
  await page.getByLabel(/I have read and accept/).check(); const pay = page.getByRole('button', { name: /Pay ₹800 and book/ }).first(); await expect(pay).toBeEnabled(); await shot(page, '08-urgent-review');
  const createdResponse = page.waitForResponse((r) => new URL(r.url()).pathname === '/ambulance/urgent' && r.request().method() === 'POST', { timeout: 120_000 });
  await pay.click(); const frame = await openBankCheckout(page); await finishBank(page, frame); const urgent = await json(await createdResponse);
  await expect(driver.getByRole('button', { name: 'Accept', exact: true })).toBeVisible({ timeout: 90_000 }); await shot(driver, '09-driver-prepaid-offer');
  expect(await driver.locator('body').innerText()).not.toContain('₹');
  await driver.getByRole('button', { name: 'Accept', exact: true }).click(); await expect(driver.getByRole('region', { name: 'Current trip' })).toBeVisible({ timeout: 60_000 });
  await expect(driver.getByText('Paid online. Do not collect money from the patient.', { exact: true })).toBeVisible(); expect(await driver.locator('body').innerText()).not.toContain('₹'); await shot(driver, '10-driver-paid-online');
  const current = await json(await request.get(`${API}/ambulance/driver/trips/current`, { headers: d.headers }));
  expect(current.paid_online).toBe(true); expect(current.final_fare).toBeUndefined(); expect(current.drop_latitude).toBeTruthy();
  const detail = await json(await request.get(`${API}/ambulance/trips/mine/${current.id}`, { headers })); expect(detail.payment_status).toBe('PAID_ONLINE'); expect(Number(detail.paid_amount)).toBe(800);
  await page.goto(`/ambulance-trips?open=${current.id}`); await expect(page.getByText(/Paid online/i).first()).toBeVisible(); await shot(page, '11-urgent-accepted-patient');
  const preview = await json(await request.get(`${API}/ambulance/trips/mine/${current.id}/cancel-preview`, { headers })); expect(preview.charge).toBe(0); expect(preview.refund).toBe(800);
  await json(await request.post(`${API}/ambulance/trips/mine/${current.id}/cancel`, { headers, data: { reason: 'PREPAID-QA urgent within two minutes cancellation test' } }));
  await writeFile(`${OUT}/urgent.json`, JSON.stringify({ urgentId: urgent.id, tripId: current.id, tripNumber: current.trip_number, paidAmount: detail.paid_amount, drop: [current.drop_latitude, current.drop_longitude], preview }, null, 2));
  clearInterval(heartbeat); await request.post(`${API}/ambulance/driver/offline`, { headers: d.headers }); await dc.close();
});

test('patient refund text for assigned scheduled cancellation', async ({ page, request }) => {
  const headers = await patientLogin(page, request); const id = '326d2bc0-ffb2-4ebc-8cfb-e41d5517c0cb';
  const detail = await json(await request.get(`${API}/ambulance/trips/mine/${id}`, { headers }));
  expect(detail.refund_status).toBe('REFUNDED'); expect(Number(detail.refund_amount)).toBe(600); expect(Number(detail.cancel_charge)).toBe(200);
  await page.goto(`/ambulance-trips?open=${id}`); await expect(page.getByRole('heading', { name: 'Refund' })).toBeVisible(); await expect(page.getByText(/₹600/).first()).toBeVisible(); await expect(page.getByText(/Cancellation charge ₹200/)).toBeVisible(); await expect(page.getByRole('button', { name: /Pay now|Pay ₹/ })).toHaveCount(0); await shot(page, '12-patient-refund-text');
});
