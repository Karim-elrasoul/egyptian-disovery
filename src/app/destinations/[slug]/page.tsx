import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { createClient } from "@/lib/supabase/server";
import { DestinationInterest } from "@/components/destination-interest";

export const instant = false;

export default async function DestinationPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ lang?: string }>;
}) {
  const [{ slug }, { lang }] = await Promise.all([params, searchParams]);
  const ar = lang === "ar";
  const locale = ar ? "ar" : "en";
  const arrow = ar ? "↖" : "↗";

  let s;
  try {
    s = await createClient();
  } catch {
    return (
      <main className="trip-detail-page" dir={ar ? "rtl" : "ltr"} lang={locale}>
        <SiteHeader language={locale} showCart />
        <div className="catalog-main">
          <div className="trip-feed-state">
            {ar
              ? "الوجهات غير متصلة في هذه البيئة."
              : "Destination content is not connected in this environment."}
          </div>
        </div>
        <SiteFooter language={locale} />
      </main>
    );
  }

  const { data: d, error } = await s
    .from("destinations")
    .select(
      "id,slug,name_en,name_ar,governorate,city_or_area,story_en,story_ar,special_en,special_ar,practical_info_en,practical_info_ar,latitude,longitude"
    )
    .eq("slug", slug)
    .eq("is_published", true)
    .maybeSingle();

  if (error || !d) notFound();

  const { data: trips, error: tripsError } = await s
    .from("trips")
    .select("slug,name_en,name_ar,departure_at,price_piasters")
    .eq("destination_id", d.id)
    .eq("status", "published")
    .gte("departure_at", new Date().toISOString())
    .order("departure_at");

  const name = ar ? d.name_ar ?? d.name_en : d.name_en ?? d.name_ar;
  const { data: auth } = await s.auth.getUser();
  const { data: interest } = auth.user && !tripsError && !trips?.length
    ? await s.from("destination_interests").select("destination_id").eq("destination_id", d.id).eq("customer_id", auth.user.id).maybeSingle()
    : { data: null };

  return (
    <main className="trip-detail-page" dir={ar ? "rtl" : "ltr"} lang={locale}>
      <SiteHeader language={locale} showCart />
      <article className="trip-detail">
        <div className="section-mark">
          {ar ? "وجهة مصرية" : "AN EGYPTIAN DESTINATION"}
        </div>
        <div className="trip-detail-place">
          {d.governorate} · {d.city_or_area}
        </div>
        <h1>{name}</h1>
        <p className="trip-detail-story">
          {ar ? d.story_ar ?? d.story_en : d.story_en ?? d.story_ar}
        </p>

        {(d.special_en || d.special_ar) && (
          <section className="trip-detail-section">
            <h2>{ar ? "ما يميز المكان" : "What makes this place special"}</h2>
            <p>
              {ar ? d.special_ar ?? d.special_en : d.special_en ?? d.special_ar}
            </p>
          </section>
        )}

        {(d.practical_info_en || d.practical_info_ar) && (
          <section className="trip-detail-section">
            <h2>{ar ? "معلومات للزوار" : "Visitor information"}</h2>
            <p>
              {ar
                ? d.practical_info_ar ?? d.practical_info_en
                : d.practical_info_en ?? d.practical_info_ar}
            </p>
          </section>
        )}

        {d.latitude !== null && d.longitude !== null && (
          <div className="map-placeholder">
            <div className="section-mark">
              {ar ? "إحداثيات الموقع" : "LOCATION COORDINATES"}
            </div>
            <p dir="ltr">
              {d.latitude}, {d.longitude}
            </p>
          </div>
        )}

        <section className="trip-detail-section">
          <h2>{ar ? "رحلات مرتبطة" : "Upcoming trips here"}</h2>
          {trips?.length ? (
            <ul className="related-trips">
              {trips.map((t) => (
                <li key={t.slug}>
                  <Link href={`/trips/${t.slug}?lang=${locale}`}>
                    {ar ? t.name_ar ?? t.name_en : t.name_en ?? t.name_ar}
                  </Link>
                </li>
              ))}
            </ul>
          ) : tripsError ? (
            <p>{ar ? "تعذر تحميل الرحلات الآن." : "Upcoming trips could not be loaded right now."}</p>
          ) : (
            <p>
              {ar
                ? "لا توجد رحلات منشورة لهذه الوجهة حالياً."
                : "No published trips are scheduled for this destination yet."}
            </p>
          )}
        </section>

        {!tripsError && !trips?.length && <DestinationInterest key={d.id} destinationId={d.id} initialInterested={Boolean(interest)} signedIn={Boolean(auth.user)} ar={ar}/>}

        <Link href={`/trips?lang=${locale}`} className="primary-button">
          {ar ? "كل الرحلات" : "Browse all trips"}
          <span aria-hidden="true">{arrow}</span>
        </Link>
      </article>
      <SiteFooter language={locale} />
    </main>
  );
}
