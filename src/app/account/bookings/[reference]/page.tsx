import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { WithdrawBookingRequest } from "../../withdraw-booking-request";

export const instant = false;

export default async function CustomerBookingPage({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = await params;
  const s = await createClient();
  const { data: auth } = await s.auth.getUser();
  if (!auth.user) redirect(`/account/login?next=${encodeURIComponent(`/account/bookings/${reference}`)}`);
  const { data: profile } = await s.from("profiles").select("preferred_language").eq("id", auth.user.id).maybeSingle();
  const ar = profile?.preferred_language === "ar";
  const { data: booking } = await s.from("bookings").select("id,reference,status,participant_count,payable_total_piasters,created_at,trip_snapshot").eq("reference", reference).is("customer_hidden_at", null).maybeSingle();
  if (!booking) notFound();
  const [{ data: participants }, { data: events }, { data: payments }] = await Promise.all([
    s.from("booking_participants").select("full_name,phone,nationality,age,gender,cancelled_at").eq("booking_id", booking.id),
    s.from("booking_events").select("to_status,created_at,reason").eq("booking_id", booking.id).order("created_at", { ascending: false }),
    s.from("payment_submissions").select("status,amount_piasters,decision_reason,evidence_path").eq("booking_id", booking.id).order("created_at", { ascending: false }),
  ]);
  const trip = booking.trip_snapshot as { name_en?: string; name_ar?: string; story_en?: string; story_ar?: string; departure_at?: string; return_at?: string; meeting_point_en?: string; meeting_point_ar?: string; difficulty?: string; experience_type?: string };
  const money = BigInt(String(booking.payable_total_piasters));
  return <main className="auth-page account-page">
    <Link className="auth-back" href="/account">← Account</Link>
    <section className="account-welcome"><div className="section-mark">BOOKING DETAILS</div><h1>{trip.name_en ?? trip.name_ar ?? "Your trip"}</h1><p>Request {booking.reference} · {booking.status.replaceAll("_", " ")}</p></section>
    {(booking.status==="requested"||booking.status==="under_review")&&<WithdrawBookingRequest bookingId={booking.id} ar={ar}/>}
    <section className="account-section"><div className="section-mark">YOUR DEPARTURE</div><div className="booking-admin-meta"><span>{trip.departure_at ? new Intl.DateTimeFormat("en-EG", { dateStyle: "long", timeZone: "Africa/Cairo" }).format(new Date(trip.departure_at)) : "Date to be confirmed"}</span><span>{trip.return_at ? new Intl.DateTimeFormat("en-EG", { dateStyle: "long", timeZone: "Africa/Cairo" }).format(new Date(trip.return_at)) : "Return date to be confirmed"}</span><span>{trip.meeting_point_en ?? trip.meeting_point_ar ?? "Meeting point to be confirmed"}</span><span>{trip.difficulty ?? trip.experience_type ?? ""}</span></div><p>{trip.story_en ?? trip.story_ar ?? "The agency will share updates in your account."}</p><h2>{money / 100n}.{String(money % 100n).padStart(2, "0")} EGP total · {booking.participant_count} traveler(s)</h2><p>A booking request does not hold seats. The agency reviews availability before confirming.</p></section>
    <section className="account-section"><div className="section-mark">TRAVELERS</div><div className="booking-list">{(participants ?? []).filter(person => !person.cancelled_at).map((person, index) => <article className="booking-card" key={`${person.full_name}-${index}`}><b>{person.full_name}</b><span>{person.phone} · {person.nationality} · {person.age} · {person.gender?.replaceAll("_", " ")}</span></article>)}</div></section>
    <section className="account-section"><div className="section-mark">REQUEST HISTORY</div><div className="booking-list">{(events ?? []).map((event, index) => <article className="booking-card" key={`${event.created_at}-${index}`}><b>{event.to_status.replaceAll("_", " ")}</b><span>{event.reason ?? ""} · {new Intl.DateTimeFormat("en-EG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(event.created_at))}</span></article>)}</div>{(payments ?? []).map((payment, index) => <article className="payment-note" key={`${payment.status}-${index}`}><b>Payment {payment.status.replaceAll("_", " ")}</b><span>{payment.decision_reason ?? ""}</span></article>)}</section>
    <Link className="primary-button" href="/account">View your account <span>↗</span></Link>
  </main>;
}
