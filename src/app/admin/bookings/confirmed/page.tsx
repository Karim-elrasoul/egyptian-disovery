import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { LiveReservationsRefresh } from "./live-refresh";

export const instant = false;

export default async function ConfirmedReservations({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const { customer: customerId } = await searchParams;
  const s = await createClient();
  const { data: auth } = await s.auth.getUser();
  if (!auth.user) redirect("/admin");
  const [{ data: role }, { data: assurance }] = await Promise.all([
    s.from("admin_identities").select("user_id").eq("user_id", auth.user.id).eq("is_active", true).maybeSingle(),
    s.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  if (!role || assurance?.currentLevel !== "aal2") redirect("/admin");
  let bookingQuery = s.from("bookings").select("id,reference,customer_id,trip_id,participant_count,payable_total_piasters,created_at,trip_snapshot").eq("status", "confirmed").order("created_at", { ascending: false }).limit(500);
  if (customerId) bookingQuery = bookingQuery.eq("customer_id", customerId);
  const { data: reservations, error } = await bookingQuery;
  const customerIds = [...new Set((reservations ?? []).map(row => row.customer_id))];
  const bookingIds = (reservations ?? []).map(row => row.id);
  const [{ data: customers }, { data: participants }, { data: attendance }] = await Promise.all([
    customerIds.length ? s.from("profiles").select("id,full_name,email,phone").in("id", customerIds) : Promise.resolve({ data: [] }),
    bookingIds.length ? s.from("booking_participants").select("id,booking_id,full_name,phone,nationality,age,gender,cancelled_at").in("booking_id", bookingIds) : Promise.resolve({ data: [] }),
    bookingIds.length ? s.from("trip_attendance").select("participant_id,status").in("booking_id", bookingIds) : Promise.resolve({ data: [] }),
  ]);
  const money = (value: string | number) => { const n = BigInt(String(value)); return `${n / 100n}.${String(n % 100n).padStart(2, "0")} EGP`; };
  return <main className="admin-content standalone-admin">
    <Link className="auth-back" href={customerId ? "/admin/customers" : "/admin/dashboard"}>← {customerId ? "Customers" : "Dashboard"}</Link>
    <header className="admin-top"><div><div className="section-mark">TRIP OPERATIONS · LIVE RESERVATIONS</div><h1>Confirmed reservations</h1><p>Current confirmed bookings, guest lists and attendance.</p><LiveReservationsRefresh/></div><Link className="secondary-button" href="/admin/bookings">Review requests and payments</Link></header>
    {error && <p className="auth-error">Reservation data could not be loaded.</p>}
    <section className="admin-panel"><div className="admin-list">{(reservations ?? []).map(booking => {
      const trip = booking.trip_snapshot as { name_en?: string; name_ar?: string; departure_at?: string };
      const customer = customers?.find(row => row.id === booking.customer_id);
      const guests = (participants ?? []).filter(person => person.booking_id === booking.id && !person.cancelled_at);
      return <article className="booking-admin-card" key={booking.id}>
        <div className="booking-admin-heading"><div><h2>{trip.name_en ?? trip.name_ar ?? "Trip"}</h2><span>{booking.reference}</span></div><b>{money(booking.payable_total_piasters)}</b></div>
        <div className="booking-admin-meta"><span>{customer?.full_name ?? "Customer"}</span><span>{customer?.phone ?? customer?.email ?? guests.find(guest => guest.phone)?.phone ?? "No phone or email on the account"}</span><span>{guests.length} / {booking.participant_count} active guests</span><span>{trip.departure_at ? new Intl.DateTimeFormat("en-EG", { dateStyle: "medium", timeZone: "Africa/Cairo" }).format(new Date(trip.departure_at)) : "Departure date not available"}</span></div>
        <details className="participant-review"><summary>Guest list and attendance</summary>{guests.map(guest => <div className="participant-review-row" key={guest.id}><b>{guest.full_name}</b><span>{guest.phone} · {guest.nationality} · {guest.age} · {guest.gender?.replaceAll("_", " ")}</span><span>Attendance: {attendance?.find(row => row.participant_id === guest.id)?.status ?? "Not recorded"}</span></div>)}</details>
      </article>;
    })}{(!reservations || reservations.length === 0) && !error && <p className="empty-account">No confirmed reservations{customerId ? " for this customer" : ""} yet.</p>}</div></section>
  </main>;
}
