import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { readFileSync as readSync } from 'node:fs';
import { loginAsTestPatient } from './helpers/testAccount';

const API = 'http://localhost:3000';
const OUT = 'artifacts/driver-only-ack';
const PARTNER = 'abc5813b-ec6e-4bff-b230-db0a7cc9da5e';
const DRIVER = '059f5cdd-a683-420a-a97a-2f67f9e68e54';
const VIKRAM = '53127b96-7bff-401d-a8b4-ccce6a4ec534';
const ANITHA = 'c4a84d77-1335-4999-9720-e336acec1157';
const VEHICLE = 'b25dad97-af80-45f4-9e6e-d8c8832b9c3d';
const OTHER_VEHICLE = '65837a35-87cf-4989-8deb-9941437f0850';

async function good(r: any) {
  expect(r.ok(), await r.text()).toBeTruthy();
  return r.json();
}

async function patientLogin(page: Page, request: APIRequestContext) {
  const auth = await good(await request.post(`${API}/patient/auth/login`, { data: { phone: '9876512345', password: 'PlaywrightTest123!' } }));
  const token = auth.access_token || auth.token;
  await loginAsTestPatient(page, { fullName: auth.full_name || 'Anil Patient', mobile: '9876512345', email: auth.email || '', password: '', patientId: auth.patient_id || '', token });
  return { Authorization: `Bearer ${token}` };
}

async function ownerLogin(request: APIRequestContext) {
  const first = await good(await request.post(`${API}/auth/login`, { data: { email: 'amb-demo-1793596718961@vizito.test', password: 'PlaywrightTest123!' } }));
  const account = first.accounts.find((a: any) => a.partner_id === PARTNER);
  const auth = first.requires_account_selection
    ? await good(await request.post(`${API}/auth/select-account`, { data: { login_token: first.login_token, partner_id: account.partner_id } }))
    : first;
  return { ...auth, Authorization: `Bearer ${auth.access_token}`, partnerId: auth.current_account.partner_id };
}

async function driverLogin(request: APIRequestContext) {
  return good(await request.post(`${API}/auth/login`, { data: { email: 'driver.ravi@srisaiambulance.test', password: 'PlaywrightTest123!' } }));
}

async function partnerSession(page: Page, auth: any, kind: 'owner' | 'driver') {
  await page.goto('http://localhost:5173/');
  await page.evaluate(({ a, actor }) => {
    const token = actor === 'owner' ? a.Authorization.slice(7) : a.access_token;
    const user = actor === 'owner'
      ? { id: a.user.id, user_id: a.user.id, partner_id: a.partnerId, email: a.user.email, role: 'ambulance', partner_type: 'ambulance', fullName: a.user.full_name, workspace_name: a.current_account.business_name, current_account: a.current_account, token }
      : { id: a.user.id, user_id: a.user.id, partner_id: a.current_account.partner_id, email: a.user.email, role: a.current_account.provider_type, partner_type: a.current_account.provider_type, fullName: a.user.full_name, current_account: a.current_account, is_staff: true, staff_role: a.user.role, staff_permissions: a.user.permissions, token };
    localStorage.setItem('vizito_user', JSON.stringify(user));
    localStorage.setItem('vizito_token', token);
  }, { a: auth, actor: kind });
}

async function shot(page: Page, name: string) {
  await mkdir(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
}

function dbConfig() {
  const raw = readSync('D:/Vizito-dev/vizito-booking/.env', 'utf8');
  const cfg: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (m) cfg[m[1]] = m[2].replace(/^"|"$/g, '');
  }
  return cfg;
}

function sql(query: string) {
  const cfg = dbConfig();
  return execFileSync('docker', ['exec', 'bb-manual-test', 'mysql', '-N', '-B', '-u', cfg.DATABASE_USER, `-p${cfg.DATABASE_PASSWORD}`, '-D', cfg.DATABASE_NAME, '-e', query], { encoding: 'utf8' }).trim();
}

