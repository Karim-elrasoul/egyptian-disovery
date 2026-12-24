import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function DestinationsPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const { lang } = await searchParams;
  const ar = lang === "ar";
  const locale = ar ? "ar" : "en";
  const arrow = ar ? "↖" : "↗";

  let places: {
    id: string;
    slug: string;
    name_en: string | null;
    name_ar: string | null;
    governorate: string | null;
    city_or_area: string | null;
    story_en: string | null;
    story_ar: string | null;
  }[] = [];
  let error = false;
  let scheduled: Set<string> | null = null;

  try {
    const s = await createClient();
    const q = await s
      .from("destinations")
      .select(
        "id,slug,name_en,name_ar,governorate,city_or_area,story_en,story_ar"
      )
      .eq("is_published", true)
      .order("name_en");
    if (q.error) error = true;
    else places = q.data ?? [];
    const upcoming = await s.from("trips").select("destination_id").eq("status", "published").gte("departure_at", new Date().toISOString());
    if (!upcoming.error) scheduled = new Set((upcoming.data ?? []).flatMap(t => t.destination_id ? [t.destination_id] : []));
  } catch {
    error = true;
  }

  return (
    <main className="catalog-page" dir={ar ? "rtl" : "ltr"} lang={locale}>
      <SiteHeader language={locale} showCart />
      <div className="catalog-main">
        <section className="catalog-intro">
          <div className="section-mark">
            {ar ? "أماكن تستحق الاكتشاف" : "PLACES WORTH FINDING"}
          </div>
          <h1>{ar ? "مصر من زاوية أخرى." : "Egypt, from another angle."}</h1>
          <p>
            {ar
              ? "وجهات وتجارب محلية مختارة من الصحراء الغربية إلى جبال سيناء وسواحل البحر الأحمر."
              : "Curated regions and local experiences from the Western Desert and Sinai peaks to the Red Sea."}
          </p>
        </section>

        {error ? (
          <div className="trip-feed-state">
            {ar
              ? "الوجهات غير متاحة حالياً."
              : "Destinations are unavailable in this environment."}
          </div>
        ) : places.length === 0 ? (
          <div className="trip-feed-state">
            <p>
              {ar
                ? "نجهّز حالياً أدلة الوجهات القادمة. تصفّح الرحلات أو تواصل معنا عبر ماسنجر."
                : "Our destination guides are being prepared for the new season. Browse upcoming journeys or message us on Messenger."}
            </p>
            <div className="trip-feed-empty-actions">
              <Link
                className="primary-button"
                style={{ marginTop: 0 }}
                href={`/trips?lang=${locale}`}
              >
                {ar ? "استكشف الرحلات" : "Explore journeys"}
                <span aria-hidden="true">{arrow}</span>
              </Link>
              <a
                className="secondary-button"
                href="https://m.me/egyptiandiscovery"
                target="_blank"
                rel="noreferrer"
              >
                {ar ? "تواصل عبر ماسنجر" : "Message on Messenger"}
              </a>
            </div>
          </div>
        ) : (
          <div className="destination-grid">
            {places.map((p) => (
              <Link
                className="destination-card"
                href={`/destinations/${p.slug}?lang=${locale}`}
                key={p.id}
              >
                <div className="trip-card-art">
                  <span>{p.governorate ?? "EGYPT"}</span>
                  <i>✦</i>
                </div>
                <div className="trip-card-copy">
                  <div className="trip-card-place">
                    {p.city_or_area ?? p.governorate}
                  </div>
                  <h2>{ar ? p.name_ar ?? p.name_en : p.name_en ?? p.name_ar}</h2>
                  <p>
                    {(ar ? p.story_ar ?? p.story_en : p.story_en ?? p.story_ar) ??
                      ""}
                  </p>
                  {scheduled && !scheduled.has(p.id) && <p className="destination-interest-label">{ar ? "لا توجد رحلة قادمة · سجّل اهتمامك" : "No upcoming trip · Register interest"}</p>}
                  <span className="text-link">
                    {ar ? "اكتشف المكان" : "Discover this place"} {arrow}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
      <SiteFooter language={locale} />
    </main>
  );
}
