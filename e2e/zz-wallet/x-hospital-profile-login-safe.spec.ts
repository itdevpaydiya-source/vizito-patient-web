import { test, expect } from '@playwright/test';
import { sql } from '../helpers/walletFixture';
import { registerProviderAccount, lettersFor } from '../helpers/providerAccount';
const API = 'http://localhost:3000';

// Hospital profile contact edit must never change the owner's login phone/email or personal name.
test('hospital profile edit keeps owner login details', async ({ request }) => {
  const u = Date.now();
  const phone = `9${String(u).slice(-9)}`, email = `pw-hp-${u}@vizito.test`, owner = `Probe Owner ${lettersFor(u).slice(-5)}`;
  const hosp: any = await registerProviderAccount(request, API, { full_name: owner, phone, email, date_of_birth: '1978-03-03', gender: 'male', provider_type_id: 3, password: 'PlaywrightTest123!', hospitalName: `Probe Hospital ${lettersFor(u).slice(-4)}`, hospitalRegNo: `PB-${u}` });
  const H = { Authorization: `Bearer ${hosp.access_token}` };
  const newPhone = `8${String(u + 7).slice(-9)}`, newEmail = `desk-${u}@hospital.test`, newName = `Renamed Hospital ${lettersFor(u + 3).slice(-4)}`;
  const r = await request.put(`${API}/facility/hospital-profile`, { headers: H, data: { profile: { name: newName, type: 'Multi-Speciality Hospital', primaryContact: newPhone, email: newEmail, arrivalDesk: 'Reception' } } });
  expect(r.ok(), await r.text()).toBeTruthy();
  const user = sql('SELECT full_name, phone, email FROM vizito_auth.users WHERE phone = ? OR email = ?', [phone, email]);
  console.log('USER', JSON.stringify(user));
  expect(user).toHaveLength(1);
  expect(user[0]).toMatchObject({ full_name: owner, phone, email });
  const partner = sql('SELECT business_name, phone, email FROM vizito_auth.partners WHERE id = ?', [hosp.current_account.partner_id])[0];
  console.log('PARTNER', JSON.stringify(partner));
  expect(partner).toMatchObject({ business_name: newName, phone: newPhone, email: newEmail });
  const login = await request.post(`${API}/auth/login`, { data: { identifier: phone, phone, password: 'PlaywrightTest123!' } });
  console.log('LOGIN', login.status());
  expect(login.ok()).toBeTruthy();
});