async function waitSql(query: string, expected: (value: string) => boolean, timeout = 90_000) {
  const end = Date.now() + timeout;
  let value = '';
  while (Date.now() < end) {
    value = sql(query);
    if (expected(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }
  throw new Error(`Database condition not reached. Last value: ${value}`);
}

async function chooseScheduledTrip(page: Page) {
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: 17.4697, longitude: 78.3575, accuracy: 20 });
  await page.goto('/book-ambulance?transfer=DISCHARGE');
  await page.getByRole('button', { name: /^Pickup: not set/ }).click();
  const pickup = page.getByRole('dialog', { name: 'Set the pickup point' });
  await pickup.getByRole('button', { name: 'Use my current location' }).click();
  await expect(pickup.getByText(/Kondapur|Current location|Pinned location|Seshadri/i).first()).toBeVisible({ timeout: 120_000 });
  await pickup.getByRole('button', { name: 'Confirm pickup', exact: true }).click();
  await page.getByRole('button', { name: /^Destination: not set/ }).click();
  const destination = page.getByRole('dialog', { name: 'Set the destination' });
  await destination.getByLabel('Search a hospital, clinic or address').fill('Apollo Hospitals Jubilee Hills Hyderabad');
  await destination.getByRole('button', { name: 'Search', exact: true }).click();
  const results = destination.getByRole('list', { name: 'Search results' });
  await expect(results.getByRole('button').first()).toBeVisible();
  await results.getByRole('button').last().click();
  if (await destination.isVisible().catch(() => false)) await destination.getByRole('button', { name: 'Confirm destination', exact: true }).click();
  const target = new Date(Date.now() + 3 * 60 * 60_000);
  const today = new Date();
  const sameDay = target.toDateString() === today.toDateString();
  await page.getByRole('radio', { name: sameDay ? 'Today' : 'Tomorrow' }).click();
  await page.getByLabel('Pickup time').fill(`${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`);
  await page.getByRole('button', { name: /Basic life support/i }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).first().click();
  await page.getByRole('button', { name: 'Myself', exact: true }).click();
  await page.getByRole('button', { name: 'Needs a wheelchair', exact: true }).click();
  await page.getByRole('textbox', { name: 'Note for the crew', exact: true }).fill('ACK-QA driver-only acknowledgment verification; no real transport.');
}

