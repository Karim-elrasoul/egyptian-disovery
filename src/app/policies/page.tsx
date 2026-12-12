import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

type PolicyRow = {
  slug: string;
  title_en: string;
  title_ar: string;
  version: string;
};

const fallbackPolicies: PolicyRow[] = [
  {
    slug: "privacy-policy",
    title_en: "Privacy Policy",
    title_ar: "سياسة الخصوصية",
    version: "1.0",
  },
  {
    slug: "terms-and-conditions",
    title_en: "Terms & Conditions",
    title_ar: "الشروط والأحكام",
    version: "1.0",
  },
  {
    slug: "store-returns",
    title_en: "Store Returns & Exchanges",
    title_ar: "سياسة الاسترجاع والاستبدال",
    version: "1.0",
  },
];

export default async function PoliciesPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const { lang } = await searchParams;
  const ar = lang === "ar";
  const locale = ar ? "ar" : "en";
  const arrow = ar ? "↖" : "↗";

  let pages: PolicyRow[] = [];
  let unavailable = false;

  try {
    const s = await createClient();
    const { data } = await s
      .from("legal_policies")
      .select("slug,title_en,title_ar,version,updated_at")
      .eq("is_published", true)
      .order("slug");
    pages = (data ?? []) as PolicyRow[];
  } catch {
    unavailable = true;
  }

  const displayPages = pages.length > 0 ? pages : fallbackPolicies;

  return (
    <main className="catalog-page" dir={ar ? "rtl" : "ltr"} lang={locale}>
      <SiteHeader language={locale} showCart />
      <div className="catalog-main">
        <section className="catalog-intro">
          <div className="section-mark">
            {ar ? "معلومات قانونية وخصوصية" : "LEGAL & PRIVACY INFORMATION"}
          </div>
          <h1>{ar ? "السياسات والشروط." : "Policies and terms."}</h1>
          <p>
            {ar
              ? "إرشادات الحجز، الخصوصية، وسياسات المتجر الخاصة برحلات Egyptian Discovery."
              : "Booking guidelines, privacy practices, and outdoor store policies for Egyptian Discovery."}
          </p>
        </section>

        {unavailable ? (
          <div className="trip-feed-state">
            {ar
              ? "السياسات غير متاحة حالياً."
              : "Policies are unavailable in this environment."}
          </div>
        ) : (
          <div className="admin-list">
            {displayPages.map((p) => (
              <Link
                className="admin-list-row policy-list-row"
                href={`/policies/${p.slug}?lang=${locale}`}
                key={p.slug}
              >
                <b>{ar ? p.title_ar ?? p.title_en : p.title_en ?? p.title_ar}</b>
                <span>
                  {ar ? "الإصدار" : "Version"} {p.version} {arrow}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
      <SiteFooter language={locale} />
    </main>
  );
}
