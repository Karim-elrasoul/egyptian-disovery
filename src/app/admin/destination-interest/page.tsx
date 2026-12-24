import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function DestinationInterestAdmin() {
  const s = await createClient();
  const { data: { user } } = await s.auth.getUser();
  if (!user) redirect("/admin");
  const [{ data: admin }, { data: assurance }] = await Promise.all([
    s.from("admin_identities").select("user_id").eq("user_id", user.id).eq("is_active", true).maybeSingle(),
    s.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  if (!admin || assurance?.currentLevel !== "aal2") redirect("/admin");

  const [destinations, trips] = await Promise.all([
    s.from("destinations").select("id,name_en,name_ar,slug").eq("is_published", true),
    s.from("trips").select("destination_id").eq("status", "published").gt("departure_at", new Date().toISOString()),
  ]);
  const rows = await Promise.all((destinations.data ?? []).map(async d => {
    const [count, latest] = await Promise.all([
      s.from("destination_interests").select("customer_id", { count: "exact", head: true }).eq("destination_id", d.id),
      s.from("destination_interests").select("created_at").eq("destination_id", d.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    return { ...d, count: count.count ?? 0, latest: latest.data?.created_at, error: Boolean(count.error || latest.error), scheduled: (trips.data ?? []).some(t => t.destination_id === d.id) };
  }));
  rows.sort((a, b) => b.count - a.count || (a.name_en ?? "").localeCompare(b.name_en ?? ""));
  const failed = Boolean(destinations.error || trips.error || rows.some(r => r.error));
  const date = new Intl.DateTimeFormat("en-EG", { dateStyle: "medium", timeZone: "Africa/Cairo" });
  return <main className="admin-content standalone-admin" dir="ltr">
    <div className="section-mark">TRIP PLANNING</div>
    <h1>Destination interest</h1>
    <p className="admin-form-intro">See where customers want to travel. Each signed-in customer can register interest once per destination without an upcoming published trip.</p>
    {failed && <p className="auth-error" role="alert">Some interest data could not be loaded. Please refresh before using these totals.</p>}
    <div className="interest-admin-list">
      {rows.map(d => <article className="interest-admin-card" key={d.id}>
        <div><h2>{d.name_en ?? d.name_ar ?? "Destination"}</h2><p>{d.name_ar}</p>
          <p>{d.scheduled ? "Upcoming trip scheduled" : "No upcoming trip"}{d.latest ? ` · Latest interest ${date.format(new Date(d.latest))}` : ""}</p></div>
        <div><strong>{d.error ? "—" : d.count}</strong><span> interested</span></div>
        {!d.scheduled && <Link className="primary-button" href={`/admin/trips/new?destination=${encodeURIComponent(d.id)}`}>Plan a trip ↗</Link>}
        <Link href={`/destinations/${d.slug}`}>View destination ↗</Link>
      </article>)}
      {!failed && !rows.length && <p>No published destinations yet.</p>}
    </div>
  </main>;
}
