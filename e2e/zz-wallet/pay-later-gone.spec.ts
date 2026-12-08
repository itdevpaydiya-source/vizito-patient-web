import { test, expect } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { createTestPatient } from '../helpers/testAccount';
test.describe.configure({ timeout: 120000 });
const API = 'http://localhost:3000';

// No pay later (owner, 8 Dec 2026): the backend refuses every pay-at-business patient booking.
test('pharmacy cash order and blood bank pay-at-bank are refused / not offered', async ({ request }) => {
  const patient = await createTestPatient(request);
  const P = { Authorization: `Bearer ${patient.token}` };
  const cash = await request.post(`${API}/orders`, { headers: P, data: { pharmacy_partner_id: '00000000-0000-0000-0000-000000000000', fulfillment_type: 'PICKUP', payment_method: 'CASH', items: [{ medicine_id: '1', quantity: 1 }] } });
  expect(cash.status()).toBe(400);
  expect(await cash.text()).toContain('Pay at pickup is not available');
  const bank = sql('SELECT bloodbank_partner_id, component_code FROM blood_requests ORDER BY created_at DESC LIMIT 1')[0];
  const q = await (await request.get(`${API}/bloodbank/requests/quote`, { headers: P, params: { bloodbank_partner_id: bank.bloodbank_partner_id, component_code: bank.component_code, quantity: 1 } })).json();
  console.log('blood methods', JSON.stringify(q.payment_methods));
  expect((q.payment_methods || []).map((m: any) => m.code)).toEqual(['ONLINE']);
});
