import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { TripFeed } from "@/components/trip-feed";

export default async function TripsPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const { lang } = await searchParams;
  const ar = lang === "ar";
  const locale = ar ? "ar" : "en";

  return (
    <main className="catalog-page" dir={ar ? "rtl" : "ltr"} lang={locale}>
      <SiteHeader language={locale} showCart />
      <div className="catalog-main">
        <section className="catalog-intro">
          <div className="section-mark">
            {ar ? "اكتشف مصر بطريقتك" : "DISCOVER EGYPT AT YOUR PACE"}
          </div>
          <h1>
            {ar ? "رحلات تتجاوز المألوف." : "Journeys beyond the familiar."}
          </h1>
          <p>
            {ar
              ? "اختر وجهتك، نوع التجربة، موعدها ومستوى التحدي."
              : "Filter by destination, experience style, travel dates, budget, and difficulty level."}
          </p>
        </section>
        <TripFeed language={locale} filters />
      </div>
      <SiteFooter language={locale} />
    </main>
  );
}
