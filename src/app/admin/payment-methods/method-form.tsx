"use client";

import { type FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export type Scope = "trips" | "store";
export type Method = {
  scope: Scope;
  method: string;
  account_name_en: string;
  account_name_ar: string;
  destination_identifier: string;
  instructions_en: string;
  instructions_ar: string;
  is_enabled: boolean;
};

const tripMethods = ["instapay", "bank_transfer", "vodafone_cash"];
const storeMethods = ["instapay", "vodafone_cash", "cash_on_pickup", "cash_on_delivery"];

export function PaymentMethodForm({ value, scope: initialScope = "trips" }: { value?: Method; scope?: Scope }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scope = value?.scope ?? initialScope;
  const methods = scope === "trips" ? tripMethods : storeMethods;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const { error: saveError } = await createClient().rpc("admin_save_payment_method", {
        p_scope: String(form.get("scope")),
        p_method: String(form.get("method")),
        p_account_name_en: String(form.get("account_name_en")),
        p_account_name_ar: String(form.get("account_name_ar")),
        p_identifier: String(form.get("identifier")),
        p_instructions_en: String(form.get("instructions_en")),
        p_instructions_ar: String(form.get("instructions_ar")),
        p_is_enabled: form.get("enabled") === "on",
        p_reason: String(form.get("reason")) || "Initial payment setup",
      });
      if (saveError) throw saveError;
      router.push("/admin/payment-methods");
      router.refresh();
    } catch {
      setError("Could not save these payment instructions. Check all details and the latest database migration.");
    } finally {
      setBusy(false);
    }
  }

  const contextName = scope === "trips" ? "trip bookings" : "store orders";
  return <main className="admin-content standalone-admin">
    <Link className="auth-back" href="/admin/payment-methods">← Payment instructions</Link>
    <div className="section-mark">{scope === "trips" ? "TRIP BOOKINGS" : "STORE ORDERS"}</div>
    <h1>{value ? "Edit" : "Add"} {scope === "trips" ? "trip" : "store"} payment instructions</h1>
    <p className="admin-form-intro">These receiving details are only used for {contextName}.</p>
    <form className="cms-form" onSubmit={save}>
      <div className="cms-grid">
        <label>Used for<input type="hidden" name="scope" value={scope} /><input value={scope === "trips" ? "Trip bookings" : "Store orders"} readOnly />
        </label>
        <label>Method{value
          ? <><input type="hidden" name="method" value={value.method} /><select disabled value={value.method}><option value={value.method}>{value.method.replaceAll("_", " ")}</option></select></>
          : <select name="method" required defaultValue=""><option value="" disabled>Select a method</option>{methods.map(method => <option value={method} key={method}>{method.replaceAll("_", " ")}</option>)}</select>}
        </label>
        <label>Receiving account identifier<input name="identifier" required maxLength={180} defaultValue={value?.destination_identifier ?? ""} /></label>
        <label>Account name in English<input name="account_name_en" required defaultValue={value?.account_name_en ?? ""} /></label>
        <label dir="rtl">اسم الحساب بالعربية<input name="account_name_ar" required defaultValue={value?.account_name_ar ?? ""} /></label>
      </div>
      <div className="cms-grid">
        <label>Instructions in English<textarea name="instructions_en" required rows={4} defaultValue={value?.instructions_en ?? ""} /></label>
        <label dir="rtl">تعليمات الدفع بالعربية<textarea name="instructions_ar" required rows={4} defaultValue={value?.instructions_ar ?? ""} /></label>
      </div>
      <label className="check-row"><input type="checkbox" name="enabled" defaultChecked={value?.is_enabled ?? false} />Show to customers</label>
      {value && <label>Reason for change<input name="reason" required minLength={3} /></label>}
      <div className="cms-actions"><button className="primary-button" disabled={busy}>{busy ? "Saving…" : "Save payment instructions"}<span>↗</span></button><Link className="auth-link" href="/admin/payment-methods">Cancel</Link></div>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </form>
  </main>;
}
