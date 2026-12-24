import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function DestinationsAdmin() {
  const s = await createClient();
  const { data: { user } } = await s.auth.getUser();
  if (!user) redirect("/admin");
  const [{ data: role }, { data: aal }] = await Promise.all([
    s.from("admin_identities").select("user_id").eq("user_id", user.id).eq("is_active", true).maybeSingle(),
    s.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  if (!role || aal?.currentLevel !== "aal2") redirect("/admin");

  const [destinations, trips] = await Promise.all([
    s.from("destinations").select("id,slug,name_en,name_ar,governorate,city_or_area,is_published").order("created_at", { ascending: false }),
    s.from("trips").select("destination_id").eq("status", "published").gte("departure_at", new Date().toISOString()),
  ]);
  const scheduled = new Set((trips.data ?? []).map(t => t.destination_id));
  const rows = await Promise.all((destinations.data ?? []).map(async d => {
    const [count, latest] = await Promise.all([
      s.from("destination_interests").select("customer_id", { count: "exact", head: true }).eq("destination_id", d.id),
      s.from("destination_interests").select("created_at").eq("destination_id", d.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    return { ...d, count: count.count, latest: latest.data?.created_at, failed: Boolean(count.error || latest.error), scheduled: scheduled.has(d.id) };
  }));
  rows.sort((a, b) => Number(b.is_published) - Number(a.is_published) || (b.count ?? 0) - (a.count ?? 0));
  const date = new Intl.DateTimeFormat("en-EG", { dateStyle: "medium", timeZone: "Africa/Cairo" });
  return <main className="admin-content standalone-admin">
    <header className="admin-top">
      <div><Link className="auth-back" href="/admin/dashboard">← Dashboard</Link><div className="section-mark">DESTINATION CONTENT</div><h1>Places in Egypt</h1></div>
      <Link className="primary-button" href="/admin/destinations/new">Add a destination <span>↗</span></Link>
    </header>
    {destinations.error && <p className="auth-error" role="alert">Could not load destinations.</p>}
    {(trips.error || rows.some(d => d.failed)) && <p className="auth-error" role="alert">Some trip or interest information could not be loaded. Please refresh.</p>}
    <section id="interest" className="admin-panel" aria-label="Destinations and customer interest">
      <div className="section-mark">DESTINATION MANAGEMENT</div>
      <h2>Destinations &amp; customer interest</h2>
      <p className="admin-form-intro">Interest counts show how many customers want to visit each place. Use them to plan new trips.</p>
      <div className="interest-admin-list">
        {rows.map(d => <article className="interest-admin-card" key={d.id}>
          <div><h3>{d.name_en ?? d.name_ar ?? d.slug}</h3>
            <p>{d.governorate ?? "Location not set"} · {d.city_or_area ?? ""}</p>
            <p>{d.is_published ? "Published" : "Draft"} · {trips.error ? "Trip status unavailable" : d.scheduled ? "Upcoming trip scheduled" : "No upcoming trip"}</p>
            {d.latest && <p>Latest interest {date.format(new Date(d.latest))}</p>}
          </div>
          <div><strong>{d.failed ? "—" : d.count ?? 0}</strong><span> interested</span></div>
          <div className="admin-row-actions">
            <Link href={`/admin/destinations/${d.id}`}>Edit</Link>
            {d.is_published && !d.scheduled && !trips.error && <Link className="primary-button" href={`/admin/trips/new?destination=${encodeURIComponent(d.id)}`}>Plan a trip ↗</Link>}
          </div>
        </article>)}
        {!rows.length && !destinations.error && <p className="empty-account">No destinations yet. Add agency-verified places before publishing trips.</p>}
      </div>
    </section>
  </main>;
}
