import { test, expect } from '@playwright/test';
import { createTestPatient, loginAsTestPatient } from '../helpers/testAccount';
test.describe.configure({ timeout: 240000 });
// Run only with AMBULANCE_ONLINE_PAYMENTS_ENABLED off on booking: the form must stop before Razorpay.
test('online payment off: no Razorpay window, clear message', async ({ page, request }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const patient = await createTestPatient(request);
  await loginAsTestPatient(page, patient);
  await page.goto('/book-ambulance?transfer=DISCHARGE');
  for (const [kind, q] of [['Pickup', 'Kondapur Hyderabad'], ['Destination', 'Hitech City Hyderabad']] as const) {
    await page.getByRole('button', { name: new RegExp(`^${kind}: not set`) }).click();
    const d = page.getByRole('dialog', { name: kind === 'Pickup' ? 'Set the pickup point' : 'Set the destination' });
    await d.getByLabel(kind === 'Pickup' ? 'Search the pickup place' : 'Search a hospital, clinic or address').fill(q);
    await d.getByRole('button', { name: 'Search', exact: true }).click();
    await d.getByRole('list', { name: 'Search results' }).getByRole('button').first().click({ timeout: 60_000 });
    if (await d.isVisible().catch(() => false)) await d.getByRole('button', { name: new RegExp(`Confirm ${kind.toLowerCase()}`) }).click();
  }
  const at = new Date(Date.now() + 75 * 60_000);
  await page.getByRole('radio', { name: 'Today' }).click();
  await page.getByLabel('Pickup time').fill(`${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`);
  await page.getByRole('button', { name: /Basic life support/i }).click();
  await expect(page.getByText('₹800', { exact: true }).first()).toBeVisible({ timeout: 60_000 });
  await page.getByLabel(/I have read and accept/).check();
  const sw = page.getByRole('switch', { name: 'Use Vizito wallet' });
  if (await sw.isVisible().catch(() => false) && await sw.isChecked()) await sw.click({ force: true });
  await page.getByRole('button', { name: /Pay ₹800 and book/ }).first().click();
  await expect(page.getByRole('alert').filter({ hasText: 'Online payment is not available right now' }).first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(3000);
  await expect(page.locator('iframe.razorpay-checkout-frame')).toHaveCount(0);
  await page.screenshot({ path: '../shots/wallet-w5/amb-online-off.jpg', type: 'jpeg', quality: 40 });
});
