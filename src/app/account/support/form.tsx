"use client";
import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type RelatedRecord = { id: string; reference: string; name: string };

export function SupportForm({ ar, bookings, orders }: { ar: boolean; bookings: RelatedRecord[]; orders: RelatedRecord[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    const { data, error: failure } = await createClient().rpc("customer_create_support_thread", {
      p_category: String(f.get("category")), p_subject: String(f.get("subject")), p_body: String(f.get("body")),
      p_booking_id: String(f.get("booking") || "") || null,
      p_store_order_id: String(f.get("order") || "") || null,
    });
    if (failure) setError(ar ? "تعذر إرسال طلب الدعم. يرجى المحاولة لاحقاً." : "Could not submit your request. Please try again.");
    else router.push(`/account/support/${data.id}`);
    setBusy(false);
  }
  return <form className="auth-form" onSubmit={submit}>
    <label>{ar ? "نوع الطلب" : "Request type"}<select name="category">
      {[
        ["general", "General question", "سؤال عام"], ["trip_booking", "Trip booking", "حجز رحلة"],
        ["payment", "Payment", "الدفع"], ["store_order", "Store order", "طلب متجر"],
        ["delivery", "Delivery", "التوصيل"], ["refund", "Refund", "استرداد"],
        ["technical", "Technical issue", "مشكلة تقنية"], ["complaint", "Complaint", "شكوى"],
        ["suggestion", "Suggestion", "اقتراح"],
      ].map(([value, en, arabic]) => <option key={value} value={value}>{ar ? arabic : en}</option>)}
    </select></label>
    {bookings.length > 0 && <label>{ar ? "الرحلة المرتبطة" : "Related trip"}<select name="booking">
      <option value="">{ar ? "بدون" : "None"}</option>
      {bookings.map(b => <option key={b.id} value={b.id}>{b.name} · {b.reference}</option>)}
    </select></label>}
    {orders.length > 0 && <label>{ar ? "طلب المتجر المرتبط" : "Related store order"}<select name="order">
      <option value="">{ar ? "بدون" : "None"}</option>
      {orders.map(o => <option key={o.id} value={o.id}>{o.name} · {o.reference}</option>)}
    </select></label>}
    <label>{ar ? "الموضوع" : "Subject"}<input name="subject" required minLength={3} maxLength={160}/></label>
    <label>{ar ? "الرسالة" : "Message"}<textarea name="body" required maxLength={8000} rows={5}/></label>
    <button className="primary-button" disabled={busy}>{busy ? (ar ? "جارٍ الإرسال…" : "Sending…") : (ar ? "إرسال الطلب" : "Submit request")} <span>↗</span></button>
    {error && <p className="auth-error" role="alert">{error}</p>}
  </form>;
}

export function SupportReply({ threadId, admin, ar = false }: { threadId: string; admin: boolean; ar?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    const { error: failure } = await createClient().rpc("support_send_message", {
      p_thread_id: threadId, p_body: String(f.get("body")), p_internal: Boolean(f.get("internal")),
    });
    if (failure) { setError(ar ? "تعذر إرسال الرسالة." : "Could not send the message."); setBusy(false); }
    else location.reload();
  }
  return <form className="auth-form support-reply" onSubmit={submit}>
    <label>{ar ? "رسالة" : "Reply"}<textarea name="body" required maxLength={8000} rows={4}/></label>
    {admin && <label className="check-label"><input type="checkbox" name="internal"/> Internal note (customer will not see it)</label>}
    <button className="primary-button" disabled={busy}>{busy ? (ar ? "جارٍ الإرسال…" : "Sending…") : (ar ? "إرسال الرد" : "Send reply")} <span>↗</span></button>
    {error && <p className="auth-error" role="alert">{error}</p>}
  </form>;
}
