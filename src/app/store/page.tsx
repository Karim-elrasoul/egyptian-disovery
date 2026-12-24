import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { createClient } from "@/lib/supabase/server";
import { AddToCart } from "./add-to-cart";

export const instant = false;

export default async function StorePage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const { lang } = await searchParams;
  const ar = lang === "ar";
  const locale = ar ? "ar" : "en";
  const arrow = ar ? "↖" : "↗";

  let products: {
    id: string;
    slug: string;
    name_en: string;
    name_ar: string;
    description_en: string;
    description_ar: string;
    category: string | null;
    image_url: string | null;
  }[] = [];
  let variants: {
    id: string;
    product_id: string;
    label_en: string;
    label_ar: string;
    price_piasters: string | number;
    available: boolean;
  }[] = [];
  let unavailable = false;
  let reviews: { product_id: string; rating: number }[] = [];
  const photosByProduct: Record<string, string[]> = {};

  try {
    const s = await createClient();
    const result = await s
      .from("store_products")
      .select(
        "id,slug,name_en,name_ar,description_en,description_ar,category,image_url"
      )
      .eq("status", "published")
      .order("created_at", { ascending: false });
    if (result.error) throw result.error;
    products = result.data ?? [];
    const ids = products.map((p) => p.id);
    if (ids.length) {
      const [optionResult, availabilityResult] = await Promise.all([
        s
          .from("store_variants")
          .select("id,product_id,label_en,label_ar,price_piasters")
          .eq("is_active", true)
          .in("product_id", ids),
        s
          .from("store_variant_availability")
          .select("variant_id,is_available")
          .in("product_id", ids),
      ]);
      if (optionResult.error) throw optionResult.error;
      variants = (optionResult.data ?? []).map((v) => ({
        ...v,
        available: (availabilityResult.data ?? []).some(
          (a) => a.variant_id === v.id && a.is_available
        ),
      }));
      try {
        const reviewResult = await s
          .from("store_product_reviews")
          .select("product_id,rating")
          .eq("status", "approved")
          .in("product_id", ids);
        reviews = reviewResult.data ?? [];
      } catch {
        reviews = [];
      }
      const { data: photos } = await s
        .from("store_product_media")
        .select("product_id,storage_path,sort_order")
        .in("product_id", ids)
        .order("sort_order");
      for (const photo of photos ?? []) {
        const current = photosByProduct[photo.product_id] ?? [];
        current.push(s.storage.from("adventure-media").getPublicUrl(photo.storage_path).data.publicUrl);
        photosByProduct[photo.product_id] = current;
      }
    }
  } catch {
    unavailable = true;
  }

  const money = (amount: string | number) => {
    const value = BigInt(String(amount));
    return `${new Intl.NumberFormat(ar ? "ar-EG-u-nu-latn" : "en-EG").format(value / 100n)}.${String(value % 100n).padStart(2, "0")} ${ar ? "ج.م" : "EGP"}`;
  };

  return (
    <main className="catalog-page" dir={ar ? "rtl" : "ltr"} lang={locale}>
      <SiteHeader language={locale} showCart />
      <div className="catalog-main">
        <section className="catalog-intro">
          <div className="section-mark">
            {ar ? "معدات للرحلة القادمة" : "GEAR FOR THE NEXT JOURNEY"}
          </div>
          <h1>{ar ? "جهّز نفسك للخارج." : "Get ready to go outside."}</h1>
          <p>
            {ar
              ? "معدات استكشاف ومستلزمات عملية مختارة بعناية لرحلات الصحراء والجبال."
              : "Practical, field-tested outdoor essentials selected for desert camps, mountain trails, and coastal days."}
          </p>
        </section>

        {unavailable ? (
          <div className="trip-feed-state">
            {ar
              ? "المتجر غير متصل حالياً. تحقق من إعداد قاعدة البيانات وحاول مرة أخرى."
              : "The store is unavailable right now. Check the database setup and try again."}
          </div>
        ) : products.length === 0 ? (
          <div className="trip-feed-state">
            <p>
              {ar
                ? "نجهّز حالياً تشكيلة المتجر الجديدة للموسم القادم. تواصل معنا عبر ماسنجر لأي استفسار عن المعدات."
                : "Our next batch of outdoor gear is being stocked for the upcoming season. Message us on Messenger if you need packing advice."}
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
              <Link
                className="secondary-button"
                href={`/store/cart?lang=${locale}`}
              >
                {ar ? "عرض السلة" : "View cart"}
              </Link>
            </div>
          </div>
        ) : (
          <section className="store-grid">
            {products.map((p) => {
              const options = variants.filter((v) => v.product_id === p.id);
              const productReviews = reviews.filter(
                (r) => r.product_id === p.id
              );
              const average = productReviews.length
                ? productReviews.reduce((total, r) => total + r.rating, 0) /
                  productReviews.length
                : null;
              const starting = options.reduce<bigint | null>((lowest, v) => {
                const price = BigInt(String(v.price_piasters));
                return lowest === null || price < lowest ? price : lowest;
              }, null);
              const productPhotos = photosByProduct[p.id] ?? [];
              const rawHero = productPhotos[0] ?? p.image_url;
              const heroImage =
                rawHero && !rawHero.includes("example.com") ? rawHero : null;
              return (
                <article className="store-product-card" key={p.id}>
                  <Link
                    className="store-product-link"
                    href={`/store/${encodeURIComponent(p.slug)}?lang=${locale}`}
                    aria-label={`${ar ? "عرض تفاصيل" : "View details for"} ${ar ? p.name_ar : p.name_en}`}
                  >
                  <div
                    className="store-product-art"
                    style={
                      heroImage
                        ? {
                            backgroundImage: `linear-gradient(180deg, rgba(20,16,12,0.18), rgba(20,16,12,0.35)),url(${JSON.stringify(heroImage)})`,
                          }
                        : {
                            backgroundImage:
                              "linear-gradient(135deg, #c98a5b 0%, #7c4a36 55%, #30221a 100%)",
                          }
                    }
                  >
                    <span>
                      {p.category ?? (ar ? "معدات خارجية" : "OUTDOOR GEAR")}
                    </span>
                  </div>
                  </Link>
                  <div className="store-product-copy">
                    <h2><Link href={`/store/${encodeURIComponent(p.slug)}?lang=${locale}`}>{ar ? p.name_ar : p.name_en}</Link></h2>
                    <Link className="store-product-details" href={`/store/${encodeURIComponent(p.slug)}?lang=${locale}`}>
                      {ar ? "اكتشف المنتج" : "Explore product"} <span aria-hidden="true">{arrow}</span>
                    </Link>
                    <p>{ar ? p.description_ar : p.description_en}</p>
                    {average !== null && (
                      <p
                        className="product-rating"
                        aria-label={`${average.toFixed(1)} out of 5, ${productReviews.length} verified reviews`}
                      >
                        ★ {average.toFixed(1)} · {productReviews.length}{" "}
                        {ar ? "تقييم موثّق" : "verified reviews"}
                      </p>
                    )}
                    {starting !== null && (
                      <b>
                        {ar ? "ابتداءً من " : "From "}
                        {money(starting.toString())}
                      </b>
                    )}
                    <AddToCart
                      variants={options.map((v) => ({
                        id: v.id,
                        label_en: v.label_en,
                        label_ar: v.label_ar,
                        available: v.available,
                      }))}
                      ar={ar}
                    />
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </div>
      <SiteFooter language={locale} />
    </main>
  );
}
