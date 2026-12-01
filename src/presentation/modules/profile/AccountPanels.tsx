import ThemedSelect from '../../components/forms/ThemedSelect';
﻿import { useEffect, useState, type FormEvent } from "react";
import { Bell, Lock, Eye, EyeOff } from "lucide-react";
import {
  devicesApi,
  revokeDeviceApi,
  deletionPreviewApi,
  deletionOtpApi,
  deletePatientAccountApi,
  downloadPatientDataApi,
  notificationPrefsApi,
  saveNotificationPrefsApi,
  patientDataApi,
  type NotificationPrefs,
  type NotifyGroup,
  profileError,
  type PatientDevice,
  type DeletionPreview,
} from "../../../services/profileHelpHelper";
import {
  changePasswordApi,
  logoutOtherDevicesApi,
} from "../../../services/patientHelper";
import {
  PASSWORD_RULES,
  isStrongPassword,
  PASSWORD_POLICY_MESSAGE,
} from "../../../utils/passwordPolicy";
import { PhDialog, phDate } from "./ProfileUi";
import { dataSummaryHtml } from "./dataSummary";
const GROUPS: [NotifyGroup, string][] = [
  ["appointments", "Appointments & reminders"],
  ["lab", "Lab test reports"],
  ["prescriptions", "Prescriptions & pharmacy orders"],
  ["payments", "Payments & refunds"],
  ["support", "Help & support"],
];
export function NotificationCard({ onAddEmail }: { onAddEmail?: () => void }) {
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null),
    [error, setError] = useState(""),
    [saving, setSaving] = useState<NotifyGroup | null>(null),
    [saved, setSaved] = useState("");
  const load = async () => {
    try {
      setPrefs(await notificationPrefsApi());
      setError("");
    } catch (e) {
      setError(profileError(e));
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const toggle = async (g: NotifyGroup, on: boolean) => {
    setSaving(g);
    setSaved("");
    setError("");
    try {
      setPrefs(await saveNotificationPrefsApi({ [g]: on }));
      const label = GROUPS.find(([k]) => k === g)?.[1] || "";
      setSaved(`Email for ${label.toLowerCase()} turned ${on ? "on" : "off"}.`);
    } catch (e) {
      setError(profileError(e));
    } finally {
      setSaving(null);
    }
  };
  const noEmail = prefs && !prefs.email;
  return (
    <section
      className="ph-card ph-notification"
      aria-label="Notification preferences"
    >
      <div className="ph-card-header ph-title">
        <Bell />
        <h2>Notification preferences</h2>
      </div>
      <table className="ph-data">
        <thead>
          <tr>
            <th>Send via</th>
            <th>In-app</th>
            <th>Email</th>
          </tr>
        </thead>
        <tbody>
          {GROUPS.map(([g, label]) => {
            const on = !!prefs?.email_copies[g];
            return (
              <tr key={g}>
                <td>{label}</td>
                <td>
                  <span className="ph-badge" title="Care alerts always reach you in the app">
                    <Lock size={11} style={{ display: "inline", marginRight: 4 }} />
                    Always on
                  </span>
                </td>
                <td>
                  <label className="ph-switch">
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label={`Email for ${label}`}
                      checked={on}
                      disabled={!prefs || !!noEmail || saving !== null}
                      onChange={(e) => void toggle(g, e.target.checked)}
                    />
                    <span aria-hidden="true" />
                    <em>{saving === g ? "Saving…" : on ? "On" : "Off"}</em>
                  </label>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {saved && <p className="ph-success" role="status" style={{ marginTop: 10 }}>{saved}</p>}
      {error && (
        <p className="ph-error" role="alert" style={{ marginTop: 10 }}>
          {error} <button className="ph-btn" onClick={load}>Retry</button>
        </p>
      )}
      <p className="ph-muted" style={{ marginTop: 12 }}>
        Alerts about your care, reports and payments always reach you in the Vizito app.
        {prefs?.email
          ? <> Turn on Email to also get a copy at <b>{prefs.email}</b>{prefs.email_verified ? "" : " (not verified yet)"}.</>
          : noEmail
            ? <> Add an email address to get copies by email. {onAddEmail && <button className="ph-link" onClick={onAddEmail}>Add email</button>}</>
            : null}
        {prefs && !prefs.email_ready && " Email sending is being set up, so copies may not arrive yet."} Sign-in codes come by SMS or email.
      </p>
    </section>
  );
}
export function PasswordEditor({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => void;
}) {
  const [current, setCurrent] = useState(""),
    [password, setPassword] = useState(""),
    [confirm, setConfirm] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  // Show/hide per field, so a typed password can be checked before saving.
  const [show, setShow] = useState<Record<string, boolean>>({});
  const score = PASSWORD_RULES.filter((r) => r.test(password)).length;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isStrongPassword(password)) {
      setError(PASSWORD_POLICY_MESSAGE);
      return;
    }
    if (password !== confirm) {
      setError("New passwords must match.");
      return;
    }
    setBusy(true);
    try {
      await changePasswordApi(current, password);
      onSaved();
      onClose();
    } catch (e) {
      setError(profileError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <PhDialog title="Change password" onClose={onClose}>
      <form onSubmit={submit} className="ph-stack">
        <label>
          Current password
          <input
            required
            type={show["Current password"] ? "text" : "password"}
            autoComplete="current-password"
            aria-label="Current password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
          <button type="button" className="ph-pw-eye" aria-label={show["Current password"] ? "Hide current password" : "Show current password"} aria-pressed={!!show["Current password"]} onClick={() => setShow((v) => ({ ...v, ["Current password"]: !v["Current password"] }))}>{show["Current password"] ? <EyeOff /> : <Eye />}</button>
        </label>
        <label>
          New password
          <input
            required
            type={show["New password"] ? "text" : "password"}
            autoComplete="new-password"
            aria-label="New password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            maxLength={100}
          />
          <button type="button" className="ph-pw-eye" aria-label={show["New password"] ? "Hide new password" : "Show new password"} aria-pressed={!!show["New password"]} onClick={() => setShow((v) => ({ ...v, ["New password"]: !v["New password"] }))}>{show["New password"] ? <EyeOff /> : <Eye />}</button>
        </label>
        <div
          className="ph-meter"
          role="meter"
          aria-label="Password strength"
          aria-valuemin={0}
          aria-valuemax={5}
          aria-valuenow={score}
        >
          <span style={{ width: `${score * 20}%` }} />
        </div>
        <ul className="ph-muted">
          {PASSWORD_RULES.map((r) => (
            <li key={r.label}>
              {r.test(password) ? "✓" : "○"} {r.label}
            </li>
          ))}
        </ul>
        <label>
          Confirm new password
          <input
            required
            type={show["Confirm new password"] ? "text" : "password"}
            autoComplete="new-password"
            aria-label="Confirm new password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          <button type="button" className="ph-pw-eye" aria-label={show["Confirm new password"] ? "Hide confirm new password" : "Show confirm new password"} aria-pressed={!!show["Confirm new password"]} onClick={() => setShow((v) => ({ ...v, ["Confirm new password"]: !v["Confirm new password"] }))}>{show["Confirm new password"] ? <EyeOff /> : <Eye />}</button>
        </label>
        {error && (
          <p className="ph-error" role="alert">
            {error}
          </p>
        )}
        <div className="ph-actions">
          <button type="button" className="ph-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="ph-btn ph-primary" disabled={busy}>
            Change password
          </button>
        </div>
      </form>
    </PhDialog>
  );
}
export function DevicesDialog({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<PatientDevice[] | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState<string | null>(null);
  const load = async () => {
    try {
      setRows(await devicesApi());
      setError("");
    } catch (e) {
      setError(profileError(e));
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const revoke = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm === "others") await logoutOtherDevicesApi();
      else await revokeDeviceApi(confirm);
      setConfirm(null);
      await load();
    } catch (e) {
      setError(profileError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <PhDialog title="Logged-in devices" onClose={onClose}>
      <div className="ph-stack">
        {error && (
          <p role="alert" className="ph-error">
            {error}
            <button className="ph-btn" onClick={load}>
              Retry
            </button>
          </p>
        )}
        {!rows && !error ? (
          <p role="status">Loading devices…</p>
        ) : rows?.length ? (
          rows.map((d) => (
            <article className="ph-info" key={d.id}>
              <div className="ph-row">
                <span><b>{d.model || d.device || "Unknown device"}</b>{(d.browser || d.os) && <small className="ph-muted" style={{ display: "block" }}>{[d.browser, d.os].filter(Boolean).join(" · ")}</small>}</span>
                {d.is_current ? (
                  <span className="ph-badge">This device</span>
                ) : (
                  <button className="ph-btn" onClick={() => setConfirm(d.id)}>
                    Log out
                  </button>
                )}
              </div>
              <p>
                Signed in {phDate(d.signed_in_at)}
                <br />
                Last active {phDate(d.last_active_at)}
              </p>
              {d.ip_address && <small>IP {d.ip_address}</small>}
            </article>
          ))
        ) : (
          rows && <p>No active devices found.</p>
        )}
        {rows && rows.filter((d) => !d.is_current).length > 0 && (
          <button
            className="ph-btn ph-danger"
            onClick={() => setConfirm("others")}
          >
            Log out all other devices
          </button>
        )}
        {confirm && (
          <div className="ph-error">
            <p>
              {confirm === "others"
                ? "Log out all other devices?"
                : "Log out this device?"}
            </p>
            <div className="ph-actions">
              <button className="ph-btn" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button
                className="ph-btn ph-danger"
                disabled={busy}
                onClick={revoke}
              >
                Confirm log out
              </button>
            </div>
          </div>
        )}
      </div>
    </PhDialog>
  );
}
export function ExportDialog({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState<"" | "view" | "json">(""),
    [error, setError] = useState(""),
    [done, setDone] = useState("");
  const viewReadable = async () => {
    // Open the tab inside the click (pop-up blockers allow only that), then fill it.
    const tab = window.open("", "_blank");
    setBusy("view");
    setError("");
    setDone("");
    try {
      const html = dataSummaryHtml(await patientDataApi());
      if (tab) {
        tab.document.open();
        tab.document.write(html);
        tab.document.close();
        setDone("Your data opened in a new tab. Use Print or save as PDF there to keep a copy.");
      } else {
        const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = `vizito-my-data-${new Date().toISOString().slice(0, 10)}.html`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        setDone("Your browser blocked the new tab, so a readable copy was downloaded instead.");
      }
    } catch (e) {
      tab?.close();
      setError(profileError(e));
    } finally {
      setBusy("");
    }
  };
  const download = async () => {
    setBusy("json");
    setError("");
    setDone("");
    try {
      await downloadPatientDataApi();
      setDone("Your data file (JSON) has been downloaded.");
    } catch (e) {
      setError(profileError(e));
    } finally {
      setBusy("");
    }
  };
  return (
    <PhDialog title="Download my data" onClose={onClose}>
      <div className="ph-stack">
        <h3>What's included</h3>
        <ul className="ph-muted" style={{ listStyle: "disc", paddingLeft: 20 }}>
          {[
            "Your account and personal details",
            "Medical basics and emergency contact",
            "Saved addresses and family members",
            "Bookings across services, including family bookings",
            "Support tickets and signed-in devices",
          ].map((v) => (
            <li key={v}>{v}</li>
          ))}
        </ul>
        <p className="ph-info">
          <b>Readable copy</b> opens your data as a clear page you can read,
          print or save as PDF. <b>JSON file</b> is for moving your data to
          another app. Prescriptions and reports are downloaded separately from
          Medical Records.
        </p>
        {done && (
          <p className="ph-success" role="status">
            {done}
          </p>
        )}
        {error && (
          <p role="alert" className="ph-error">
            {error}
          </p>
        )}
        <div className="ph-actions">
          <button className="ph-btn" onClick={onClose}>
            Close
          </button>
          <button className="ph-btn" aria-busy={busy === "json"} disabled={!!busy} onClick={download}>
            {busy === "json" && <span className="vz-btn__spinner" aria-hidden="true" />}
            {busy === "json" ? "Preparing file…" : "Download JSON file"}
          </button>
          <button
            className="ph-btn ph-primary"
            aria-busy={busy === "view"}
            disabled={!!busy}
            onClick={viewReadable}
          >
            {busy === "view" && <span className="vz-btn__spinner" aria-hidden="true" />}
            {busy === "view" ? "Preparing…" : "View readable copy"}
          </button>
        </div>
      </div>
    </PhDialog>
  );
}
const reasonLabels: Record<string, string> = {
  NOT_USING: "I no longer use Vizito",
  PRIVACY: "Privacy concerns",
  OTHER_APP: "I use another app",
  TOO_MANY_MESSAGES: "Too many messages",
  BAD_EXPERIENCE: "I had a bad experience",
  OTHER: "Other",
};
export function DeleteAccountDialog({ onClose }: { onClose: () => void }) {
  const [preview, setPreview] = useState<DeletionPreview | null>(null),
    [reason, setReason] = useState(""),
    [note, setNote] = useState(""),
    [confirm, setConfirm] = useState(""),
    [otp, setOtp] = useState(""),
    [sent, setSent] = useState<{ sent_to: string; dev_otp?: string } | null>(
      null,
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState(false);
  const load = async () => {
    try {
      setPreview(await deletionPreviewApi());
      setError("");
    } catch (e) {
      setError(profileError(e));
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (!sent) setSent(await deletionOtpApi());
      else {
        await deletePatientAccountApi({
          otp,
          reason,
          note: note || undefined,
          confirm,
        });
        localStorage.removeItem("vizito_user");
        localStorage.removeItem("vizito_token");
        setDone(true);
        window.location.assign("/auth/login?closed=1");
      }
    } catch (e) {
      setError(profileError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <PhDialog title="Delete account" onClose={onClose}>
      {done ? (
        <p className="ph-success" role="status">
          Your account is closed. You are signed out everywhere.
        </p>
      ) : (
        <form onSubmit={submit} className="ph-stack">
          {!preview && !error && <p role="status">Checking account…</p>}
          {preview && (
            <>
              <ul
                className="ph-error"
                style={{ paddingLeft: 28, listStyle: "disc" }}
              >
                {preview.consequences.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
              {!preview.can_delete ? (
                <section className="ph-info">
                  <h3>Account deletion is currently unavailable</h3>
                  <p>{preview.reason}</p>
                  <ul>
                    {preview.upcoming_bookings.map((b, i) => (
                      <li key={i}>
                        {String(
                          b.service_type || b.type || b.service || "Booking",
                        )}{" "}
                        ·{" "}
                        {String(
                          b.reference ||
                            b.booking_number ||
                            b.number ||
                            b.id ||
                            "",
                        )}{" "}
                        · {String(b.status || "Upcoming")}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : (
                <>
                  <label>
                    Reason
                    <ThemedSelect
                      required
                      aria-label="Reason for deleting account"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    >
                      <option value="">Choose a reason</option>
                      {preview.reasons.map((r) => (
                        <option key={r} value={r}>
                          {reasonLabels[r] || r}
                        </option>
                      ))}
                    </ThemedSelect>
                  </label>
                  <label>
                    Tell us more (optional)
                    <textarea
                      value={note}
                      maxLength={1000}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </label>
                  <label>
                    Type DELETE to confirm
                    <input
                      required
                      pattern="DELETE"
                      className="ph-confirm-input"
                      aria-label="Type DELETE to confirm"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      autoComplete="off"
                    />
                  </label>
                  {sent && (
                    <>
                      <p className="ph-info">
                        Enter the OTP sent to {sent.sent_to}.
                      </p>
                      <label>
                        Deletion OTP
                        <input
                          required
                          pattern="[0-9]{6}"
                          maxLength={6}
                          inputMode="numeric"
                          aria-label="Deletion OTP"
                          value={otp}
                          onChange={(e) =>
                            setOtp(e.target.value.replace(/\D/g, ""))
                          }
                        />
                      </label>
                      {sent.dev_otp && (
                        <p className="ph-muted">
                          Development test code:{" "}
                          <span data-dev-otp>{sent.dev_otp}</span>
                        </p>
                      )}
                    </>
                  )}
                </>
              )}
              {error && (
                <div className="ph-error" role="alert">
                  {error}
                  {!preview && (
                    <button type="button" className="ph-btn" onClick={load}>
                      Retry
                    </button>
                  )}
                </div>
              )}
              <div className="ph-actions">
                <button type="button" className="ph-btn" onClick={onClose}>
                  Cancel
                </button>
                {preview?.can_delete && (
                  <button
                    className="ph-btn ph-danger"
                    disabled={busy || !reason || confirm !== "DELETE"}
                  >
                    {busy
                      ? "Please wait…"
                      : sent
                        ? "Permanently close account"
                        : "Send deletion OTP"}
                  </button>
                )}
              </div>
            </>
          )}
          {!preview && error && (
            <p role="alert" className="ph-error">
              {error}
              <button type="button" className="ph-btn" onClick={load}>
                Retry
              </button>
            </p>
          )}
        </form>
      )}
    </PhDialog>
  );
}
