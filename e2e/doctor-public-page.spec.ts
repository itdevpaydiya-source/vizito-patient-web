import { expect, test, type Page } from '@playwright/test';
async function loginWithOtp(page: Page, identifier: string) {
  await page.goto('/auth/login');
  await page.getByRole('group', { name: 'Sign-in method' }).getByText('Mobile OTP').click();
  await page.getByPlaceholder('Enter mobile number or email').fill(identifier);
  const response = page.waitForResponse(r => r.url().includes('/auth/send-otp') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Send OTP' }).click();
  const { dev_otp, otp } = await (await response).json();
  await page.getByPlaceholder('Enter code').fill(dev_otp ?? otp);
  await page.getByRole('button', { name: 'Verify & Enter Dashboard' }).click();
  const workspace = page.getByRole('button', { name: 'Continue to Dashboard' });
  await Promise.race([workspace.waitFor(), page.waitForURL(/\/dashboard/)]);
  if (await workspace.isVisible()) await workspace.click();
  await expect(page).toHaveURL(/\/dashboard/);
}

const slug = process.env.VIZITO_PUBLIC_DOCTOR_SLUG;
const emptySlug = process.env.VIZITO_PUBLIC_DOCTOR_WITHOUT_REVIEWS;
const patientOrigin = process.env.VIZITO_PATIENT_TEST_URL || 'http://localhost:5174';
const partnerOrigin = process.env.VIZITO_PARTNER_TEST_URL || 'http://localhost:5173';
const doctorPage = () => new URL('/doctor/' + encodeURIComponent(slug!), patientOrigin).href;

test('unknown doctor slug shows the public unavailable page', async ({ page }) => {
  await page.goto(new URL('/doctor/unknown-doctor-public-page-qa-95f759', patientOrigin).href);
  await expect(page.getByRole('heading', { name: 'This doctor page is not available' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Search doctors' })).toHaveAttribute('href', '/find-doctors');
});

test('approved doctor page renders and shares real profile data at supported widths', async ({ page, context }, info) => {
  test.skip(!slug, 'Set VIZITO_PUBLIC_DOCTOR_SLUG to an approved real test profile');
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(patientOrigin).origin });
  await page.addInitScript(() => Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }));
  await page.goto(doctorPage());
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Dr\./, { timeout: 30000 });
  for (const width of [390, 768, 1366, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width === 390 || width === 1440) await page.screenshot({ path: info.outputPath(`doctor-public-${width}.png`), fullPage: width === 1440 });
  }
  const tabs = page.getByRole('navigation', { name: 'Doctor profile sections' }).getByRole('link');
  for (const tab of await tabs.all()) {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-current', 'location');
  }
  const readMore = page.getByRole('button', { name: 'Read more' });
  if (await readMore.isVisible()) {
    await readMore.click();
    await expect(page.getByRole('button', { name: 'Read less' })).toHaveAttribute('aria-expanded', 'true');
  }
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.getByText('Link copied', { exact: true })).toBeVisible();
  await page.evaluate(() => Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: async ({ url }: ShareData) => { document.body.dataset.sharedUrl = url; },
  }));
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-shared-url', doctorPage());
  await page.getByRole('button', { name: 'Copy link' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(doctorPage());
  await expect(page.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/?text=' + encodeURIComponent(doctorPage()));
  await expect(page.getByRole('link', { name: 'Get directions' }).first()).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/dir\//);
  const clinicPhone = page.getByRole('link', { name: 'Call clinic' }).first();
  if (await clinicPhone.isVisible()) await expect(clinicPhone).toHaveAttribute('href', /^tel:\+?\d+/);
  await expect(page.locator('iframe')).toHaveCount(0);
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download QR' }).click();
  expect((await downloading).suggestedFilename()).toMatch(/\.png$/);
  const seeAll = page.getByRole('button', { name: 'See all reviews' });
  if (await seeAll.isVisible()) {
    const response = page.waitForResponse(r => r.url().includes('/reviews?offset='));
    await seeAll.click();
    expect((await response).ok()).toBe(true);
  }
});

test('logged-out booking keeps the selected slot in the sign-in destination', async ({ page }) => {
  test.skip(!slug, 'Set VIZITO_PUBLIC_DOCTOR_SLUG to an approved profile with an available slot');
  await page.goto(doctorPage());
  await page.getByRole('button', { name: /^Next available/ }).click();
  const book = page.getByRole('link', { name: 'Book appointment' });
  const destination = await book.getAttribute('href');
  expect(destination).toMatch(/date=\d{4}-\d{2}-\d{2}/);
  expect(destination).toMatch(/(?:slot=\d+|hv_time=)/);
  await book.click();
  await expect(page).toHaveURL(/\/auth\/login\?next=/);
  expect(new URL(page.url()).searchParams.get('next')).toBe(destination);
});

test('doctor with no reviews or experience omits zero values', async ({ page }) => {
  test.skip(!emptySlug, 'Set VIZITO_PUBLIC_DOCTOR_WITHOUT_REVIEWS to an approved profile with no reviews or experience');
  await page.goto(new URL('/doctor/' + encodeURIComponent(emptySlug!), patientOrigin).href);
  await expect(page.getByText('New on Vizito')).toBeVisible();
  await expect(page.getByText(/0 years experience|0\.0/)).toHaveCount(0);
});

test('doctor updates public history and patient books a preselected slot', async ({ page, browser }) => {
  const bio = process.env.VIZITO_PUBLIC_DOCTOR_HISTORY_JSON;
  const patientPassword = process.env.VIZITO_TEST_PATIENT_PASSWORD;
  test.skip(!slug || !bio || !patientPassword || process.env.VIZITO_TEST_PAY !== '1',
    'Requires authorized test profile history, patient credentials and VIZITO_TEST_PAY=1 with funded test wallet');
  const history = JSON.parse(bio!) as {
    education: { degree: string; college: string; year: number };
    experience: { role: string; hospital: string; from: number; to?: number };
  };

  const partner = await browser.newPage({ baseURL: partnerOrigin });
  await loginWithOtp(partner, '9390603646');
  await partner.goto('/profile?open=website');
  const site = partner.getByRole('dialog');
  const editRequest = site.getByRole('button', { name: 'Edit Request' });
  if (await editRequest.isVisible()) await editRequest.click();
  await site.getByPlaceholder('Your preferred page name').fill(slug!);
  await site.getByRole('button', { name: 'Submit Request' }).click();
  await expect(site.getByText('Request saved')).toBeVisible();
  await partner.goto('/profile?open=bio');
  const editor = partner.getByRole('dialog');
  await editor.getByRole('button', { name: 'Add education' }).click();
  await editor.getByLabel('Degree', { exact: true }).last().fill(history.education.degree);
  await editor.getByLabel('College', { exact: true }).last().fill(history.education.college);
  await editor.getByLabel('Graduation year').last().fill(String(history.education.year));
  await editor.getByRole('button', { name: 'Add position' }).click();
  await editor.getByLabel('Role', { exact: true }).last().fill(history.experience.role);
  await editor.getByLabel('Hospital', { exact: true }).last().fill(history.experience.hospital);
  await editor.getByLabel('Start year').last().fill(String(history.experience.from));
  if (history.experience.to) await editor.getByLabel('End year (optional)').last().fill(String(history.experience.to));
  await editor.getByRole('button', { name: /^save/i }).click();
  await expect(editor).toBeHidden();
  await partner.close();

  await page.goto(doctorPage());
  await expect(page.getByText(history.education.degree, { exact: true }).first()).toBeVisible();
  await expect(page.getByText(history.experience.role, { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Next available', exact: false }).click();
  const book = page.getByRole('link', { name: 'Book appointment' });
  const bookingHref = await book.getAttribute('href');
  expect(bookingHref).toMatch(/slot=\d+/);
  await book.click();
  await expect(page).toHaveURL(/\/auth\/login\?next=/);
  expect(new URL(page.url()).searchParams.get('next')).toBe(bookingHref);
  await page.getByPlaceholder('Enter 10-digit mobile or email').fill('9391475907');
  await page.getByPlaceholder('Enter your password').fill(patientPassword!);
  await page.getByRole('button', { name: /sign in|log in/i }).last().click();
  await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(bookingHref);
  await expect(page.getByRole('heading', { name: 'Appointment summary' })).toBeVisible();
  await expect(page.getByText('Time', { exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Reason for consultation' }).fill('Authorized appointment booking verification');
  await page.getByRole('button', { name: /continue/i }).click();
  const confirm = page.getByRole('button', { name: 'Confirm and Book Appointment' });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.getByRole('heading', { name: /appointment confirmed|booking confirmed/i })).toBeVisible();
});
