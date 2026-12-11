"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function CancellationRequest({ bookingId, ar, participants }: { bookingId: string; ar: boolean; participants: { id: string; full_name: string }[] }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [selected, setSelected] = useState<string[]>(participants.map(p => p.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    if (reason.trim().length < 3) { setError(ar ? "اكتب سبب الإلغاء (٣ أحرف على الأقل)." : "Enter a cancellation reason (at least 3 characters)."); return; }
    if (selected.length === 0) { setError(ar ? "اختر مشاركاً واحداً على الأقل." : "Select at least one participant."); return; }
    setBusy(true); setError("");
    const { error: requestError } = await createClient().rpc("request_booking_cancellation", { p_booking_id: bookingId, p_participant_ids: selected, p_reason: reason.trim() });
    if (requestError) { setError(ar ? "تعذر إرسال طلب الإلغاء. حدّث الصفحة وتحقق من حالة الحجز." : "The cancellation request failed. Refresh and check the booking status."); setBusy(false); return; }
    router.refresh();
  }
  return <div className="cancellation-box">
    <p>{ar ? "اختر المشاركين المطلوب إلغاء حجزهم. سيراجع الفريق الطلب ويحدد أي مبلغ مسترد وفق السياسة المعتمدة. لن تُلغى المقاعد حتى يكتمل القرار." : "Select the participants to cancel. The trip team will review your request and determine any refund under the published policy. Seats remain active until the decision is completed."}</p>
    <fieldset className="cancellation-participants"><legend>{ar ? "المشاركون" : "Participants"}</legend>{participants.map(p => <label className="cancellation-participant" key={p.id}><input type="checkbox" checked={selected.includes(p.id)} onChange={e => setSelected(current => e.target.checked ? [...current,p.id] : current.filter(id => id!==p.id))}/>{p.full_name}</label>)}</fieldset>
    <label>{ar ? "سبب طلب الإلغاء" : "Reason for cancellation"}<textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={1000} rows={3} /></label>
    <button type="button" className="secondary-button" disabled={busy} onClick={() => void submit()}>{busy ? (ar ? "جارٍ الإرسال…" : "Sending…") : (ar ? "إرسال طلب الإلغاء" : "Request cancellation")}</button>
    {error && <p className="auth-error" role="alert">{error}</p>}
  </div>;
}
