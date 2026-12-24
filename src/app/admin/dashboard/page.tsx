import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AdminIcon } from "../admin-icon";

export const instant = false;

export default async function AdminDashboard() {
  const s = await createClient();
  const { data: { user } } = await s.auth.getUser();
  if (!user) redirect("/admin");
  const [{ data: admin }, { data: assurance }] = await Promise.all([
    s.from("admin_identities").select("display_name").eq("user_id", user.id).eq("is_active", true).maybeSingle(),
    s.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  if (!admin || assurance?.currentLevel !== "aal2") redirect("/admin");

  const now = new Date();
  const countBookings = (statuses: string[]) => s.from("bookings").select("id", { count: "exact", head: true }).in("status", statuses);
  const months = Array.from({ length: 6 }, (_, i) => {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + i, 1));
    const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 4 + i, 1));
    return { start: start.toISOString(), end: end.toISOString(), label: new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(start) };
  });
  const [trips, requests, payments, confirmed, awaiting, cancelled, rejected, completed, cancellationRequested, recent, monthly] = await Promise.all([
    s.from("trips").select("id", { count: "exact", head: true }).eq("status", "published"),
    countBookings(["requested", "under_review"]),
    s.from("payment_submissions").select("id", { count: "exact", head: true }).eq("status", "submitted"),
    countBookings(["confirmed"]), countBookings(["approved_awaiting_payment"]),
    countBookings(["cancelled"]), countBookings(["rejected"]),
    countBookings(["completed"]), countBookings(["cancellation_requested"]),
    s.from("bookings").select("id,reference,customer_id,status,created_at,trip_snapshot").order("created_at", { ascending: false }).limit(8),
    Promise.all(months.map(async m => {
      const [all, cancelled] = await Promise.all([
        s.from("bookings").select("id", { count: "exact", head: true }).gte("created_at", m.start).lt("created_at", m.end),
        s.from("bookings").select("id", { count: "exact", head: true }).eq("status", "cancelled").gte("created_at", m.start).lt("created_at", m.end),
      ]);
      return { ...m, total: all.count ?? 0, cancelled: cancelled.count ?? 0, error: Boolean(all.error || cancelled.error) };
    })),
  ]);
  const ids = [...new Set((recent.data ?? []).map(b => b.customer_id))];
  const profiles = ids.length ? await s.from("profiles").select("id,full_name").in("id", ids) : { data: [], error: null };
  const names = new Map((profiles.data ?? []).map(p => [p.id, p.full_name]));
  const metrics = [
    { label: "Requests to review", result: requests, href: "/admin/bookings", icon: "calendar", tone: "amber" },
    { label: "Payments to verify", result: payments, href: "/admin/bookings", icon: "wallet", tone: "violet" },
    { label: "Confirmed bookings", result: confirmed, href: "/admin/bookings/confirmed", icon: "clipboard", tone: "green" },
    { label: "Published trips", result: trips, href: "/admin/trips", icon: "mountain", tone: "blue" },
  ];
  const statuses = [
    { label: "Confirmed", result: confirmed, color: "#6847f5" },
    { label: "In review", result: requests, color: "#f18a3c" },
    { label: "Awaiting payment", result: awaiting, color: "#43a993" },
    { label: "Cancelled", result: cancelled, color: "#a9b4c6" },
    { label: "Rejected", result: rejected, color: "#d67883" },
    { label: "Completed", result: completed, color: "#668ed4" },
    { label: "Cancellation requested", result: cancellationRequested, color: "#d6aa60" },
  ];
  const total = statuses.reduce((sum, x) => sum + (x.result.count ?? 0), 0);
  let offset = 0;
  const segments = statuses.map(x => {
    const start = offset;
    offset += total ? (x.result.count ?? 0) / total * 100 : 0;
    return x.color + " " + start + "% " + offset + "%";
  }).join(",");
  const max = Math.max(1, ...monthly.map(m => m.total));
  const failed = [trips, requests, payments, confirmed, awaiting, cancelled, rejected, completed, cancellationRequested, recent, profiles].some(r => r.error) || monthly.some(m => m.error);
  const date = new Intl.DateTimeFormat("en-EG", { dateStyle: "medium", timeZone: "Africa/Cairo" });
  const statusLabel = (status: string) => ({ requested: "Requested", under_review: "In review", approved_awaiting_payment: "Awaiting payment", confirmed: "Confirmed", cancelled: "Cancelled", rejected: "Rejected" }[status] ?? status.replaceAll("_", " "));

  return <main className="agency-overview" dir="ltr">
    <header className="agency-overview-heading">
      <div><div className="agency-breadcrumb">Workspace <span>/</span> Overview</div><h1>Dashboard overview</h1><p>Monitor your trips and bookings in one place.</p></div>
      <Link className="agency-create" href="/admin/trips/new">+ Create trip</Link>
    </header>
    {failed && <p role="alert" className="agency-data-warning">Some dashboard data could not be loaded. Refresh to try again.</p>}
    <section className="agency-stat-grid" aria-label="Operational summary">
      {metrics.map(m => <Link className="agency-stat" href={m.href} key={m.label}>
        <div><span className={"agency-stat-icon " + m.tone}><AdminIcon name={m.icon}/></span><span className="agency-stat-arrow">↗</span></div>
        <p>{m.label}</p><strong>{m.result.error ? "—" : m.result.count ?? 0}</strong>
      </Link>)}
    </section>
    <div className="agency-charts">
      <section className="agency-panel">
        <div className="agency-panel-head"><div><h2>Booking activity</h2><p>Requests created over the last 6 months · UTC</p></div><span className="agency-period">6 months</span></div>
        <div className="agency-chart-key"><span><i style={{ background: "#6847f5" }}/> All requests</span><span><i style={{ background: "#f18a3c" }}/> Cancelled</span></div>
        <div className="agency-bar-chart" role="img" aria-label={monthly.map(m => m.label + ": " + m.total + " requests, " + m.cancelled + " cancelled").join("; ")}>
          {monthly.map(m => <div className="agency-bar-column" key={m.start} title={m.label + ": " + m.total + " requests, " + m.cancelled + " cancelled"}>
            <div className="agency-bar-pair"><i style={{ height: (m.total / max * 100) + "%" }}/><i style={{ height: (m.cancelled / max * 100) + "%" }}/></div><span>{m.label}</span>
          </div>)}
        </div>
      </section>
      <section className="agency-panel">
        <div className="agency-panel-head"><div><h2>Booking status</h2><p>Current booking distribution</p></div></div>
        <div className="agency-donut" style={{ background: total ? "conic-gradient(" + segments + ")" : "#e3e7ef" }}>
          <div><strong>{total}</strong><span>Bookings</span></div>
        </div>
        <div className="agency-donut-key">{statuses.map(x => <div key={x.label}><span><i style={{ background: x.color }}/>{x.label}</span><b>{x.result.error ? "—" : x.result.count ?? 0}</b></div>)}</div>
      </section>
    </div>
    <section className="agency-panel agency-recent">
      <div className="agency-panel-head"><div><h2>Recent bookings</h2><p>Latest customer requests and reservations</p></div><Link href="/admin/bookings" className="agency-text-link">View bookings ↗</Link></div>
      <div className="agency-table-wrap"><table><thead><tr><th>Customer</th><th>Trip</th><th>Reference</th><th>Received</th><th>Status</th></tr></thead>
        <tbody>{(recent.data ?? []).map(b => {
          const snapshot = b.trip_snapshot as { name_en?: string; name_ar?: string } | null;
          return <tr key={b.id}><td>{names.get(b.customer_id) ?? "Customer"}</td><td>{snapshot?.name_en ?? snapshot?.name_ar ?? "Trip"}</td><td><Link href="/admin/bookings">{b.reference}</Link></td><td>{date.format(new Date(b.created_at))}</td><td><span className={"agency-status status-" + b.status}>{statusLabel(b.status)}</span></td></tr>;
        })}</tbody></table></div>
      {!recent.error && !recent.data?.length && <p className="agency-empty">No bookings yet. New requests will appear here.</p>}
    </section>
    <section className="agency-quick-links" aria-label="Quick access">
      {[["Destination interest", "/admin/destinations#interest"], ["Customers", "/admin/customers"], ["Store orders", "/admin/store/orders"], ["Support", "/admin/support"]].map(([label, href]) => <Link href={href} key={href}>{label} <span>↗</span></Link>)}
    </section>
  </main>;
}
