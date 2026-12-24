import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BookingAdminActions, CancellationReviewActions, PaymentReviewActions } from "./workflow-actions";
import { PaymentProofImage } from "@/components/payment-proof-upload";

export const instant = false;

export default async function AdminBookings() {
  const s = await createClient();
  const { data: user } = await s.auth.getUser();
  if (!user.user) redirect("/admin");
  const { data: role } = await s.from("admin_identities").select("user_id").eq("user_id", user.user.id).eq("is_active", true).maybeSingle();
  const { data: aal } = await s.auth.mfa.getAuthenticatorAssuranceLevel();
  if (!role || aal?.currentLevel !== "aal2") redirect("/admin");

  const [{ data: bookings, error: bError }, { data: payments, error: pError }, { data: cancellations, error: cError }] = await Promise.all([
    s.from("bookings").select("id,reference,customer_id,trip_id,status,participant_count,payable_total_piasters,created_at,trip_snapshot,payment_deadline_at").in("status", ["requested", "under_review", "approved_awaiting_payment", "confirmed"]).order("created_at", { ascending: false }),
    s.from("payment_submissions").select("id,booking_id,customer_id,payment_method,amount_piasters,evidence_path,status,created_at").eq("status", "submitted").order("created_at", { ascending: true }),
    s.from("booking_cancellations").select("id,booking_id,customer_id,participant_ids,customer_reason,created_at").eq("status", "requested").order("created_at", { ascending: true }),
  ]);
  const customerIds = [...new Set([...(bookings ?? []).map(b => b.customer_id), ...(cancellations ?? []).map(c => c.customer_id)])];
  const cancellationBookingIds = (cancellations ?? []).map(c => c.booking_id);
  const bookingIds = [...new Set([...(bookings ?? []).map(b => b.id), ...cancellationBookingIds])];
  const [{ data: customers }, { data: participants }, { data: cancelledBookingDetails }] = await Promise.all([
    customerIds.length ? s.from("profiles").select("id,full_name,phone,email").in("id", customerIds) : Promise.resolve({ data: [] }),
    bookingIds.length ? s.from("booking_participants").select("id,booking_id,full_name,phone,nationality,age,gender,national_id_front_path,national_id_back_path").in("booking_id", bookingIds) : Promise.resolve({ data: [] }),
    cancellationBookingIds.length ? s.from("bookings").select("id,reference,status,participant_count,payable_total_piasters,trip_snapshot").in("id", cancellationBookingIds) : Promise.resolve({ data: [] }),
  ]);
  const documentPaths = (participants ?? []).flatMap(p => [p.national_id_front_path, p.national_id_back_path]).filter((path): path is string => Boolean(path));
  const signedDocuments = await Promise.all(documentPaths.map(async path => {
    const { data } = await s.storage.from("booking-id-documents").createSignedUrl(path, 300);
    return [path, data?.signedUrl ?? null] as const;
  }));
  const signedDocumentMap = new Map(signedDocuments);
  const customerMap = new Map((customers ?? []).map(c => [c.id, c]));
  const bookingMap = new Map((cancelledBookingDetails ?? []).map(b => [b.id, b]));
  const money = (value: string | number) => { const amount = BigInt(String(value)); return `${new Intl.NumberFormat("en-EG").format(amount / 100n)}.${String(amount % 100n).padStart(2, "0")} EGP`; };

  return <main className="admin-content standalone-admin">
    <header className="admin-top"><div><Link href="/admin/dashboard" className="auth-back">← Dashboard</Link><div className="section-mark">TRIP OPERATIONS</div><h1>Booking requests</h1></div></header>
    {(bError || pError || cError) && <div className="auth-error">Some booking data failed to load. Check RLS and the database migration.</div>}
    <section className="admin-panel"><div className="section-mark">CANCELLATION REQUESTS</div><div className="admin-list">{(cancellations ?? []).map(c => {
      const b = bookingMap.get(c.booking_id); const person = customerMap.get(c.customer_id); const trip = b?.trip_snapshot as { name_en?: string; name_ar?: string } | undefined;
      const names = (participants ?? []).filter(p => c.participant_ids.includes(p.id));
      return <article className="booking-admin-card" key={c.id}><div className="booking-admin-heading"><div><h2>{trip?.name_en ?? trip?.name_ar ?? "Trip"}</h2><span>{b?.reference ?? "Booking"} · {b?.status.replaceAll("_", " ")}</span></div><b>{b ? money(b.payable_total_piasters) : ""}</b></div><div className="booking-admin-meta"><span>{person?.full_name ?? "Customer"}</span><span>{person?.phone || person?.email || names.find(p => p.phone)?.phone || "Account holder"}</span><span>{names.length} participant(s) requested: {names.map(p => p.full_name).join(", ") || "Unable to load names"}</span><span>Requested {new Intl.DateTimeFormat("en-EG", { dateStyle: "medium", timeZone: "Africa/Cairo" }).format(new Date(c.created_at))}</span></div><p>Customer reason: {c.customer_reason}</p><CancellationReviewActions cancellationId={c.id}/></article>;
    })}{(!cancellations || cancellations.length === 0) && <p className="empty-account">No cancellation requests are waiting for review.</p>}</div></section>
    <section className="admin-panel"><div className="section-mark">NEW REQUESTS AND PAYMENT DEADLINES</div><div className="admin-list">{(bookings ?? []).filter(b => b.status !== "confirmed").map(b => {
      const c = customerMap.get(b.customer_id); const trip = b.trip_snapshot as { name_en?: string; name_ar?: string; departure_at?: string; return_at?: string }; const people = (participants ?? []).filter(p => p.booking_id === b.id);
      return <article className="booking-admin-card" key={b.id}><div className="booking-admin-heading"><div><h2>{trip.name_en ?? trip.name_ar ?? "Trip"}</h2><span>{b.reference} · {b.status.replaceAll("_", " ")}</span></div><b>{money(b.payable_total_piasters)}</b></div><div className="booking-admin-meta"><span>{c?.full_name ?? "Customer"}</span><span>{c?.phone || c?.email || people.find(person => person.phone)?.phone || "Signed-in account"}</span><span>{b.participant_count} participant(s)</span><span>Requested {new Intl.DateTimeFormat("en-EG", { dateStyle: "medium", timeZone: "Africa/Cairo" }).format(new Date(b.created_at))}</span></div><details className="participant-review"><summary>Review participant details ({people.length})</summary>{people.map((p, i) => <div className="participant-review-row" key={`${b.id}-${i}`}><b>{p.full_name}</b><span><strong>Phone</strong>{p.phone}</span><span><strong>Nationality</strong>{p.nationality}</span><span><strong>Age and gender</strong>{p.age} · {p.gender?.replaceAll("_", " ")}</span><span className="participant-id-links"><strong>National ID</strong> {signedDocumentMap.get(p.national_id_front_path ?? "") && <a href={signedDocumentMap.get(p.national_id_front_path ?? "")!} target="_blank" rel="noreferrer">Front image</a>}{signedDocumentMap.get(p.national_id_back_path ?? "") && <a href={signedDocumentMap.get(p.national_id_back_path ?? "")!} target="_blank" rel="noreferrer">Back image</a>}{!signedDocumentMap.get(p.national_id_front_path ?? "") && !signedDocumentMap.get(p.national_id_back_path ?? "") && "No ID images"}</span></div>)}</details>{b.status === "approved_awaiting_payment" && <p className="payment-deadline-note">Payment deadline: {b.payment_deadline_at ? new Intl.DateTimeFormat("en-EG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(b.payment_deadline_at)) : "Not set"}. Expiry does not automatically cancel or release capacity.</p>}{(b.status === "requested" || b.status === "under_review") && <BookingAdminActions bookingId={b.id}/>}</article>;
    })}{!(bookings ?? []).some(b => b.status !== "confirmed") && <p className="empty-account">No pending booking requests.</p>}</div></section>
    <section className="admin-panel"><div className="section-mark">PAYMENTS TO VERIFY</div><div className="admin-list">{(payments ?? []).map(p => {
      const b = (bookings ?? []).find(x => x.id === p.booking_id); const c = customerMap.get(p.customer_id);
      return <article className="booking-admin-card" key={p.id}><div className="booking-admin-heading"><div><h2>{b?.reference ?? "Booking"}</h2><span>{c?.full_name ?? "Customer"} · {p.payment_method.replaceAll("_", " ")}</span></div><b>{money(p.amount_piasters)}</b></div><PaymentProofImage path={p.evidence_path} /><p className="sensitive-note">Verify the actual receiving account before recording a decision.</p><PaymentReviewActions submissionId={p.id}/></article>;
    })}{(!payments || payments.length === 0) && <p className="empty-account">No payment submissions are waiting for verification.</p>}</div></section>
  </main>;
}