test('scheduled trip confirms on driver acknowledgment only', async ({ page, request, browser }) => {
  const evidence: any = { checks: {}, notes: [] };
  const patientHeaders = await patientLogin(page, request);
  const ownerAuth = await ownerLogin(request);
  const driverAuth = await driverLogin(request);
  const ownerHeaders = { Authorization: ownerAuth.Authorization };
  const driverHeaders = { Authorization: `Bearer ${driverAuth.access_token}` };
  let tripId = '';
  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const owner = await ownerContext.newPage();
  const driverContext = await browser.newContext({ permissions: ['geolocation'], geolocation: { latitude: 17.4675, longitude: 78.361, accuracy: 15 }, viewport: { width: 390, height: 900 } });
  const driver = await driverContext.newPage();
  try {
    for (const t of await good(await request.get(`${API}/ambulance/trips/mine`, { headers: patientHeaders }))) {
      if (t.can_cancel && t.transfer_type === 'DISCHARGE' && String(t.drop_address || '').startsWith('Apollo Hospitals')) {
        await good(await request.post(`${API}/ambulance/trips/mine/${t.id}/cancel`, { headers: patientHeaders, data: { reason: 'ACK-QA cleanup before verification.' } }));
      }
    }
    await chooseScheduledTrip(page);
    await shot(page, '01-patient-review');
    const created = page.waitForResponse((r) => r.url().endsWith('/ambulance/trips') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Confirm booking', exact: true }).first().click();
    const trip = await good(await created);
    tripId = trip.id;
    evidence.trip = { id: trip.id, number: trip.trip_number };

    await partnerSession(owner, ownerAuth, 'owner');
    await owner.goto('http://localhost:5173/ambulance-trips');
    await owner.getByRole('link', { name: `Accept and assign ${trip.trip_number}`, exact: true }).click();
    const requestDialog = owner.getByRole('dialog', { name: 'New request nearby' });
    const assign = requestDialog.getByRole('region', { name: 'Assign vehicle and crew' });
    await assign.getByRole('combobox', { name: /^Vehicle/ }).selectOption(VEHICLE);
    await assign.getByRole('combobox', { name: /^Driver/ }).selectOption(DRIVER);
    await assign.getByText('Vikram Singh', { exact: false }).locator('..').locator('input[type="checkbox"]').check();
    await requestDialog.getByRole('button', { name: 'Accept & assign', exact: true }).click();
    evidence.checks.A = 'PASS';

    const modal = owner.getByRole('dialog');
    await expect(modal.getByText('Waiting for the driver to acknowledge', { exact: true }).first()).toBeVisible();
    const team = modal.getByRole('region', { name: 'Team' });
    const vikram = team.getByText('Vikram Singh', { exact: true }).locator('xpath=ancestor::li[1]');
    await expect(vikram.getByText('Informed', { exact: true })).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Record acknowledgment', exact: true })).toHaveCount(0);
    await shot(owner, '02-owner-waiting-driver-vikram-informed');
    const dashboard = await ownerContext.newPage();
    await dashboard.goto('http://localhost:5173/dashboard');
    await expect(dashboard.getByText('Waiting for the driver to acknowledge', { exact: false }).first()).toBeVisible();
    await shot(dashboard, '03-owner-dashboard-waiting-driver');
    await expect(page.getByText('Awaiting confirmation', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('An ambulance is assigned. The driver is confirming.', { exact: true })).toBeVisible();
    await shot(page, '04-patient-driver-confirming');
    evidence.checks.B = 'PASS';

    const notices = sql(`SELECT COALESCE(c.full_name, o.recipient_id), o.message FROM notification_outbox o LEFT JOIN ambulance_crew c ON c.staff_id = o.recipient_id WHERE o.target_id = '${tripId}' AND o.dedupe_key LIKE 'sched-assign:%' ORDER BY o.created_at`);
    evidence.notifications = notices.split(/\r?\n/).filter(Boolean);
    evidence.checks.C = notices.includes('Ravi Driver') && notices.includes('acknowledge it.') && notices.includes('Vikram Singh') && notices.includes('Open Vizito to see the details.') ? 'PASS' : 'FAIL';

    await partnerSession(driver, driverAuth, 'driver');
    await driver.goto('http://localhost:5173/ambulance-driver?tab=history');
    const card = driver.getByText(trip.trip_number, { exact: true }).locator('xpath=ancestor::section[1]');
    await expect(card.getByRole('button', { name: 'Acknowledge', exact: true })).toBeVisible();
    const ackResponse = driver.waitForResponse((r) => r.url().includes(`/ambulance/driver/scheduled/${tripId}/acknowledge`) && r.request().method() === 'POST');
    await card.getByRole('button', { name: 'Acknowledge', exact: true }).click();
    const ackHttp = await ackResponse;
    expect(ackHttp.ok(), await ackHttp.text()).toBeTruthy();
    await shot(driver, '05-driver-acknowledged');
    await expect(driver.getByText('Driver acknowledged', { exact: true }).first()).toBeVisible();
    const afterAck = await good(await request.get(`${API}/ambulance/operator/trips/${tripId}`, { headers: ownerHeaders }));
    expect(afterAck.schedule.crew_confirmed_at).toBeTruthy();
    expect(afterAck.schedule.team.find((m: any) => m.name === 'Vikram Singh').ack).toBeNull();
    await page.reload();
    await expect(page.getByText('Confirmed', { exact: true }).first()).toBeVisible();
    await shot(page, '06-patient-confirmed-by-driver');
    await owner.reload();
    const confirmedModal = owner.getByRole('dialog');
    await expect(confirmedModal.getByText('Driver acknowledged, done', { exact: true })).toBeVisible();
    await shot(owner, '07-owner-driver-acknowledged');
    evidence.checks.D = 'PASS';

    const vikramLink = sql(`SELECT COALESCE(staff_id, '') FROM ambulance_crew WHERE id='${VIKRAM}'`);
    evidence.vikram = { loginLinked: !!vikramLink, codePath: 'ambulance-schedule.service.ts:225' };
    evidence.checks.E = vikramLink ? 'NOT_RUN_LOGIN_AVAILABLE' : 'PASS_CODE_PATH';

    const crewSwap = await good(await request.post(`${API}/ambulance/operator/trips/${tripId}/assign`, { headers: ownerHeaders, data: { vehicle_id: VEHICLE, driver_id: DRIVER, crew_ids: [ANITHA] } }));
    expect(crewSwap.schedule.crew_confirmed_at).toBeTruthy();
    const vehicleSwap = await good(await request.post(`${API}/ambulance/operator/trips/${tripId}/assign`, { headers: ownerHeaders, data: { vehicle_id: OTHER_VEHICLE, driver_id: DRIVER, crew_ids: [ANITHA] } }));
    expect(vehicleSwap.schedule.crew_confirmed_at).toBeNull();
    evidence.reassignment = { crewOnlyConfirmedAt: crewSwap.schedule.crew_confirmed_at, vehicleChangeConfirmedAt: vehicleSwap.schedule.crew_confirmed_at, version: vehicleSwap.schedule.assignment_version };
    evidence.checks.F = 'PASS';

    sql(`UPDATE ambulance_trips SET ack_by=DATE_SUB(NOW(), INTERVAL 2 MINUTE), risk_code=NULL, risk_reason=NULL, risk_since=NULL, risk_patient_notified_at=NULL WHERE id='${tripId}'`);
    const risk = await waitSql(`SELECT CONCAT(COALESCE(risk_code,''), '|', COALESCE(risk_reason,'')) FROM ambulance_trips WHERE id='${tripId}'`, (v) => v.startsWith('ACK_MISSING|'));
    expect(risk).toContain('Ravi Driver');
    expect(risk).not.toContain('Anitha Reddy');
    await driver.reload();
    const reassignedCard = driver.getByText(trip.trip_number, { exact: true }).locator('xpath=ancestor::section[1]');
    const reAckResponse = driver.waitForResponse((r) => r.url().includes(`/ambulance/driver/scheduled/${tripId}/acknowledge`) && r.request().method() === 'POST');
    await reassignedCard.getByRole('button', { name: 'Acknowledge', exact: true }).click();
    expect((await reAckResponse).ok()).toBeTruthy();
    const cleared = await waitSql(`SELECT CONCAT(COALESCE(risk_code,''), '|', COALESCE(crew_confirmed_at,''), '|', (SELECT COUNT(*) FROM ambulance_trip_acks a WHERE a.trip_id='${tripId}' AND a.crew_id='${ANITHA}')) FROM ambulance_trips WHERE id='${tripId}'`, (v) => !v.startsWith('ACK_MISSING') && /\|[^|]+\|0$/.test(v));
    evidence.monitor = { raised: risk, clearedWithDriverAckAndCrewUnacked: cleared };
    evidence.checks.G = 'PASS';

    await writeFile(`${OUT}/scheduled-evidence.json`, JSON.stringify(evidence, null, 2));
  } finally {
    if (tripId) {
      const detailResponse = await request.get(`${API}/ambulance/trips/mine/${tripId}`, { headers: patientHeaders });
      if (detailResponse.ok() && (await detailResponse.json()).can_cancel) {
        await request.post(`${API}/ambulance/trips/mine/${tripId}/cancel`, { headers: patientHeaders, data: { reason: 'ACK-QA verification complete.' } });
      }
    }
    await ownerContext.close();
    await driverContext.close();
  }
});

async function responsiveShot(page: Page, name: string) {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} overflow at ${width}px`).toBeTruthy();
    await page.screenshot({ path: `${OUT}/${name}-${width}.png`, fullPage: true });
  }
}

test('urgent dispatch completes and pays online at mobile and desktop widths', async ({ page, request, browser }) => {
  test.setTimeout(12 * 60 * 1000);
  const patientHeaders = await patientLogin(page, request);
  const auth = await driverLogin(request);
  const driverHeaders = { Authorization: `Bearer ${auth.access_token}` };
  await good(await request.post(`${API}/ambulance/driver/offline`, { headers: driverHeaders }));
  const dc = await browser.newContext({ permissions: ['geolocation'], geolocation: { latitude: 17.4675, longitude: 78.361, accuracy: 15 }, viewport: { width: 390, height: 900 } });
  const driver = await dc.newPage();
  let tripId = '';
  const gps = setInterval(() => void dc.setGeolocation({ latitude: 17.4675, longitude: 78.361, accuracy: 15 }).catch(() => undefined), 2_500);
  try {
    await partnerSession(driver, auth, 'driver');
    await driver.goto('http://localhost:5173/ambulance-driver');
    const useThisPhone = driver.getByRole('button', { name: 'Use this phone', exact: true });
    if (await useThisPhone.isVisible().catch(() => false)) await useThisPhone.click();
    const goOnline = driver.getByRole('button', { name: 'Go online', exact: true });
    if (await goOnline.isVisible().catch(() => false)) {
      await dc.setGeolocation({ latitude: 17.4675, longitude: 78.361, accuracy: 15 });
      await driver.evaluate(() => new Promise<void>((resolve, reject) => navigator.geolocation.getCurrentPosition(() => resolve(), reject, { timeout: 30_000 })));
      await goOnline.click();
    }
    let me = await good(await request.get(`${API}/ambulance/driver/me`, { headers: driverHeaders }));
    if (!me.available_for_new_trips) {
      const sessionId = await driver.evaluate(() => localStorage.getItem('vizito_driver_session'));
      expect(sessionId).toBeTruthy();
      await good(await request.post(`${API}/ambulance/driver/online`, { headers: driverHeaders, data: { session_id: sessionId, latitude: 17.4675, longitude: 78.361, accuracy_m: 15, located_at: new Date().toISOString(), takeover: true } }));
      await driver.reload();
      me = await good(await request.get(`${API}/ambulance/driver/me`, { headers: driverHeaders }));
    }
    expect(me.available_for_new_trips).toBeTruthy();

    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: 17.4697, longitude: 78.3575, accuracy: 20 });
    await page.goto('/urgent-ambulance');
    const allowLocation = page.getByRole('button', { name: 'Allow location access', exact: true });
    await allowLocation.waitFor({ state: 'visible', timeout: 3_000 }).catch(() => undefined);
    if (!(await allowLocation.isVisible().catch(() => false))) await page.getByRole('button', { name: 'Use current location / choose pickup' }).click();
    await allowLocation.click();
    await expect(page.getByRole('button', { name: 'Apply location', exact: true })).toBeEnabled({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Apply location', exact: true }).click();
    await page.getByLabel('Confirm pickup location').check();
    await page.getByLabel('Pickup address', { exact: true }).fill('ACK-QA urgent Kondapur, Hyderabad 500084');
    await page.getByRole('button', { name: 'Conscious', exact: true }).click();
    await page.getByLabel('Landmark / pickup instructions', { exact: true }).fill('ACK-QA urgent Razorpay regression; no real transport.');
    await page.getByRole('button', { name: /Basic life support/ }).click();
    const created = page.waitForResponse((r) => r.url().endsWith('/ambulance/urgent') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Request ambulance now', exact: true }).click();
    await good(await created);
    await expect(driver.getByRole('button', { name: 'Accept', exact: true })).toBeVisible({ timeout: 60_000 });
    await dc.setGeolocation({ latitude: 17.4675, longitude: 78.361, accuracy: 15 });
    await driver.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(driver.getByRole('region', { name: 'Current trip' })).toBeVisible({ timeout: 30_000 });
    const current = await good(await request.get(`${API}/ambulance/driver/trips/current`, { headers: driverHeaders }));
    tripId = current.id;
    await page.goto(`/ambulance-trips?open=${tripId}`);
    await expect(page.getByRole('heading', { name: 'Your ambulance is assigned', exact: true })).toBeVisible();
    await driver.getByRole('button', { name: 'Start — going to pickup', exact: true }).click();
    await driver.getByRole('button', { name: 'Arrived at pickup', exact: true }).click();
    await driver.getByRole('button', { name: 'Patient on board — start trip', exact: true }).click();
    await driver.getByLabel('Distance (km, odometer)').fill('12');
    await driver.getByRole('button', { name: 'Complete trip', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Trip completed', exact: true })).toBeVisible({ timeout: 30_000 });
    await responsiveShot(page, '08-urgent-completed-payment-due');

    const pay = page.getByRole('button', { name: /^Pay ₹/ }).first();
    await expect(pay).toBeVisible();
    await pay.click();
    const checkout = page.frameLocator('iframe').last();
    await expect(checkout.getByText(/UPI|Pay with UPI/i).first()).toBeVisible({ timeout: 60_000 });
    await checkout.getByText(/UPI|Pay with UPI/i).first().click();
    const upi = checkout.locator('input').filter({ has: undefined }).first();
    await upi.fill('success@razorpay');
    await checkout.getByRole('button', { name: /Pay|Continue|Verify/i }).last().click();
    await expect(page.getByText('Paid online', { exact: true }).first()).toBeVisible({ timeout: 120_000 });
    await responsiveShot(page, '09-urgent-paid-online');
    const detail = await good(await request.get(`${API}/ambulance/trips/mine/${tripId}`, { headers: patientHeaders }));
    expect(detail.status).toBe('COMPLETED');
    expect(detail.payment_status).toBe('PAID_ONLINE');
    await writeFile(`${OUT}/urgent-evidence.json`, JSON.stringify({ tripId, tripNumber: detail.trip_number, status: detail.status, paymentStatus: detail.payment_status, widths: [390, 1280] }, null, 2));
  } finally {
    clearInterval(gps);
    await request.post(`${API}/ambulance/driver/offline`, { headers: driverHeaders });
    await dc.close();
  }
});
