// Builds a readable, printable page from the "Download my data" export, so the patient can read
// (and save as PDF / share) their data instead of opening a raw JSON file.
// Everything shown comes from the export itself; empty sections say so plainly.

type Row = Record<string, any>;

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const show = (v: unknown) => (v === null || v === undefined || v === "" ? "Not added" : esc(v));
const day = (v: unknown) => {
  if (!v) return "—";
  const d = new Date(String(v).length === 10 ? `${v}T00:00:00` : String(v));
  return isNaN(+d) ? esc(v) : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};
const when = (v: unknown) => {
  if (!v) return "—";
  const d = new Date(String(v));
  return isNaN(+d) ? esc(v) : d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
};
const words = (v: unknown) => esc(String(v ?? "").replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()));
const list = (v: unknown): any[] => {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") { try { const p = JSON.parse(v); return Array.isArray(p) ? p : []; } catch { return []; } }
  return [];
};
const facts = (pairs: [string, string][]) =>
  `<dl>${pairs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
const table = (head: string[], rows: string[][], empty: string) =>
  rows.length
    ? `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`)
        .join("")}</tbody></table>`
    : `<p class="empty">${esc(empty)}</p>`;
const section = (title: string, body: string) => `<section><h2>${esc(title)}</h2>${body}</section>`;

export function dataSummaryHtml(d: Row): string {
  const a: Row = d.account || {};
  const h: Row = d.health_profile || {};
  const name = a.full_name || [a.first_name, a.last_name].filter(Boolean).join(" ") || "Vizito patient";
  const allergies = list(h.allergies).map((x: any) => (typeof x === "string" ? x : [x.allergen, x.reaction && `(${x.reaction})`].filter(Boolean).join(" ")));
  const meds = list(h.medications).map((m: any) => (typeof m === "string" ? m : [m.name, m.dose, m.frequency].filter(Boolean).join(" · ")));
  const addr = list(d.addresses);
  const fam = list(d.family_members);
  const bookings = list(d.bookings);
  const tickets = list(d.support_tickets);
  const devices = list(d.signed_in_devices);

  const body = [
    section("Account", facts([
      ["Full name", show(name)], ["Mobile", show(a.phone)], ["Email", show(a.email)],
      ["Gender", a.gender ? words(a.gender) : "Not added"], ["Date of birth", a.date_of_birth ? day(a.date_of_birth) : "Not added"],
      ["Member since", day(a.created_at)],
    ])),
    section("Medical basics", facts([
      ["Blood group", show(h.blood_group)], ["Height", h.height_cm ? `${esc(h.height_cm)} cm` : "Not added"],
      ["Weight", h.weight_kg ? `${esc(h.weight_kg)} kg` : "Not added"],
      ["Allergies", allergies.length ? esc(allergies.join(", ")) : h.no_known_allergies ? "No known allergies" : "None added"],
      ["Chronic conditions", list(h.conditions).length ? esc(list(h.conditions).join(", ")) : "None added"],
      ["Current medicines", meds.length ? esc(meds.join("; ")) : "None added"],
    ])),
    section("Emergency contact", facts([
      ["Name", show(h.emergency_contact_name)], ["Relation", show(h.emergency_contact_relation)], ["Phone", show(h.emergency_contact_phone)],
    ])),
    section(`Saved addresses (${addr.length})`, table(["Label", "Address", "PIN code"],
      addr.map((x: any) => [
        esc(x.label || x.address_type || "Address") + (x.is_default ? " · default" : ""),
        esc([x.address_line_1, x.address_line_2, x.landmark, x.city, x.state].filter(Boolean).join(", ")),
        esc(x.pincode || x.postal_code || "—"),
      ]), "No saved addresses.")),
    section(`Family members (${fam.length})`, table(["Name", "Relation", "Gender", "Date of birth", "Mobile"],
      fam.map((f: any) => [esc(f.full_name || "—"), words(f.relationship || "—"), f.gender ? words(f.gender) : "—", day(f.date_of_birth), esc(f.phone || "—")]),
      "No family members added.")),
    section(`Bookings (${bookings.length})`, table(["Reference", "Service", "Date", "Status"],
      bookings.map((b: any) => [esc(b.reference || "—"), esc(b.service_label || b.service_type || "—"), when(b.starts_at || b.created_at), words(b.status || "—")]),
      "No bookings yet.")),
    section(`Help & support tickets (${tickets.length})`, table(["Ticket", "Subject", "Status", "Raised on"],
      tickets.map((t: any) => [esc(t.ticket_number || "—"), esc(t.subject || t.category || "—"), words(t.status || "—"), day(t.created_at)]),
      "No support tickets.")),
    section(`Signed-in devices (${devices.length})`, table(["Device", "System", "Signed in", "Last active"],
      devices.map((v: any) => [esc(v.device || "Unknown device"), esc([v.browser, v.os].filter(Boolean).join(" · ") || "—"), when(v.signed_in_at), when(v.last_active_at)]),
      "No signed-in devices.")),
  ].join("");

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>My Vizito data · ${esc(name)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f7f9;color:#1e293b;font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
main{max-width:860px;margin:0 auto;padding:24px 16px 48px}
header{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap;margin-bottom:16px}
h1{font-size:22px;margin:0}header p{margin:4px 0 0;color:#64748b}
.brand{color:#b45f2a;font-weight:700;font-size:13px;letter-spacing:.04em;text-transform:uppercase}
.bar button{font:inherit;border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:8px 14px;cursor:pointer;margin-left:6px}
.bar button.primary{background:#b45f2a;border-color:#b45f2a;color:#fff}
section{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px 18px;margin-top:12px;break-inside:avoid}
h2{font-size:15px;margin:0 0 10px}
dl{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px 18px;margin:0}
dt{color:#64748b;font-size:12px}dd{margin:0;font-weight:500;overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid #eef2f6;vertical-align:top;overflow-wrap:anywhere}
th{color:#64748b;font-weight:600;font-size:12px;background:#f8fafc}
.empty{color:#64748b;margin:0}.note{color:#64748b;font-size:12px;margin-top:16px}
@media (max-width:600px){th,td{padding:6px 4px;font-size:12px}}
@media print{body{background:#fff}.bar{display:none}main{padding:0}section{border-color:#cbd5e1}}
</style></head><body><main>
<header><div><div class="brand">Vizito</div><h1>My Vizito data</h1><p>${esc(name)} · prepared ${when(d.exported_at)}</p></div>
<div class="bar"><button type="button" onclick="window.close()">Close</button><button type="button" class="primary" onclick="window.print()">Print or save as PDF</button></div></header>
${body}
<p class="note">${esc(d.about || "")}</p>
</main></body></html>`;
}
