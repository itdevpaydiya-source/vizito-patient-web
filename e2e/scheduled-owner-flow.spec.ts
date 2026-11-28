import { expect, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { loginAsTestPatient } from './helpers/testAccount';
import { good } from './ambulance-fixture';

const API = 'http://localhost:3000';
const OUT = 'artifacts/scheduled-owner-flow';

async function patientLogin(page: Page, request: APIRequestContext) {
  const auth = await good(await request.post(`${API}/patient/auth/login`, { data: { phone: '9876512345', password: 'PlaywrightTest123!' } }));
  const token = auth.access_token || auth.token;
  await loginAsTestPatient(page, { fullName: auth.full_name || 'Anil Patient', mobile: '9876512345', email: auth.email || '', password: '', patientId: auth.patient_id || '', token });
  return { Authorization: `Bearer ${token}` };
}

async function sriSaiFixture(request: APIRequestContext) {
  const first = await good(await request.post(`${API}/auth/login`, { data: { email: 'amb-demo-1793596718961@vizito.test', password: 'PlaywrightTest123!' } }));
  const account = first.accounts.find((item: any) => item.provider_type === 'ambulance');
  const ownerAuth = first.requires_account_selection
    ? await good(await request.post(`${API}/auth/select-account`, { data: { login_token: first.login_token, partner_id: account.partner_id } }))
    : first;
  const owner = { ...ownerAuth, Authorization: `Bearer ${ownerAuth.access_token}`, partnerId: ownerAuth.current_account.partner_id };
  const vehicles = await good(await request.get(`${API}/ambulance/fleet/vehicles`, { headers: { Authorization: owner.Authorization } }));
  const crew = await good(await request.get(`${API}/ambulance/fleet/crew`, { headers: { Authorization: owner.Authorization } }));
  const vehicle = vehicles.find((item: any) => item.registration_number === 'TS08UD3456') || vehicles.find((item: any) => item.vehicle_type === 'BLS' && item.bookable);
  const driver = crew.find((item: any) => item.full_name === 'Ravi Driver');
  const emt = crew.find((item: any) => item.role === 'EMT' && item.active && item.id !== driver?.id);
  const driverAuth = await good(await request.post(`${API}/auth/login`, { data: { email: 'driver.ravi@srisaiambulance.test', password: 'PlaywrightTest123!' } }));
  const driverHeaders = { Authorization: `Bearer ${driverAuth.access_token}` };
  const currentResponse = await request.get(`${API}/ambulance/driver/trips/current`, { headers: driverHeaders });
  const currentText = currentResponse.ok() ? await currentResponse.text() : '';
  let current = currentText ? JSON.parse(currentText) : null;
  if (current && String(current.pickup_address || '').startsWith('AMB-QA scheduled')) {
    for (let i = 0; i < 4 && current && current.status !== 'COMPLETED'; i += 1) {
      const action = current.allowed_actions?.includes('arrive') ? 'arrive'
        : current.allowed_actions?.includes('board') ? 'board'
          : current.allowed_actions?.includes('complete') ? 'complete' : null;
      if (!action) break;
      current = await good(await request.post(`${API}/ambulance/driver/trips/${current.id}/${action}`, {
        headers: driverHeaders,
        data: { assignment_token: current.assignment_token, ...(action === 'complete' ? { actual_km: 12, waiting_minutes: 0 } : {}) },
      }));
    }
  }
  await good(await request.post(`${API}/ambulance/driver/offline`, { headers: { Authorization: `Bearer ${driverAuth.access_token}` } }));
  expect(vehicle, 'Sri Sai needs a bookable BLS ambulance').toBeTruthy();
  expect(driver, 'Sri Sai needs Ravi Driver').toBeTruthy();
  expect(emt, 'Sri Sai needs an active EMT').toBeTruthy();
  return { owner, driverAuth, driverId: driver.id, vehicleId: vehicle.id, emtId: emt.id };
}

async function partnerLogin(page: Page, auth: any, kind: 'owner' | 'driver') {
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

async function confirmSlide(page: Page, label: string) {
  await page.getByRole('button', { name: `${label}. Opens a confirmation.`, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: `${label}?`, exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
}

async function setPickupAbout70MinutesAhead(page: Page) {
  const target = new Date(Date.now() + 4 * 60_000);
  const today = new Date();
  const sameDay = target.getFullYear() === today.getFullYear() && target.getMonth() === today.getMonth() && target.getDate() === today.getDate();
  await page.getByRole('radio', { name: sameDay ? 'Today' : 'Tomorrow' }).click();
  await page.getByLabel('Pickup time').fill(`${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`);
}

test('scheduled owner-managed ambulance: patient → owner → driver → patient', async ({ page, request, browser }) => {
  const fixtureData = await sriSaiFixture(request);
  expect(fixtureData.emtId, 'The scheduled flow needs one clinical crew member for acknowledgment').toBeTruthy();
  const patientHeaders = await patientLogin(page, request);

  // The owner-managed backend honors AMBULANCE_SCHEDULE_TEST_TIMINGS, but the shared
  // availability endpoint still advertises the production 60-minute minimum. Keep the
  // workaround in the browser test only so the real create/transition APIs remain intact.
  await page.route('**/ambulance/scheduled/available', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, min_lead_minutes: 2 } });
  });

  for (const trip of await good(await request.get(`${API}/ambulance/trips/mine`, { headers: patientHeaders }))) {
    const currentRedesignRun = trip.transfer_type === 'DISCHARGE'
      && trip.mobility === 'WHEELCHAIR'
      && String(trip.drop_address || '').startsWith('Apollo Hospitals');
    if ((String(trip.pickup_address || '').startsWith('AMB-QA scheduled') || currentRedesignRun) && trip.can_cancel) {
      await good(await request.post(`${API}/ambulance/trips/mine/${trip.id}/cancel`, { headers: patientHeaders, data: { reason: 'AMB-QA cleanup before the next scheduled browser validation.' } }));
    }
  }

  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: 17.4697, longitude: 78.3575, accuracy: 20 });
  await page.goto('/book-ambulance?transfer=DISCHARGE');
  await expect(page.getByRole('heading', { name: 'Book a scheduled ambulance' })).toBeVisible();

  await page.getByRole('button', { name: /^Pickup: not set/ }).click();
  const pickupDialog = page.getByRole('dialog', { name: 'Set the pickup point' });
  await pickupDialog.getByRole('button', { name: 'Use my current location' }).click();
  await expect(pickupDialog.getByText(/Kondapur|Current location|Pinned location/i).first()).toBeVisible({ timeout: 120_000 });
  await pickupDialog.getByRole('button', { name: 'Confirm pickup', exact: true }).click();

  await page.getByRole('button', { name: /^Destination: not set/ }).click();
  const destinationDialog = page.getByRole('dialog', { name: 'Set the destination' });
  await destinationDialog.getByLabel('Search a hospital, clinic or address').fill('Apollo Hospitals Jubilee Hills Hyderabad');
  await destinationDialog.getByRole('button', { name: 'Search', exact: true }).click();
  const destinations = destinationDialog.getByRole('list', { name: 'Search results' });
  await expect(destinations.getByRole('button').first()).toBeVisible();
  await destinations.getByRole('button').last().click();
  if (await destinationDialog.isVisible().catch(() => false)) {
    await destinationDialog.getByRole('button', { name: 'Confirm destination', exact: true }).click();
  }
  await setPickupAbout70MinutesAhead(page);
  await page.getByRole('button', { name: /Basic life support/i }).click();
  await shot(page, '01-patient-pin-and-time');

  await page.getByRole('button', { name: 'Continue', exact: true }).first().click();
  await page.getByRole('button', { name: 'Myself', exact: true }).click();
  await page.getByRole('button', { name: 'Needs a wheelchair', exact: true }).click();
  await page.getByRole('textbox', { name: 'Note for the crew', exact: true }).fill('AMB-QA scheduled browser validation only; no real transport. Please use the test crew.');
  await shot(page, '02-patient-review');

  const created = page.waitForResponse((response) => response.url().endsWith('/ambulance/trips') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Confirm booking', exact: true }).first().click();
  const trip = await good(await created);
  const tripId = trip.id as string;
  await expect(page.getByRole('heading', { name: 'Awaiting your ambulance', exact: true })).toBeVisible();
  await expect(page.getByText('Live tracking starts when the driver sets off', { exact: true })).toBeVisible();
  await shot(page, '03-patient-awaiting-confirmation');

  const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const owner = await ownerContext.newPage();
  const driverContext = await browser.newContext({ permissions: ['geolocation'], geolocation: { latitude: 17.4675, longitude: 78.3610, accuracy: 15 }, viewport: { width: 430, height: 920 } });
  const driver = await driverContext.newPage();
  try {
    await partnerLogin(owner, fixtureData.owner, 'owner');
    await owner.goto('http://localhost:5173/ambulance-trips');
    await owner.getByRole('link', { name: `Accept and assign ${trip.trip_number}`, exact: true }).click();
    const requestDialog = owner.getByRole('dialog', { name: 'New request nearby' });
    const assign = requestDialog.getByRole('region', { name: 'Assign vehicle and crew' });
    await expect(assign).toBeVisible();
    await assign.getByRole('combobox', { name: /^Vehicle/ }).selectOption(fixtureData.vehicleId);
    await assign.getByRole('combobox', { name: /^Driver/ }).selectOption(fixtureData.driverId);
    await assign.locator('input[type="checkbox"]').first().check();
    await requestDialog.getByRole('button', { name: 'Accept & assign', exact: true }).click();
    const openTrip = owner.getByRole('button', { name: 'Open trip', exact: true });
    if (await openTrip.isVisible({ timeout: 10_000 }).catch(() => false)) await openTrip.click();
    await expect(owner.getByText('Waiting for the driver to acknowledge', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your ambulance is assigned', exact: true })).toBeVisible();
    await expect(page.getByText('Awaiting confirmation', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('An ambulance is assigned. The driver is confirming.', { exact: true })).toBeVisible();
    await shot(owner, '04-owner-assigned-waiting');

    for (const pattern of ['**/ambulance/driver/me', '**/ambulance/driver/trips/current', '**/ambulance/me/assignments']) {
      await driver.route(pattern, async (route) => {
        if (route.request().method() !== 'GET') return route.continue();
        const response = await request.get(route.request().url(), { headers: { Authorization: `Bearer ${fixtureData.driverAuth.access_token}` } });
        await route.fulfill({ status: response.status(), headers: response.headers(), body: await response.body() });
      });
    }
    await partnerLogin(driver, fixtureData.driverAuth, 'driver');
    await driver.goto('http://localhost:5173/ambulance-driver?tab=history');
    const driverRetry = driver.getByRole('button', { name: 'Retry', exact: true });
    if (await driverRetry.isVisible({ timeout: 10_000 }).catch(() => false)) await driverRetry.click();
    await expect(driver.getByRole('heading', { name: 'Scheduled trips' })).toBeVisible();
    const useThisPhone = driver.getByRole('button', { name: 'Use this phone', exact: true });
    if (await useThisPhone.isVisible().catch(() => false)) await useThisPhone.click();
    const scheduled = driver.getByText(trip.trip_number, { exact: true }).locator('xpath=ancestor::section[1]');
    await expect(scheduled).toBeVisible();
    await scheduled.getByRole('button', { name: 'Acknowledge', exact: true }).click();
    await expect(scheduled.getByRole('button', { name: "I'm ready", exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Your ambulance is assigned', exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Confirmed', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
    await shot(page, '06-patient-confirmed');
    await shot(driver, '07-driver-acknowledged');

    await scheduled.getByRole('button', { name: "I'm ready", exact: true }).click();
    await expect(scheduled.getByRole('button', { name: 'Start trip', exact: true })).toBeVisible();
    await shot(driver, '08-driver-ready');
    await driverContext.setGeolocation({ latitude: 17.4675, longitude: 78.3610, accuracy: 15 });
    await driver.evaluate(() => new Promise<void>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(() => resolve(), reject, { enableHighAccuracy: true, timeout: 30_000 });
    }));
    await scheduled.getByRole('button', { name: 'Start trip', exact: true }).click();
    await expect(driver.getByRole('button', { name: 'Slide to mark arrived. Opens a confirmation.', exact: true })).toBeVisible({ timeout: 120_000 });
    await expect(page.getByRole('heading', { name: 'Ambulance on the way', exact: true })).toBeVisible({ timeout: 30_000 });
    await shot(driver, '09-driver-started');
    await shot(page, '10-patient-live-tracking');

    await confirmSlide(driver, 'Slide to mark arrived');
    await expect(page.getByRole('heading', { name: 'Ambulance at pickup', exact: true })).toBeVisible({ timeout: 30_000 });
    await confirmSlide(driver, 'Slide: patient on board');
    await expect(page.getByRole('heading', { name: 'Patient onboard', exact: true })).toBeVisible({ timeout: 30_000 });
    await driver.getByLabel('Distance (km, odometer)').fill('12');
    await confirmSlide(driver, 'Slide to complete');
    await expect(page.getByRole('heading', { name: 'Trip completed', exact: true })).toBeVisible({ timeout: 30_000 });
    await shot(page, '11-patient-completed');

    const detail = await good(await request.get(`${API}/ambulance/trips/mine/${tripId}`, { headers: patientHeaders }));
    expect(detail.status).toBe('COMPLETED');
    expect(detail.confirmation).toBeNull();
    await writeFile(`${OUT}/evidence.json`, JSON.stringify({
      tripId,
      tripNumber: detail.trip_number,
      status: detail.status,
      transferType: detail.transfer_type,
      mobility: detail.mobility,
      patient: detail.patient_name,
      operator: detail.operator?.name,
      vehicle: detail.vehicle_registration,
      driver: detail.driver_name,
      timeline: detail.timeline,
      paymentStatus: detail.payment_status,
      scheduledLeadMinutes: 4,
      testedWithSlowMoMs: 0,
    }, null, 2));
  } finally {
    await ownerContext.close();
    await driverContext.close();
  }
});
