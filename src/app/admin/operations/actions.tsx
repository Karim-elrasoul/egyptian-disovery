"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { PaymentProofUpload } from "@/components/payment-proof-upload";

type Choice = { id: string; name: string };

function toPiastres(value: string) {
  const match = value.trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) return null;
  return (BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"))).toString();
}

function useSubmit(rpc: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>, args: (data: FormData) => Record<string, unknown>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const result = await createClient().rpc(rpc, args(new FormData(event.currentTarget)));
    if (result.error) setError(result.error.message);
    else router.refresh();
    setBusy(false);
  }
  return { submit, busy, error, setError };
}

export function SupplierForm() {
  const state = useSubmit("admin_save_trip_supplier");
  return (
    <form className="auth-form" onSubmit={(event) => state.submit(event, (data) => ({
      p_id: null,
      p_name: String(data.get("name")),
      p_category: String(data.get("category")),
      p_contact_name: String(data.get("contact") || ""),
      p_phone: String(data.get("phone") || ""),
      p_email: String(data.get("email") || ""),
      p_notes: String(data.get("notes") || ""),
      p_active: true,
      p_reason: String(data.get("reason")),
    }))}>
      <label>Name<input name="name" required minLength={2} maxLength={180} /></label>
      <label>Type<select name="category">{["transport", "guide", "camp", "food", "equipment", "venue", "other"].map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>Contact person<input name="contact" maxLength={160} /></label>
      <label>Phone<input name="phone" maxLength={40} /></label>
      <label>Email<input name="email" type="email" maxLength={254} /></label>
      <label>Private notes<textarea name="notes" maxLength={2000} /></label>
      <label>Reason for adding<input name="reason" required minLength={3} /></label>
      <button className="primary-button" disabled={state.busy}>{state.busy ? "Saving…" : "Add supplier"}</button>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    </form>
  );
}

export function CostForm({ trips, suppliers }: { trips: Choice[]; suppliers: Choice[] }) {
  const state = useSubmit("admin_save_trip_supplier_cost");
  const [proofPath, setProofPath] = useState<string | null>(null);
  const [proofOwnerId] = useState(() => crypto.randomUUID());
  return (
    <form className="auth-form" onSubmit={(event) => {
      const paidAt = new FormData(event.currentTarget).get("paid");
      if (paidAt && !proofPath) { event.preventDefault(); state.setError("Upload a photo of the supplier payment receipt."); return; }
      return state.submit(event, (data) => ({
      p_id: null,
      p_trip_id: String(data.get("trip")),
      p_supplier_id: String(data.get("supplier")),
      p_cost_type: String(data.get("type")),
      p_amount_piasters: toPiastres(String(data.get("amount"))) ?? "0",
      p_due_at: data.get("due") ? new Date(String(data.get("due"))).toISOString() : null,
      p_paid_at: data.get("paid") ? new Date(String(data.get("paid"))).toISOString() : null,
      p_external_reference: proofPath ?? "",
      p_notes: String(data.get("notes") || ""),
      p_reason: String(data.get("reason")),
    })); }}>
      <label>Trip<select name="trip" required>{trips.map((trip) => <option value={trip.id} key={trip.id}>{trip.name}</option>)}</select></label>
      <label>Supplier<select name="supplier" required>{suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.name}</option>)}</select></label>
      <label>Cost type<select name="type">{["deposit", "balance", "transport", "guide", "food", "equipment", "permit", "other"].map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>Amount in EGP<input name="amount" inputMode="decimal" placeholder="0.00" pattern="[0-9]+(\\.[0-9]{1,2})?" required /></label>
      <label>Payment due<input type="datetime-local" name="due" /></label>
      <label>Paid date (leave blank if unpaid)<input type="datetime-local" name="paid" /></label>
      <PaymentProofUpload ownerId={proofOwnerId} kind="supplier-cost" ar={false} onUploaded={setProofPath} />
      <label>Notes<textarea name="notes" maxLength={2000} /></label>
      <label>Reason for recording<input name="reason" required minLength={3} /></label>
      <button className="primary-button" disabled={state.busy}>{state.busy ? "Saving…" : "Record trip cost"}</button>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    </form>
  );
}

export function PreparationForm({ trips, task }: { trips: Choice[]; task?: { id: string; trip_id: string; title_en: string; title_ar: string; due_at: string | null; status: string; notes: string | null } }) {
  const state = useSubmit("admin_save_trip_preparation_task");
  return (
    <form className="auth-form preparation-form" onSubmit={(event) => state.submit(event, (data) => ({
      p_id: task?.id ?? null,
      p_trip_id: String(data.get("trip")),
      p_title_en: String(data.get("title_en")),
      p_title_ar: String(data.get("title_ar")),
      p_due_at: data.get("due") ? new Date(String(data.get("due"))).toISOString() : null,
      p_status: String(data.get("status")),
      p_notes: String(data.get("notes") || ""),
      p_reason: String(data.get("reason")),
    }))}>
      <label>Trip<select name="trip" required defaultValue={task?.trip_id}>{trips.map((trip) => <option value={trip.id} key={trip.id}>{trip.name}</option>)}</select></label>
      <label>English task<input name="title_en" required minLength={2} maxLength={180} defaultValue={task?.title_en} /></label>
      <label dir="rtl">مهمة بالعربية<input name="title_ar" required minLength={2} maxLength={180} defaultValue={task?.title_ar} /></label>
      <label>Due date<input type="datetime-local" name="due" defaultValue={task?.due_at ? new Date(task.due_at).toISOString().slice(0, 16) : ""} /></label>
      <label>Status<select name="status" defaultValue={task?.status ?? "planned"}>{["planned", "in_progress", "done", "skipped"].map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>Notes<textarea name="notes" maxLength={2000} defaultValue={task?.notes ?? ""} /></label>
      <label>Reason for change<input name="reason" required minLength={3} /></label>
      <button className="primary-button" disabled={state.busy}>{state.busy ? "Saving…" : task ? "Update task" : "Add task"}</button>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    </form>
  );
}
