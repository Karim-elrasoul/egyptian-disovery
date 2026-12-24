import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { createClient } from "@/lib/supabase/server";
import { AddToCart } from "../add-to-cart";

export const instant = false;

type Product = {
  id: string;
  slug: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  category: string | null;
  brand: string | null;
  image_url: string | null;
};

export default async function StoreProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ lang?: string }>;
}) {
  const [{ slug }, { lang }] = await Promise.all([params, searchParams]);
  const ar = lang === "ar";
  const locale = ar ? "ar" : "en";
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("store_products")
    .select("id,slug,name_en,name_ar,description_en,description_ar,category,brand,image_url")
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle();

  if (error || !data) notFound();
  const product = data as Product;
  const [{ data: variantRows }, { data: availabilityRows }, { data: reviewRows }] = await Promise.all([
    supabase
      .from("store_variants")
      .select("id,product_id,label_en,label_ar,price_piasters")
      .eq("is_active", true)
      .eq("product_id", product.id),
    supabase
      .from("store_variant_availability")
      .select("variant_id,is_available")
      .eq("product_id", product.id),
    supabase
      .from("store_product_reviews")
      .select("rating,title,body,created_at")
      .eq("product_id", product.id)
      .eq("status", "approved")
      .order("created_at", { ascending: false }),
  ]);
  const { data: mediaRows } = await supabase
    .from("store_product_media")
    .select("id,storage_path,alt_en,alt_ar,sort_order")
    .eq("product_id", product.id)
    .order("sort_order");
  const gallery = (mediaRows ?? []).map((photo) => ({
    ...photo,
    url: supabase.storage.from("adventure-media").getPublicUrl(photo.storage_path).data.publicUrl,
  }));
  const variants = (variantRows ?? []).map((variant) => ({
    ...variant,
    available: (availabilityRows ?? []).some(
      (availability) => availability.variant_id === variant.id && availability.is_available,
    ),
  }));
  const reviews = reviewRows ?? [];
  const average = reviews.length
    ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length
    : null;
  const prices = variants.map((variant) => BigInt(String(variant.price_piasters)));
  const lowest = prices.length ? prices.reduce((a, b) => (a < b ? a : b)) : null;
  const money = (amount: bigint) =>
    `${new Intl.NumberFormat(ar ? "ar-EG-u-nu-latn" : "en-EG").format(amount / 100n)}.${String(amount % 100n).padStart(2, "0")} ${ar ? "ج.م" : "EGP"}`;
  const title = ar ? product.name_ar : product.name_en;
  const description = ar ? product.description_ar : product.description_en;

  return (
    <main className="catalog-page store-product-page" dir={ar ? "rtl" : "ltr"} lang={locale}>
      <SiteHeader language={locale} showCart />
      <div className="store-product-detail">
        <Link className="store-product-back" href={`/store?lang=${locale}`}>
          <span aria-hidden="true">{ar ? "↗" : "←"}</span> {ar ? "العودة إلى المتجر" : "Back to the store"}
        </Link>
        <section className="store-product-detail-grid">
          <div
            className="store-product-detail-art"
            role="img"
            aria-label={title}
            style={(gallery[0]?.url ?? product.image_url) ? { backgroundImage: `url(${JSON.stringify(gallery[0]?.url ?? product.image_url)})` } : undefined}
          >
            {product.category && <span>{product.category}</span>}
          </div>
          <div className="store-product-detail-copy">
            <div className="section-mark">{product.brand || product.category || (ar ? "اختيار ميداني" : "FIELD SELECTED")}</div>
            <h1>{title}</h1>
            {average !== null && (
              <p className="product-rating">★ {average.toFixed(1)} · {reviews.length} {ar ? "تقييم موثّق" : "verified reviews"}</p>
            )}
            <p className="store-product-detail-description">
              {description || (ar ? "تواصل معنا لمعرفة المزيد عن هذا المنتج." : "Contact us to learn more about this product.")}
            </p>
            {lowest !== null && <p className="store-product-detail-price">{ar ? "ابتداءً من " : "From "}{money(lowest)}</p>}
            {variants.length ? (
              <AddToCart
                variants={variants.map((variant) => ({
                  id: variant.id,
                  label_en: variant.label_en,
                  label_ar: variant.label_ar,
                  available: variant.available,
                }))}
                ar={ar}
              />
            ) : (
              <p className="trip-feed-state">{ar ? "هذا المنتج غير متاح للطلب حالياً." : "This product is not available to order right now."}</p>
            )}
          </div>
        </section>

        {gallery.length > 1 && (
          <section className="store-product-gallery" aria-label={ar ? "صور المنتج" : "Product photos"}>
            {gallery.slice(1).map((photo) => (
              <div className="store-product-gallery-image" key={photo.id}>
                <Image src={photo.url} alt={(ar ? photo.alt_ar ?? photo.alt_en : photo.alt_en ?? photo.alt_ar) ?? title} width={700} height={520} unoptimized />
              </div>
            ))}
          </section>
        )}

        {reviews.length > 0 && (
          <section className="store-product-reviews">
            <div className="section-mark">{ar ? "من مجتمعنا" : "FROM OUR COMMUNITY"}</div>
            <h2>{ar ? "تجارب المشترين" : "Buyer experiences"}</h2>
            <div className="store-review-grid">
              {reviews.slice(0, 6).map((review, index) => (
                <article className="store-review-card" key={`${review.created_at}-${index}`}>
                  <div aria-label={`${review.rating} out of 5 stars`}>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</div>
                  {review.title && <h3>{review.title}</h3>}
                  <p>{review.body}</p>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
      <SiteFooter language={locale} />
    </main>
  );
}
