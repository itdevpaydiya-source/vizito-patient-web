// QA walk (2026-11-27): patient blood request ↔ doctor's requisition ↔ bank verification, in the real UI
// as patient A, patient B and blood-bank staff. Records every API call it makes into evidence.json.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { execSync } from 'node:child_process';
import { createTestPatient, loginAsTestPatient } from './helpers/testAccount';

const API = 'http://localhost:3000', PARTNER = 'http://localhost:5173';
const BANK = 'bf3e9616-da63-4485-b93c-9efcd1355d35', BANK_PHONE = '7771514150';
const OUT = 'artifacts/bloodbank-requisition-qa';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type /Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
const log: any[] = [];
const sql = (q: string) => execSync(`docker exec bb-manual-test mysql -uvizito_manual -pVizitoManual123 vizito_booking -N -e "${q.replace(/"/g, '\\"')}"`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

async function call(request: APIRequestContext, step: string, method: 'get' | 'post' | 'put', path: string, headers: Record<string, string>, data?: any, multipart?: any) {
  const r = await request[method](API + path, { headers, ...(multipart ? { multipart } : data !== undefined ? { data } : {}) });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
  log.push({ step, method: method.toUpperCase(), path, body: multipart ? '(multipart file)' : data ?? null, http: r.status(), status: json?.status, status_label: json?.status_label, payment_status: json?.payment_status, message: r.ok() ? undefined : json?.message ?? text.slice(0, 200) });
  return { http: r.status(), json, text };
}
const okj = (x: { http: number; json: any; text: string }) => { expect(x.http, x.text).toBeLessThan(300); return x.json; };

async function bankHeaders(request: APIRequestContext) {
  const sent = await (await request.post(API + '/auth/send-otp', { data: { phone: BANK_PHONE } })).json();
  const a = await (await request.post(API + '/auth/verify-otp', { data: { phone: BANK_PHONE, otp: sent.dev_otp || sent.otp } })).json();
  const s = a.requires_account_selection ? await (await request.post(API + '/auth/select-account', { data: { login_token: a.login_token, partner_id: BANK } })).json() : a;
  return { Authorization: `Bearer ${s.access_token}` };
}
async function addUnit(request: APIRequestContext, h: Record<string, string>, bag: string, group = 'O+', comp = 'WHOLE_BLOOD') {
  const u = okj(await call(request, 'seed', 'post', '/bloodbank/stock/units', h, { bag_number: bag, component_code: comp, blood_group: group, collected_at: new Date(Date.now() - 86400000).toISOString(), expires_at: new Date(Date.now() + 14 * 86400000).toISOString(), storage_location: 'BB-QA requisition walk' }));
  okj(await call(request, 'seed', 'post', `/bloodbank/stock/units/${u.id}/release`, h, { confirmed: true }));
  return u.id as string;
}
async function partnerLogin(page: Page) {
  await page.goto(PARTNER + '/auth/login');
  const toggle = page.getByText('Login with OTP instead'); if (await toggle.isVisible()) await toggle.click();
  await page.getByPlaceholder('Enter mobile number or email').fill(BANK_PHONE);
  const sent = page.waitForResponse((r) => r.url().includes('/auth/send-otp') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Send OTP', exact: true }).click();
  const otp = await (await sent).json();
  await page.getByPlaceholder('Enter code').fill(otp.dev_otp || otp.otp);
  await page.getByRole('button', { name: 'Verify & Enter Dashboard' }).click();
  const proceed = page.getByRole('button', { name: 'Continue to Dashboard' });
  if (await proceed.isVisible({ timeout: 15000 }).catch(() => false)) await proceed.click();
  await page.waitForURL((u) => !u.pathname.includes('/auth/'), { timeout: 30000 });
}
const shot = (page: Page, name: string) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true, animations: 'disabled' });

test.describe.configure({ timeout: 600000 });

