import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AnnouncementComposer } from "./announcement-composer";

export const instant = false;

export default async function AdminCustomers() {
  const s = await createClient();
  const { data: auth } = await s.auth.getUser();
  if (!auth.user) redirect("/admin");
  const [{ data: role }, { data: assurance }] = await Promise.all([
    s.from("admin_identities").select("user_id").eq("user_id", auth.user.id).eq("is_active", true).maybeSingle(),
    s.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  if (!role || assurance?.currentLevel !== "aal2") redirect("/admin");

  const [{ data: customers, error }, { data: bookings }, { data: orders }, {data:deletionRequests}] = await Promise.all([
    s.from("profiles").select("id,full_name,email,phone,preferred_language,created_at").order("created_at", { ascending: false }).limit(500),
    s.from("bookings").select("id,customer_id,reference,status,trip_id,trip_snapshot,customer_hidden_at,created_at"),
    s.from("store_orders").select("customer_id,status"),
    s.from("account_deletion_requests").select("customer_id,reason,requested_at,resolved_at"),
  ]);
  const tripIds = [...new Set((bookings ?? []).map(booking => booking.trip_id))];
  const { data: trips } = tripIds.length
    ? await s.from("trips").select("id,status,name_en,name_ar,slug").in("id", tripIds)
    : { data: [] };
  const tripMap = new Map((trips ?? []).map(trip => [trip.id, trip]));
  const count = (rows: { customer_id: string }[] | null, id: string) => rows?.filter(row => row.customer_id === id).length ?? 0;

  return <main className="admin-content standalone-admin">
    <Link className="auth-back" href="/admin/dashboard">← Dashboard</Link>
    <header className="admin-top"><div><div className="section-mark">CUSTOMER OPERATIONS</div><h1>Manage customers</h1><p>Customer contact details and their trip and store activity.</p></div></header>
    {error && <p className="auth-error">Could not load customer accounts. Check admin access and profile policies.</p>}
    {(deletionRequests??[]).filter(request=>!request.resolved_at).length>0&&<section className="admin-panel"><div className="section-mark">ACCOUNT DELETION REQUESTS</div><p>These customers requested account deletion. Review active trip reservations and store orders before completing deletion.</p>{(deletionRequests??[]).filter(request=>!request.resolved_at).map(request=><article className="booking-admin-card" key={request.customer_id}><h2>{(customers??[]).find(c=>c.id===request.customer_id)?.full_name??"Customer"}</h2><p>{(customers??[]).find(c=>c.id===request.customer_id)?.email??""} · Requested {new Intl.DateTimeFormat("en-EG",{dateStyle:"medium",timeZone:"Africa/Cairo"}).format(new Date(request.requested_at))}</p>{request.reason&&<p>{request.reason}</p>}<Link className="auth-link" href={`/admin/bookings/confirmed?customer=${request.customer_id}`}>Review active reservations ↗</Link></article>)}</section>}
    <AnnouncementComposer customers={(customers ?? []).map(customer => ({ id: customer.id, full_name: customer.full_name, email: customer.email }))} trips={(trips ?? []).map(trip => ({ id: trip.id, name_en: trip.name_en, name_ar: trip.name_ar, slug: trip.slug }))} />
    <section className="admin-panel"><div className="admin-list">{(customers ?? []).map(customer => <article className="booking-admin-card" key={customer.id}>
      <div className="booking-admin-heading"><div><h2>{customer.full_name || "Unnamed customer"}</h2><span>{customer.email || "No email"}</span></div><b>{new Intl.DateTimeFormat("en-EG", { dateStyle: "medium", timeZone: "Africa/Cairo" }).format(new Date(customer.created_at))}</b></div>
      <div className="booking-admin-meta"><span>{customer.phone || "No phone"}</span><span>{customer.preferred_language === "ar" ? "Arabic" : "English"}</span><span>{(() => { const n = count(bookings, customer.id); return `${n} trip ${n === 1 ? "reservation" : "reservations"}`; })()}</span><span>{(() => { const n = count(orders, customer.id); return `${n} store ${n === 1 ? "order" : "orders"}`; })()}</span></div>
      {(bookings ?? []).some(booking => booking.customer_id === customer.id) && <details className="admin-customer-bookings"><summary>Trip reservation details</summary><div className="admin-customer-booking-list">{(bookings ?? []).filter(booking => booking.customer_id === customer.id).map(booking => {
        const trip = tripMap.get(booking.trip_id);
        const snapshot = booking.trip_snapshot as { name_en?: string; name_ar?: string };
        return <div className="admin-customer-booking-row" key={booking.id}>
          <div><b>{trip?.name_en ?? trip?.name_ar ?? snapshot.name_en ?? snapshot.name_ar ?? "Trip"}</b><span>{booking.reference} · Booking {booking.status.replaceAll("_", " ")} · Trip {trip?.status?.replaceAll("_", " ") ?? "unavailable"}{booking.customer_hidden_at ? " · Removed from customer account" : ""}</span></div>
        </div>;
      })}</div></details>}
      <Link className="auth-link" href={`/admin/bookings/confirmed?customer=${customer.id}`}>View confirmed reservations ↗</Link>
    </article>)}{(!customers || customers.length === 0) && !error && <p className="empty-account">No customer accounts yet.</p>}</div></section>
  </main>;
}
