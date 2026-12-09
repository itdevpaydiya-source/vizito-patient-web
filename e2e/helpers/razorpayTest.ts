import { expect, type Page } from '@playwright/test';

/** Completes a Razorpay test-mode payment via Netbanking -> mock bank "Success". */
export async function payWithTestNetbanking(page: Page, debugDir: string) {
  const frame = page.frameLocator('iframe.razorpay-checkout-frame');
  try {
    await frame.getByText(/Netbanking/i).first().click({ timeout: 30000 });
    const popupPromise = page.context().waitForEvent('page', { timeout: 30000 });
    const bank = frame.getByText(/Canara Bank/).first();
    await bank.click({ timeout: 15000 });
    const pay = frame.getByRole('button', { name: /^Pay/i });
    if (await pay.isVisible().catch(() => false)) await pay.click();
    const popup = await popupPromise;
    await popup.waitForLoadState();
    await popup.getByRole('button', { name: /success/i }).click({ timeout: 30000 });
  } catch (e) {
    await page.screenshot({ path: `${debugDir}/rzp-debug.png`, fullPage: true });
    throw e;
  }
  await expect(page.locator('iframe.razorpay-checkout-frame')).toBeHidden({ timeout: 60000 });
}
