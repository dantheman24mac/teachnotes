"use client";

import { Building2, Save, ShieldCheck } from "lucide-react";
import { useActionState } from "react";
import { saveSettings, type SettingsState } from "@/app/actions";
import type { BusinessSettings } from "@/lib/types";

const initialState: SettingsState = { message: "" };

export function SettingsForm({ settings }: { settings: BusinessSettings }) {
  const [state, action, pending] = useActionState(saveSettings, initialState);
  return <form action={action} className="settings-grid">
    <section className="section-card">
      <div className="section-heading"><div><h2><Building2 /> Tutor details</h2><p>Your identity on invoices.</p></div></div>
      <div className="stack-form">
        <label>Name<input name="tutorName" maxLength={200} defaultValue={settings.tutorName} /></label>
        <div className="form-split">
          <label>Email<input name="tutorEmail" type="email" maxLength={200} defaultValue={settings.tutorEmail} /></label>
          <label>Phone<input name="tutorPhone" maxLength={200} defaultValue={settings.tutorPhone} /></label>
        </div>
        <label>Address<textarea name="tutorAddress" rows={3} maxLength={2000} defaultValue={settings.tutorAddress} /></label>
        <label>Payment details<textarea name="bankDetails" rows={4} maxLength={2000} defaultValue={settings.bankDetails} /></label>
      </div>
    </section>
    <section className="section-card">
      <div className="section-heading"><div><h2>Default payer</h2><p>Used for all-students invoices.</p></div></div>
      <div className="stack-form">
        <label>Business or payer name<input name="defaultPayerName" maxLength={200} defaultValue={settings.defaultPayerName} /></label>
        <label>Email<input name="defaultPayerEmail" type="email" maxLength={200} defaultValue={settings.defaultPayerEmail} /></label>
        <label>Address<textarea name="defaultPayerAddress" rows={3} maxLength={2000} defaultValue={settings.defaultPayerAddress} /></label>
        <div className="form-split">
          <label>Payment terms (days)<input name="paymentTermsDays" type="number" min="0" max="365" step="1" defaultValue={settings.paymentTermsDays} /></label>
          <label>Invoice prefix<input name="invoicePrefix" pattern="[A-Za-z0-9\-]+" defaultValue={settings.invoicePrefix} /></label>
        </div>
        <label>Timezone<select name="timezone" defaultValue={settings.timezone}><option value="Africa/Johannesburg">Africa/Johannesburg</option><option value="Africa/Harare">Africa/Harare</option><option value="UTC">UTC</option></select></label>
      </div>
    </section>
    {state.message && <p className={state.message === "Settings saved." ? "form-success" : "form-error"} aria-live="polite">{state.message}</p>}
    <div className="settings-actions">
      <span><ShieldCheck /> Currency is fixed to ZAR. No tax is applied.</span>
      <button className="button-primary" type="submit" disabled={pending}><Save size={17} />{pending ? "Saving…" : "Save settings"}</button>
    </div>
  </form>;
}