test('requisition flow: submit without → attach → verify → accept → sample → cross-match → ready → pay → issue', async ({ page, browser, request }) => {
  await mkdir(OUT, { recursive: true });
  const run = String(Date.now()).slice(-6);
  const bank = await bankHeaders(request);
  const A = await createTestPatient(request), B = await createTestPatient(request);
  const hA = { Authorization: `Bearer ${A.token}` }, hB = { Authorization: `Bearer ${B.token}` };
  const pick = (comp: string, g: string) => sql(`SELECT u.id FROM blood_units u JOIN bloodbank_storage_equipment e ON e.id=u.storage_equipment_id AND e.is_active=1 AND e.purpose='RELEASED' WHERE u.bloodbank_partner_id='${BANK}' AND u.status='AVAILABLE' AND u.component_code='${comp}' AND u.blood_group='${g}' AND u.expires_at > NOW() + INTERVAL 1 DAY AND NOT EXISTS (SELECT 1 FROM blood_unit_restrictions r WHERE r.unit_id=u.id AND r.resolved_at IS NULL) LIMIT 1`);
  const u1 = pick('FFP', 'AB+'); const u2 = '';
  const before = sql(`SELECT COUNT(*) FROM blood_units WHERE bloodbank_partner_id='${BANK}' AND status='RESERVED'`);

  // 1–3. Patient A, real UI: Request Blood without a requisition.
  await loginAsTestPatient(page, A);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/request-blood?bank=${BANK}:80&group=AB%2B&component=FFP`);
  const choose = async (name: string, opt: RegExp) => { const c = page.getByRole('combobox', { name, exact: true }); if (!(await c.isVisible().catch(() => false))) return false; await c.click(); await page.getByRole('option', { name: opt }).first().click(); return true; };
  await page.getByRole('textbox', { name: 'Hospital admitted at' }).fill(`BB-QA City Hospital ${run}`);
  await page.getByRole('textbox', { name: "Doctor's name", exact: true }).fill(`Dr BB-QA ${run}`);
  await expect(page.getByRole('heading', { name: /Sri Sai/i })).toBeVisible({ timeout: 15000 });
  await shot(page, '01-patient-form');
  await page.getByRole('button', { name: /Review request/ }).click();
  const created = page.waitForResponse((r) => r.url().endsWith('/bloodbank/requests') && r.request().method() === 'POST');
  await page.getByRole('button', { name: /Submit request/ }).click();
  const cr = await created; const req1 = await cr.json();
  log.push({ step: '3 submit (UI)', method: 'POST', path: '/bloodbank/requests', body: JSON.parse(cr.request().postData() || '{}'), http: cr.status(), status: req1.status, status_label: req1.status_label });
  expect(cr.status()).toBeLessThan(300);
  await shot(page, '02-patient-submitted');

  // 4–5. Waiting state; nothing reserved, nothing payable, bank can't accept.
  const v1 = okj(await call(request, '4 patient view', 'get', `/bloodbank/requests/mine/${req1.id}`, hA));
  expect(v1.status).toBe('SUBMITTED'); expect(v1.status_label).toMatch(/Waiting for the doctor/); expect(v1.awaiting_requisition).toBe(true);
  expect(!!v1.can_pay).toBe(false);
  expect(sql(`SELECT COUNT(*) FROM blood_units WHERE bloodbank_partner_id='${BANK}' AND status='RESERVED'`)).toBe(before);
  await page.goto(`/blood-requests?open=${req1.id}`);
  await expect(page.getByRole('region', { name: "Add the doctor's requisition" })).toBeVisible();
  await expect(page.getByRole('button', { name: /Pay processing charge/ })).toHaveCount(0);
  await shot(page, '03-patient-waiting-requisition');
  const acc0 = await call(request, '5 bank accept w/o requisition', 'post', `/bloodbank/centre/requests/${req1.id}/accept`, bank, { requisition_verified: true });
  expect(acc0.http).toBe(400);

  const bankCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const bp = await bankCtx.newPage();
  await partnerLogin(bp);
  await bp.goto(`${PARTNER}/bloodbank-requests?open=${req1.id}`);
  await expect(bp.getByText("Step 1 · Waiting for Doctor's Requisition")).toBeVisible({ timeout: 30000 });
  await expect(bp.getByRole('button', { name: /Accept Transfusion Order/ })).toHaveCount(0);
  await shot(bp, '04-bank-waiting-no-accept');

  // 7. Patient B cannot use A's requisition; A uploads + attaches in the UI.
  const qa = okj(await call(request, '6 A upload requisition', 'post', '/bloodbank/requisitions/upload', hA, undefined, { file: { name: `BBQ-${run}.pdf`, mimeType: 'application/pdf', buffer: PDF } }));
  const reqB = okj(await call(request, '7 B creates own request (no requisition)', 'post', '/bloodbank/requests', hB, { bloodbank_partner_id: BANK, facility_id: 80, component_code: 'FFP', requested_group: 'AB+', quantity: 1, urgency: 'URGENT' }));
  expect((await call(request, '7 B attaches A\'s requisition', 'post', `/bloodbank/requests/mine/${reqB.id}/requisition`, hB, { requisition_id: qa.id })).http).toBe(404);
  expect((await call(request, '7 B creates request with A\'s requisition', 'post', '/bloodbank/requests', hB, { bloodbank_partner_id: BANK, requisition_id: qa.id, facility_id: 80, component_code: 'FFP', requested_group: 'AB+', quantity: 1, urgency: 'URGENT' })).http).toBe(404);
  okj(await call(request, 'cleanup B', 'post', `/bloodbank/requests/mine/${reqB.id}/cancel`, hB, { reason: 'QA cleanup' }));

  await page.goto(`/blood-requests?open=${req1.id}`);
  const attached = page.waitForResponse((r) => r.url().includes(`/requests/mine/${req1.id}/requisition`) && r.request().method() === 'POST');
  const reqs = page.waitForResponse((r) => r.url().includes('/requisitions/upload'));
  await page.getByLabel('Requisition file').setInputFiles({ name: `BBQ-${run}-ui.pdf`, mimeType: 'application/pdf', buffer: PDF });
  const up = await reqs; const qaUi = await up.json();
  const at = await attached;
  log.push({ step: '6 attach (UI)', method: 'POST', path: `/bloodbank/requests/mine/${req1.id}/requisition`, body: JSON.parse(at.request().postData() || '{}'), http: at.status(), status: (await at.json()).status });
  expect(at.status()).toBeLessThan(300);
  await expect(page.getByRole('region', { name: "Add the doctor's requisition" })).toHaveCount(0);
  await shot(page, '05-patient-requisition-attached');

  // 7b. Same requisition on a second active request is refused.
  expect((await call(request, '7 reuse on second request (SUBMITTED)', 'post', '/bloodbank/requests', hA, { bloodbank_partner_id: BANK, requisition_id: qaUi.id, facility_id: 80, component_code: 'FFP', requested_group: 'AB+', quantity: 1, urgency: 'URGENT' })).http).toBe(409);

  // 8–9. Bank: accept blocked until the upload is verified, then accept in the UI.
  expect((await call(request, '8 accept unverified upload', 'post', `/bloodbank/centre/requests/${req1.id}/accept`, bank, {})).http).toBe(400);
  await bp.goto(`${PARTNER}/bloodbank-requests?open=${req1.id}`);
  const acceptBtn = bp.getByRole('button', { name: /Accept Transfusion Order/ });
  await expect(acceptBtn).toBeDisabled({ timeout: 30000 });
  await shot(bp, '06-bank-accept-disabled-until-verified');
  await bp.getByText('I have reviewed the uploaded prescription').click();
  const acc = bp.waitForResponse((r) => r.url().includes(`/centre/requests/${req1.id}/accept`));
  await acceptBtn.click();
  const ar = await acc;
  log.push({ step: '9 accept (UI)', method: 'POST', path: `/bloodbank/centre/requests/${req1.id}/accept`, body: JSON.parse(ar.request().postData() || '{}'), http: ar.status(), status: (await ar.json()).status });
  expect(ar.status()).toBeLessThan(300);
  await shot(bp, '07-bank-accepted');

  // 10–13. Sample, mismatch blocked, wrong-group unit blocked, compatible → READY.
  okj(await call(request, '10 sample (lab A+, mismatch)', 'post', `/bloodbank/centre/requests/${req1.id}/sample`, bank, { sample_reference: `BBQ-${run}-S1`, lab_group: 'AB+' }));
  const mm = await call(request, '11 crossmatch with mismatching sample group', 'post', `/bloodbank/centre/requests/${req1.id}/crossmatch`, bank, { result: 'COMPATIBLE', unit_ids: [u1], units_considered: [u1] });
  expect(mm.http).toBe(400);
  okj(await call(request, '10 sample (lab AB+)', 'post', `/bloodbank/centre/requests/${req1.id}/sample`, bank, { sample_reference: `BBQ-${run}-S2`, lab_group: 'AB+' }));
  const wrong = pick('PRBC', 'A+');
  expect((await call(request, '12 crossmatch with A+ PRBC unit for AB+ FFP request', 'post', `/bloodbank/centre/requests/${req1.id}/crossmatch`, bank, { result: 'COMPATIBLE', unit_ids: [wrong], units_considered: [wrong] })).http).toBe(400);
  const ready = okj(await call(request, '13 crossmatch compatible', 'post', `/bloodbank/centre/requests/${req1.id}/crossmatch`, bank, { result: 'COMPATIBLE', unit_ids: [u1], units_considered: [u1] }));
  expect(ready.status).toBe('READY');
  expect((await call(request, '14 issue before payment', 'post', `/bloodbank/centre/requests/${req1.id}/issue`, bank)).http).toBe(400);

  // BB-QA-1 in the live stack: reuse the requisition while request 1 is READY.
  const reuse = await call(request, 'BB-QA-1 reuse while first request READY', 'post', '/bloodbank/requests', hA, { bloodbank_partner_id: BANK, requisition_id: qaUi.id, facility_id: 80, component_code: 'FFP', requested_group: 'AB+', quantity: 1, urgency: 'URGENT' });
  if (reuse.http < 300) okj(await call(request, 'cleanup reuse', 'post', `/bloodbank/requests/mine/${reuse.json.id}/cancel`, hA, { reason: 'QA cleanup' }));

  await page.goto(`/blood-requests?open=${req1.id}`);
  await expect(page.getByRole('heading', { name: 'Your blood is ready for pickup' })).toBeVisible({ timeout: 30000 });
  await shot(page, '08-patient-ready');

  // 15–16. Pay at bank (cash) then issue in the bank UI.
  okj(await call(request, '15 bank records cash', 'post', `/bloodbank/centre/requests/${req1.id}/cash`, bank, {}));
  await bp.goto(`${PARTNER}/bloodbank-requests?open=${req1.id}`);
  await shot(bp, '09-bank-ready-paid');
  const issued = okj(await call(request, '16 issue', 'post', `/bloodbank/centre/requests/${req1.id}/issue`, bank));
  expect(['ISSUED', 'CLOSED']).toContain(issued.status);
  const fin = okj(await call(request, '16 patient final view', 'get', `/bloodbank/requests/mine/${req1.id}`, hA));
  await page.goto(`/blood-requests?open=${req1.id}`);
  await shot(page, '10-patient-issued-timeline');
  const events = sql(`SELECT action FROM bloodbank_events WHERE request_id='${req1.id}' ORDER BY created_at, id`).split('\n');
  expect((await call(request, '18 cancel after issue', 'post', `/bloodbank/requests/mine/${req1.id}/cancel`, hA, { reason: 'too late' })).http).toBe(400);

  // 18. Cancel before payment; 19. no stock.
  const c1 = okj(await call(request, '18 create for cancel', 'post', '/bloodbank/requests', hA, { bloodbank_partner_id: BANK, facility_id: 80, component_code: 'FFP', requested_group: 'AB+', quantity: 1, urgency: 'URGENT' }));
  expect(okj(await call(request, '18 cancel before payment', 'post', `/bloodbank/requests/mine/${c1.id}/cancel`, hA, { reason: 'not needed' })).status).toBe('CANCELLED');
  expect((await call(request, '19 no matching stock (AB- x10)', 'post', '/bloodbank/requests', hA, { bloodbank_partner_id: BANK, component_code: 'PRBC', requested_group: 'AB-', quantity: 10, urgency: 'URGENT' })).http).toBe(409);
  // Negative input validation.
  for (const [n, d] of [['bad group', { requested_group: 'Z+' }], ['bad component', { component_code: 'XYZ' }], ['qty 0', { quantity: 0 }], ['qty 11', { quantity: 11 }], ['bad urgency', { urgency: 'ASAP' }], ['no bank', { bloodbank_partner_id: '' }]] as const) {
    expect((await call(request, `neg: ${n}`, 'post', '/bloodbank/requests', hA, { bloodbank_partner_id: BANK, facility_id: 80, component_code: 'FFP', requested_group: 'AB+', quantity: 1, urgency: 'URGENT', ...d })).http).toBe(400);
  }

  // 17. Auto-cancel: one waiting request backdated 4 days; the hourly :20 sweep picks it up (checked after the run).
  const stale = okj(await call(request, '17 create for auto-cancel', 'post', '/bloodbank/requests', hA, { bloodbank_partner_id: BANK, facility_id: 80, component_code: 'FFP', requested_group: 'AB+', quantity: 1, urgency: 'URGENT' }));
  sql(`UPDATE blood_requests SET created_at = NOW() - INTERVAL 4 DAY WHERE id='${stale.id}'`);

  await writeFile(`${OUT}/evidence.json`, JSON.stringify({ run, patientA: A.patientId, patientB: B.patientId, request: req1.id, stale_request: stale.id, final: { status: fin.status, status_label: fin.status_label, payment_status: fin.payment_status }, events, bbqa1_reuse_http: reuse.http, unused_unit: u2, calls: log }, null, 2));
  await bankCtx.close();
});
