import ThemedSelect from '../../components/forms/ThemedSelect';
import BookingForChip,{useFamilyBookingSelection} from '../family/BookingForChip';
﻿import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FileUp, FileText } from "lucide-react";
import { BankMark, useBloodBankLogos } from "./BloodVisuals";
import {
  bloodReferenceApi,
  bloodGridApi,
  bloodQuoteApi,
  uploadRequisitionApi,
  myRequisitionsApi,
  createBloodRequestApi,
  bloodError,
  newIdempotencyKey,
  splitCentreKey,
  type BloodReference,
  type BloodGridCentre,
  type BloodQuote,
  type Requisition,
  type MyBloodRequest,
} from "../../../services/bloodbankHelper";
import {
  getPatientProfileApi,
  type PatientProfileData,
} from "../../../services/patientHelper";
import {
  getFamilyMembersApi,
  ageFromDob,
  type PatientFamilyMember,
} from "../../../services/familyHelper";
import { componentLabel } from "./FindBloodScreen";
import SignatureCard, { type BloodSignature } from "./SignatureCard";
import "./bloodbank.css";
const money = (n: number | null) =>
  n === null
    ? "Charge confirmed by the blood bank"
    : `₹${n.toLocaleString("en-IN")}`;
export default function RequestBloodScreen() {
  const logos = useBloodBankLogos();
  const [params] = useSearchParams();
  const [bankId, setBankId] = useState(params.get("bank") || ""),
    [banks, setBanks] = useState<BloodGridCentre[]>([]),
    [changing, setChanging] = useState(false),
    [ref, setRef] = useState<BloodReference | null>(null),
    [profile, setProfile] = useState<PatientProfileData | null>(null),
    [family, setFamily] = useState<PatientFamilyMember[]>([]),
    [who, setWho] = useState("Myself"),
    [familyId, setFamilyId] = useState(""),
    [recipient, setRecipient] = useState({ name: "", age: "", gender: "" }),
    [group, setGroup] = useState(params.get("group") || ""),
    [component, setComponent] = useState(params.get("component") || ""),
    [quantity, setQuantity] = useState(1),
    [urgency, setUrgency] = useState("Within 24 hours"),
    [hospital, setHospital] = useState(""),
    [doctor, setDoctor] = useState(""),
    [clinical, setClinical] = useState({ ward_bed: "", doctor_phone: "", hb_g_dl: "", platelet_count: "" }),
    [planned, setPlanned] = useState(() => new Date(Date.now()+86400000).toLocaleDateString("en-CA")),
    [plannedTime, setPlannedTime] = useState("10:00"),
    [reason, setReason] = useState(""),
    [preference, setPreference] = useState(""),
    [requisition, setRequisition] = useState<
      (Requisition & { size_bytes: number }) | null
    >(null),
    [signature, setSignature] = useState<BloodSignature>({ name: "", image: null }),
    [quote, setQuote] = useState<BloodQuote | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [step, setStep] = useState(0),
    [created, setCreated] = useState<MyBloodRequest | null>(null),
    [retry, setRetry] = useState(0),
    // Field-level errors from the browser's own validation (same rules, shown under each field).
    [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const attempt = useMemo(
    () => newIdempotencyKey(),
    [
      bankId,
      who,
      familyId,
      recipient.name,
      recipient.age,
      recipient.gender,
      group,
      component,
      quantity,
      urgency,
      hospital,
      doctor,
      planned,
      reason,
      preference,
      requisition?.id,
      signature,
    ],
  );
  useEffect(() => {
    let alive = true;
    Promise.all([bloodReferenceApi(), bloodGridApi({}), getPatientProfileApi()])
      .then(async ([r, g, p]) => {
        if (!alive) return;
        setRef(r);
        setBanks(g.centres);
        setBankId((current) => {
          // An old link may carry only the bank id: use that bank's first listed (main) centre.
          const linked = current && !current.includes(":") ? g.centres.find((c) => c.partner_id === current) : undefined;
          return linked ? linked.centre_key : current; // no bank in the link: the patient chooses
        });
        setProfile(p);
        setComponent((c) => c || r.components[0]?.code || "");
        if (p) {
          const f = await getFamilyMembersApi(p.userId);
          if (alive) setFamily(f);
        }
      })
      .catch((e) => setError(bloodError(e, "Could not load request details.")));
    return () => {
      alive = false;
    };
  }, [retry]);
  // TC-12: a requisition your Vizito doctor already wrote (from a consultation) can be used instead of
  // uploading a file. Still a requisition — the server checks it belongs to this patient (usableBy).
  const [doctorReqs, setDoctorReqs] = useState<Requisition[]>([]);
  useEffect(() => {
    if (who === "Other" || (who === "Family member" && !familyId)) { setDoctorReqs([]); return; }
    let alive = true;
    myRequisitionsApi(who === "Family member" ? familyId : undefined)
      .then((rows) => { if (alive) setDoctorReqs(rows.filter((r) => r.source === "DOCTOR")); })
      .catch(() => { if (alive) setDoctorReqs([]); });
    return () => { alive = false; };
  }, [who, familyId]);
  useEffect(() => {
    if (!bankId || !component) return;
    let alive = true;
    setQuote(null);
    bloodQuoteApi({
      bloodbank_partner_id: splitCentreKey(bankId).bloodbank_partner_id,
      component_code: component,
      quantity,
    })
      .then((q) => {
        if (alive) {
          setQuote(q);
          setPreference((p) =>
            q.payment_methods.some((m) => m.code === p)
              ? p
              : q.payment_methods[0]?.code || "",
          );
        }
      })
      .catch((e) => {
        if (alive)
          setError(bloodError(e, "Could not load processing charges."));
      });
    return () => {
      alive = false;
    };
  }, [bankId, component, quantity, retry]);
  useFamilyBookingSelection(family,v=>{setFamilyId(v);setWho(v?'Family member':'Myself');});
  const member = family.find((m) => String(m.memberUserId) === familyId);
  const name =
    who === "Other"
      ? recipient.name
      : who === "Family member"
        ? member?.name
        : profile?.fullName;
  const age =
    who === "Other"
      ? recipient.age
      : who === "Family member"
        ? member?.age
        : ageFromDob(profile?.dateOfBirth || null);
  const gender =
    who === "Other"
      ? recipient.gender
      : who === "Family member"
        ? member?.gender
        : profile?.gender;
  const bank = banks.find((b) => b.centre_key === bankId);
  // Released stock of the chosen component, so the patient learns about a shortage before filling in the form.
  const [stock, setStock] = useState<{ component: string; centres: BloodGridCentre[] } | null>(null);
  useEffect(() => {
    if (!component) return;
    let alive = true;
    bloodGridApi({ component }).then((g) => { if (alive) setStock({ component, centres: g.centres }); }).catch(() => undefined);
    return () => { alive = false; };
  }, [component, retry]);
  const held = stock?.component === component && group ? stock.centres.find((c) => c.centre_key === bankId)?.stock[group] : undefined;
  const short = !bank || !held || held.more || held.units >= quantity ? ""
    : held.units > 0 ? `${bank.name} has only ${held.units} unit${held.units === 1 ? "" : "s"} of ${group} ${componentLabel(component)} right now. You asked for ${quantity}.`
    : `${bank.name} has no ${group} ${componentLabel(component)} right now.`;
  const upload = async (file?: File) => {
    if (!file) return;
    if (
      !["application/pdf", "image/jpeg", "image/png"].includes(file.type) ||
      file.size > 10 * 1024 * 1024
    ) {
      setError("Upload a PDF, JPG or PNG up to 10 MB.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      setRequisition({
        ...(await uploadRequisitionApi(
          file,
          who === "Family member" ? familyId : undefined,
        )),
        size_bytes: file.size,
      });
    } catch (e) {
      setError(bloodError(e, "Could not upload requisition."));
    } finally {
      setBusy(false);
    }
  };
  const payable = quote ? quote.payable ?? quote.total : null;
  const review = (e: FormEvent) => {
    e.preventDefault();
    if (
      !bankId ||
      !quote ||
      (who === "Family member" && !familyId)
    ) {
      // Say exactly what is missing instead of a generic message. The requisition can be added later (TC-12).
      setError(
        !bankId ? "Choose a blood bank."
          : who === "Family member" && !familyId ? "Choose the family member this blood is for."
          : "Please wait while processing charges load.",
      );
      return;
    }
    if (urgency === "Emergency" && reason.trim().length < 5) {
      setError("Say briefly why this is an emergency (at least 5 characters).");
      return;
    }
    setError("");
    setStep(1);
    window.scrollTo(0, 0);
  };
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await createBloodRequestApi(
        {
          ...splitCentreKey(bankId),
          requisition_id: requisition?.id,
          family_member_id: who === "Family member" ? familyId : undefined,
          recipient:
            who === "Other"
              ? { ...recipient, age: Number(recipient.age) }
              : undefined,
          requested_group: group,
          component_code: component,
          quantity,
          urgency: urgency === "Planned" ? "ROUTINE" : "URGENT",
          is_emergency: urgency === "Emergency",
          emergency_reason: urgency === "Emergency" ? reason : undefined,
          admitted_hospital: hospital,
          treating_doctor: doctor,
          // Optional details that help the blood bank prioritise and reach the ward.
          ward_bed: clinical.ward_bed.trim() || undefined,
          doctor_phone: clinical.doctor_phone.trim() || undefined,
          hb_g_dl: clinical.hb_g_dl.trim() ? Number(clinical.hb_g_dl) : undefined,
          platelet_count: clinical.platelet_count.trim() ? Number(clinical.platelet_count) : undefined,
          planned_at:
            urgency !== "Emergency" && planned
              ? new Date(`${planned}T${plannedTime}:00+05:30`).toISOString()
              : undefined,
          payment_preference: preference,
          signature: signature.image ? { name: signature.name.trim(), image: signature.image } : undefined,
        },
        attempt,
      );
      setCreated(r);
      setStep(2);
      window.scrollTo(0, 0);
    } catch (e) {
      setError(bloodError(e, "Could not submit request."));
    } finally {
      setBusy(false);
    }
  };
  // Required marker and the error under a field; an error hides as soon as the field is filled.
  const fieldVal: Record<string, unknown> = {
    family: familyId, name, age: who === "Other" ? recipient.age : age, gender: who === "Other" ? recipient.gender : gender,
    group, component, hospital, doctor, date: planned, time: plannedTime, reason: reason.trim().length >= 5 ? reason : "",
  };
  const req = <span className="bb-req" aria-hidden="true">*</span>;
  const err = (k: string) => (fieldErr[k] && !fieldVal[k] ? <small className="bb-field-err">{fieldErr[k]}</small> : null);
  const onInvalid = (e: React.FormEvent<HTMLFormElement>) => {
    const t = e.target as HTMLInputElement;
    const k = t.closest<HTMLElement>("[data-f]")?.dataset.f;
    if (!k) return;
    e.preventDefault(); // the message shows under the field instead of the browser bubble
    if (!document.activeElement?.closest("[data-f]")?.querySelector(":invalid")) t.focus(); // first invalid field gets focus
    setFieldErr((f) => ({ ...f, [k]: t.validationMessage || "Fill in this field." }));
  };
  return (
    <div className="bb-page bb-request bb-request-v2 bb-stack" style={{ maxWidth: 1100 }}>
      <nav className="bb-crumb">
        <Link to="/dashboard">Dashboard</Link> ›{" "}
        <Link to="/find-blood">Blood Bank</Link> › Request Blood
      </nav>
      <h1>Request blood</h1><BookingForChip family={family} value={who==='Family member'?familyId:''} onChange={v=>{setFamilyId(v);setWho(v?'Family member':'Myself');}}/>
      <ol className="bb-steps">
        {["Details", "Review & pay", "Confirmation"].map((s, i) => (
          <li key={s} aria-current={step === i ? "step" : undefined}>
            <b>{i + 1}</b>
            {s}
          </li>
        ))}
      </ol>
      {error && (
        <div role="alert" className="bb-error">
          {error}{" "}
          <button className="bb-btn" onClick={() => setRetry((n) => n + 1)}>
            Retry
          </button>
        </div>
      )}
      {step === 2 && created ? (
        <section className="bb-card bb-stack">
          <div className="bb-ready">
            <h2>Request submitted</h2>
            <p>{created.request_number}</p>
          </div>
          <p>
            {created.awaiting_requisition
              ? <>Add the doctor’s requisition from <b>My blood requests</b> as soon as you have it. {created.bloodbank_name} can accept the request only after checking it.</>
              : <>{created.bloodbank_name} will review the doctor’s requisition and contact you about matching.</>}
          </p>
          <p>
            You pay the processing charge online in the app once the blood is matched and ready.
          </p>
          <Link
            className="bb-btn bb-primary"
            to={`/blood-requests?open=${created.id}`}
          >
            View my request
          </Link>
        </section>
      ) : (
        <>
          <section className="bb-card bb-stack">
            <div className="bb-row">
              <h2>Selected blood bank</h2>
              <button
                type="button"
                className="bb-btn bb-change-bank"
                onClick={() => setChanging((c) => !c)}
              >
                Change
              </button>
            </div>
            {bank ? (
              <div className="bb-bank">
                <BankMark name={bank.name} src={logos[bank.partner_id]} />
                <div>
                  <h3 title={`Licence No. ${bank.licence_number || "Not provided"}`}>{bank.name}</h3>
                  <p className="bb-muted">{bank.address || "Address not provided"}</p>
                  {bank.is_24x7 && <span className="bb-badge">24 × 7</span>}
                </div>
              </div>
            ) : (
              <p>Choose a blood bank to continue.</p>
            )}
            {short && (
              <div role="alert" className="bb-error">
                {short}{" "}
                <Link className="bb-link" to={`/find-blood?${new URLSearchParams({ view: "centres", group, component })}`}>Find a blood bank that has it</Link>
              </div>
            )}
            {(!bankId || changing) && (
              <label>
                Blood bank
                <ThemedSelect
                  aria-label="Blood bank"
                  value={bankId}
                  onChange={(e) => {
                    setBankId(e.target.value);
                    setChanging(false);
                    setStep(0);
                  }}
                >
                  <option value="">Choose bank</option>
                  {banks.map((b) => (
                    <option key={b.centre_key} value={b.centre_key}>
                      {b.name}
                    </option>
                  ))}
                </ThemedSelect>
              </label>
            )}
          </section>
          {step === 0 ? (
            <form className="bb-stack bb-request-form-grid" onSubmit={review} onInvalidCapture={onInvalid}>
              <section className="bb-card bb-stack">
                <h2>Who is this request for?</h2>
                <div className="bb-chips bb-recipient-options">
                  {["Myself", "Family member", "Other"].map((w) => (
                    <button
                      type="button"
                      key={w}
                      className="bb-chip"
                      aria-pressed={who === w}
                      onClick={() => {
                        setWho(w);
                        setRequisition(null);
                      }}
                    >
                      {w}
                    </button>
                  ))}
                </div>
                {who === "Family member" && (
                  <label data-f="family">
                    <span>Family member {req}</span>
                    <ThemedSelect
                      required
                      aria-label="Family member"
                      value={familyId}
                      onChange={(e) => {
                        setFamilyId(e.target.value);
                        setRequisition(null);
                      }}
                    >
                      <option value="">Choose family member</option>
                      {family.map((m) => (
                        <option key={m.memberUserId} value={m.memberUserId}>
                          {m.name} ({m.relationship})
                        </option>
                      ))}
                    </ThemedSelect>
                    {err("family")}
                  </label>
                )}
                <h2>Patient details</h2>
                <div className="bb-fields bb-patient-fields">
                  <label data-f="name">
                    <span>Patient name {req}</span>
                    <input
                      required
                      aria-label="Patient name"
                      value={name || ""}
                      readOnly={who !== "Other"}
                      onChange={(e) =>
                        setRecipient({ ...recipient, name: e.target.value })
                      }
                    />
                    {err("name")}
                  </label>
                  <label data-f="age">
                    <span>Age {who === "Other" && req}</span>
                    <input
                      required={who === "Other"}
                      type="number"
                      min="0"
                      max="120"
                      aria-label="Age"
                      value={age ?? ""}
                      readOnly={who !== "Other"}
                      placeholder="Not recorded"
                      onChange={(e) =>
                        setRecipient({ ...recipient, age: e.target.value })
                      }
                    />
                    {err("age")}
                  </label>
                  <label data-f="gender">
                    <span>Gender {who === "Other" && req}</span>
                    {who === "Other" ? (
                      <ThemedSelect
                        required
                        aria-label="Gender"
                        value={recipient.gender}
                        onChange={(e) =>
                          setRecipient({ ...recipient, gender: e.target.value })
                        }
                      >
                        <option value="">Choose</option>
                        {["MALE", "FEMALE", "OTHER"].map((g) => (
                          <option key={g}>{g}</option>
                        ))}
                      </ThemedSelect>
                    ) : (
                      <input
                        aria-label="Gender"
                        readOnly
                        value={gender || "Not recorded"}
                      />
                    )}
                    {err("gender")}
                  </label>
                  <label data-f="group">
                    <span>Blood group {req}</span>
                    <ThemedSelect
                      required
                      aria-label="Blood group"
                      value={group}
                      onChange={(e) => setGroup(e.target.value)}
                    >
                      <option value="">Choose</option>
                      {ref?.groups.map((g) => (
                        <option key={g.code}>{g.code}</option>
                      ))}
                    </ThemedSelect>
                    {err("group")}
                  </label>
                  <label data-f="component">
                    <span>Component required {req}</span>
                    <ThemedSelect
                      required
                      aria-label="Component required"
                      value={component}
                      onChange={(e) => setComponent(e.target.value)}
                    >
                      {ref?.components.map((c) => (
                        <option value={c.code} key={c.code}>
                          {componentLabel(c.code, c.name)}
                        </option>
                      ))}
                    </ThemedSelect>
                    {err("component")}
                  </label>
                  <label data-f="hospital">
                    <span>Hospital admitted at {req}</span>
                    <input
                      required
                      aria-label="Hospital admitted at"
                      value={hospital}
                      onChange={(e) => setHospital(e.target.value)}
                      maxLength={200}
                    />
                    {err("hospital")}
                  </label>
                  <label data-f="doctor">
                    <span>Doctor’s name {req}</span>
                    <input
                      required
                      aria-label="Doctor's name"
                      value={doctor}
                      onChange={(e) => setDoctor(e.target.value)}
                      maxLength={120}
                    />
                    {err("doctor")}
                  </label>
                  <label>
                    Doctor’s phone <small>(optional)</small>
                    <input
                      type="tel"
                      inputMode="tel"
                      aria-label="Doctor's phone"
                      placeholder="+91 98xxx xxxxx"
                      value={clinical.doctor_phone}
                      onChange={(e) => setClinical({ ...clinical, doctor_phone: e.target.value })}
                      pattern="\+?[0-9 \-]{7,20}"
                      maxLength={20}
                    />
                  </label>
                  <label>
                    Ward / bed <small>(optional)</small>
                    <input
                      aria-label="Ward or bed"
                      placeholder="e.g. ICU-2, Bed 7"
                      value={clinical.ward_bed}
                      onChange={(e) => setClinical({ ...clinical, ward_bed: e.target.value })}
                      maxLength={60}
                    />
                  </label>
                  <label>
                    Latest haemoglobin, g/dL <small>(optional)</small>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      min={1}
                      max={25}
                      aria-label="Latest haemoglobin in g/dL"
                      placeholder="e.g. 6.8"
                      value={clinical.hb_g_dl}
                      onChange={(e) => setClinical({ ...clinical, hb_g_dl: e.target.value })}
                    />
                  </label>
                  <label>
                    Platelet count per µL <small>(optional)</small>
                    <input
                      type="number"
                      inputMode="numeric"
                      step={1}
                      min={0}
                      max={2000000}
                      aria-label="Platelet count per microlitre"
                      placeholder="e.g. 42000"
                      value={clinical.platelet_count}
                      onChange={(e) => setClinical({ ...clinical, platelet_count: e.target.value })}
                    />
                  </label>
                </div>
                <label>Number of units</label>
                <div className="bb-chips">
                  <button
                    type="button"
                    className="bb-btn"
                    aria-label="Decrease units"
                    disabled={quantity <= 1}
                    onClick={() => setQuantity((n) => n - 1)}
                  >
                    −
                  </button>
                  <output aria-label="Units" className="bb-btn">
                    {quantity}
                  </output>
                  <button
                    type="button"
                    className="bb-btn"
                    aria-label="Increase units"
                    disabled={quantity >= 10}
                    onClick={() => setQuantity((n) => n + 1)}
                  >
                    +
                  </button>
                </div>
                {urgency !== "Emergency" && <><h3>Needed by</h3>
                <div className="bb-fields">
                  <label data-f="date"><span>Date {req}</span><input required type="date" min={new Date().toLocaleDateString("en-CA")} max={new Date(Date.now()+30*86400000).toLocaleDateString("en-CA")} value={planned} onChange={e=>setPlanned(e.target.value)}/>{err("date")}</label>
                  <label data-f="time"><span>Time {req}</span><input required type="time" value={plannedTime} onChange={e=>setPlannedTime(e.target.value)}/>{err("time")}</label>
                </div></>}
                <h3>Urgency</h3>
                <div className="bb-chips">
                  {["Emergency", "Within 24 hours", "Planned"].map((u) => (
                    <label key={u} className="bb-radio">
                      <input
                        type="radio"
                        name="urgency"
                        checked={urgency === u}
                        onChange={() => setUrgency(u)}
                      />
                      {u}
                    </label>
                  ))}
                </div>
                {urgency === "Emergency" && (
                  <>
                    <p className="bb-info bb-note">
                      <span className="bb-note-icon" aria-hidden="true">
                        i
                      </span>
                      For emergency requests, the blood bank will contact you to
                      confirm availability.
                    </p>
                    <label data-f="reason">
                      <span>Emergency reason {req}</span>
                      <input
                        required
                        minLength={5}
                        aria-label="Emergency reason"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        maxLength={300}
                      />
                      {err("reason")}
                    </label>
                  </>
                )}
                <h3>Doctor’s requisition</h3>
                <p className="bb-muted">
                  The blood bank needs a doctor’s requisition before it can accept
                  the request. Upload the hospital’s form
                  {doctorReqs.length > 0 ? ", or use one your Vizito doctor wrote" : ""}.
                  Don’t have it yet? You can send the request now and add it
                  later from My blood requests.
                </p>
                {doctorReqs.length > 0 && (
                  <div className="bb-stack" role="radiogroup" aria-label="Requisitions from your Vizito doctor">
                    {doctorReqs.map((r) => (
                      <label key={r.id} className="bb-radio">
                        <input
                          type="radio"
                          name="doctor-requisition"
                          checked={requisition?.id === r.id}
                          onChange={() => { setError(""); setRequisition({ ...r, size_bytes: 0 }); }}
                        />
                        <span>
                          From Dr. {r.doctor_name || "your doctor"}
                          <small className="bb-muted" style={{ display: "block" }}>
                            {[r.requested_group, r.component_code ? componentLabel(r.component_code) : null, r.quantity ? `${r.quantity} unit${r.quantity === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ")}
                            {" · "}{new Date(r.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                          </small>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
                <label className="bb-upload">
                  <FileUp size={20} /> Upload file (PDF, JPG, PNG – max 10 MB)
                  <input
                    type="file"
                    className="bb-file-input"
                    aria-label="Requisition file"
                    accept="application/pdf,image/jpeg,image/png"
                    disabled={busy || (who === "Family member" && !familyId)}
                    onChange={(e) => {
                      void upload(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </label>
                {busy && <p role="status">Uploading…</p>}
                {requisition && requisition.source === "UPLOAD" && (
                  <div
                    className="bb-requisition-file"
                    aria-label="Uploaded requisition"
                  >
                    <FileText aria-hidden="true" className="bb-file-icon" />
                    <div>
                      <span>{requisition.file_name}</span>
                      <small
                        className="bb-muted"
                        data-file-size={requisition.size_bytes}
                      >
                        {requisition.size_bytes < 1024
                          ? `${requisition.size_bytes} bytes`
                          : requisition.size_bytes < 1024 * 1024
                            ? `${(requisition.size_bytes / 1024).toLocaleString("en-IN", { maximumFractionDigits: 1 })} KB`
                            : `${(requisition.size_bytes / (1024 * 1024)).toLocaleString("en-IN", { maximumFractionDigits: 1 })} MB`}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="bb-file-remove"
                      aria-label="Remove requisition"
                      onClick={() => setRequisition(null)}
                    >
                      &times;
                    </button>
                  </div>
                )}
                <p className="bb-info bb-note">
                  <span className="bb-note-icon" aria-hidden="true">
                    i
                  </span>
                  Some blood banks may ask for a replacement donor as per local
                  regulations. The blood bank will guide you after verification.
                </p>
              </section>
              <section className="bb-card bb-stack">
                <h2>Estimated processing charge</h2>
                {bank&&<p className="bb-muted">Based on {bank.name}&apos;s charges</p>}
                {quote ? (
                  <>
                    <div className="bb-row">
                      <span>
                        {componentLabel(component)} ({money(quote.per_unit)} ×{" "}
                        {quantity})
                      </span>
                      <b>{money(quote.total)}</b>
                    </div>
                    <div className="bb-row">
                      <span>Registration fee</span>
                      <span>
                        {quote.registration_fee === 0
                          ? "Not charged"
                          : money(quote.registration_fee)}
                      </span>
                    </div>
                    {quote.platform_fee != null && quote.total != null && (
                      <div className="bb-row">
                        <span>Vizito platform fee</span>
                        <span>{money(quote.platform_fee)}</span>
                      </div>
                    )}
                    <div className="bb-row">
                      <h3>Total amount</h3>
                      <b>{money(payable)}</b>
                    </div>
                    <p className="bb-muted">{quote.fixed_when}</p>
                    <h3>Payment method</h3>
                    <div className="bb-chips bb-pay-options">
                      {quote.payment_methods.map((m) => (
                        <label key={m.code} className="bb-radio">
                          <input
                            type="radio"
                            name="payment"
                            checked={preference === m.code}
                            onChange={() => setPreference(m.code)}
                          />
                          <span>
                            {m.label}
                            <small
                              className="bb-muted"
                              style={{ display: "block" }}
                            >
                              {m.when}
                            </small>
                          </span>
                        </label>
                      ))}
                    </div>
                  </>
                ) : (
                  <p role="status">Loading processing charges…</p>
                )}
              </section>
              <SignatureCard value={signature} onChange={setSignature} />
              <section className="bb-card bb-stack bb-what-next">
                <h2>What happens next?</h2>
                <ol>
                  <li><b>Centre accepts your request</b><small>The blood centre checks availability and confirms your request.</small></li>
                  <li><b>Cross-match and screening</b><small>The centre completes required safety and compatibility tests.</small></li>
                  <li><b>Ready for collection</b><small>You will be notified when the blood is ready.</small></li>
                  <li><b>Issued to you or the hospital</b><small>Collect from the centre following the hospital process.</small></li>
                </ol>
              </section>
              <p className="bb-muted">
                By submitting, you agree to the blood bank’s terms and
                conditions. Blood is issued after requisition verification and
                cross-matching.
              </p>
              {!requisition && !busy && (
                <p className="bb-info bb-note" role="note">
                  No requisition added. You can still send the request, but the
                  blood bank can’t accept it, reserve blood or take payment until
                  you add the doctor’s requisition. Add it within 3 days, or the
                  request is cancelled automatically.
                </p>
              )}
              <button
                className="bb-btn bb-primary"
                style={{ width: "100%" }}
                disabled={busy || !quote || !bank || !!short}
              >
                Review request{" "}
                {payable != null ? `· Approx. ${money(payable)}` : ""}{" "}
                →
              </button>
            </form>
          ) : (
            <section className="bb-card bb-stack">
              <h2>Review your request</h2>
              <p>
                <b>{name}</b> · {group} · {componentLabel(component)} ·{" "}
                {quantity} unit{quantity === 1 ? "" : "s"}
              </p>
              <p>
                {urgency} · {hospital} · {doctor}
              </p>
              <p>Requisition: {!requisition ? <b>Not added yet: add it later from My blood requests. The blood bank can accept only after checking it.</b> : requisition.source === "DOCTOR" ? `Written by Dr. ${requisition.doctor_name || "your doctor"} on Vizito` : requisition.file_name}</p>
              <p>
                Approximate total: <b>{money(payable)}</b>
                {quote?.total != null && quote.platform_fee ? ` (${money(quote.total)} processing charge + ${money(quote.platform_fee)} Vizito platform fee)` : ""}.
                Registration fee: Not charged.
              </p>
              <p>
                {
                  quote?.payment_methods.find((m) => m.code === preference)
                    ?.label
                }
                . {quote?.fixed_when}
              </p>
              <p className="bb-info">
                Nothing to pay yet. The blood bank checks the requisition and
                matches the blood first, then you pay online in the app.
              </p>
              <div className="bb-actions">
                <button
                  className="bb-btn"
                  disabled={busy}
                  onClick={() => setStep(0)}
                >
                  Edit details
                </button>
                <button
                  className="bb-btn bb-primary"
                  disabled={busy}
                  onClick={submit}
                >
                  {busy ? "Submitting…" : "Submit request"}
                  {payable != null ? ` · Approx. ${money(payable)}` : ""}
                </button>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
