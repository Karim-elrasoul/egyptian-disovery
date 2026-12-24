"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Locale = "en" | "ar";
type FeaturedProduct = {
  id: string;
  slug: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  category: string | null;
  image_url: string | null;
  price_piasters: string | number | null;
  photo: string | null;
  available: boolean;
};

export function HomeFeaturedStore({
  language,
  title,
  intro,
  storeLink,
}: {
  language: Locale;
  title: string;
  intro: string;
  storeLink: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [products, setProducts] = useState<FeaturedProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const rtl = language === "ar";
  const words = rtl
    ? { loading: "جارٍ تحميل المنتجات…", empty: "لا توجد منتجات مختارة للصفحة الرئيسية بعد.", error: "تعذر تحميل المنتجات حالياً.", previous: "المنتج السابق", next: "المنتج التالي", price: "ابتداءً من", unavailable: "غير متاح حالياً", details: "عرض المنتج", noPhoto: "لا توجد صورة للمنتج" }
    : { loading: "Loading products…", empty: "No products have been selected for the homepage yet.", error: "Products could not be loaded right now.", previous: "Previous product", next: "Next product", price: "From", unavailable: "Currently unavailable", details: "View product", noPhoto: "Product photo coming soon" };

  useEffect(() => {
    let active = true;
    async function loadProducts() {
      try {
        const supabase = createClient();
        const { data: picks, error: picksError } = await supabase
          .from("homepage_store_products")
          .select("product_id,sort_order")
          .order("sort_order", { ascending: true });
        if (picksError) throw picksError;
        const ids = (picks ?? []).map((pick) => pick.product_id);
        if (!ids.length) {
          if (active) setProducts([]);
          return;
        }

        const [productResult, variantResult, availabilityResult, mediaResult] = await Promise.all([
          supabase.from("store_products").select("id,slug,name_en,name_ar,description_en,description_ar,category,image_url").in("id", ids).eq("status", "published"),
          supabase.from("store_variants").select("product_id,price_piasters").in("product_id", ids).eq("is_active", true).order("price_piasters", { ascending: true }),
          supabase.from("store_variant_availability").select("product_id,is_available").in("product_id", ids),
          supabase.from("store_product_media").select("product_id,storage_path,sort_order").in("product_id", ids).order("sort_order", { ascending: true }),
        ]);
        if (productResult.error) throw productResult.error;
        if (variantResult.error) throw variantResult.error;
        if (availabilityResult.error) throw availabilityResult.error;
        if (mediaResult.error) throw mediaResult.error;

        const productById = new Map((productResult.data ?? []).map((product) => [product.id, product]));
        const priceByProduct = new Map<string, string | number>();
        const availabilityByProduct = new Map<string, boolean>();
        for (const variant of variantResult.data ?? []) {
          if (!priceByProduct.has(variant.product_id)) priceByProduct.set(variant.product_id, variant.price_piasters);
        }
        for (const variant of availabilityResult.data ?? []) {
          if (variant.is_available) availabilityByProduct.set(variant.product_id, true);
          else if (!availabilityByProduct.has(variant.product_id)) availabilityByProduct.set(variant.product_id, false);
        }
        const photoByProduct = new Map<string, string>();
        for (const photo of mediaResult.data ?? []) {
          if (!photoByProduct.has(photo.product_id)) {
            photoByProduct.set(photo.product_id, supabase.storage.from("adventure-media").getPublicUrl(photo.storage_path).data.publicUrl);
          }
        }

        const cards = ids.flatMap((id) => {
          const product = productById.get(id);
          if (!product) return [];
          return [{
            ...product,
            price_piasters: priceByProduct.get(id) ?? null,
            photo: photoByProduct.get(id) ?? product.image_url,
            available: availabilityByProduct.get(id) ?? false,
          } satisfies FeaturedProduct];
        });
        if (active) setProducts(cards);
      } catch {
        if (active) setFailed(true);
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadProducts();
    return () => { active = false; };
  }, []);

  const move = useCallback((direction: -1 | 1) => {
    const track = trackRef.current;
    const card = track?.querySelector<HTMLElement>(".ed-home-product-card");
    if (track && card) track.scrollBy({ left: direction * (card.getBoundingClientRect().width + 22) * (rtl ? -1 : 1), behavior: "smooth" });
  }, [rtl]);

  return (
    <section className="ed-store-products" dir={rtl ? "rtl" : "ltr"}>
      <div className="ed-store-products-inner">
        <header className="ed-store-products-heading">
          <div>
            <span className="expedition-kicker">{rtl ? "من متجر الرحلات" : "FROM THE OUTDOOR STORE"}</span>
            <h2>{title}</h2>
            <p>{intro}</p>
          </div>
          <Link className="text-link" href={`/store?lang=${language}`}>{storeLink}<span aria-hidden="true">{rtl ? "↖" : "↗"}</span></Link>
        </header>

        {!loading && products.length > 1 && (
          <div className="ed-home-slider-controls ed-store-slider-controls">
            <button type="button" onClick={() => move(-1)} aria-label={words.previous}>{rtl ? "→" : "←"}</button>
            <button type="button" onClick={() => move(1)} aria-label={words.next}>{rtl ? "←" : "→"}</button>
          </div>
        )}

        {loading ? <p className="ed-home-trip-state" role="status">{words.loading}</p> : failed ? <p className="ed-home-trip-state" role="alert">{words.error}</p> : products.length === 0 ? <p className="ed-home-trip-state">{words.empty}</p> : (
          <div className="ed-home-product-track" ref={trackRef} role="region" aria-label={rtl ? "منتجات مختارة من المتجر" : "Featured outdoor store products"} aria-roledescription={rtl ? "عارض شرائح" : "carousel"}>
            {products.map((product) => {
              const name = rtl ? product.name_ar : product.name_en;
              const description = rtl ? product.description_ar : product.description_en;
              return (
                <article className="ed-home-product-card" key={product.id}>
                  <Link className="ed-home-product-photo" href={`/store/${encodeURIComponent(product.slug)}?lang=${language}`} style={product.photo ? { backgroundImage: `url(${JSON.stringify(product.photo)})` } : undefined} aria-label={name}>
                    <span>{product.category ?? (rtl ? "معدات الرحلات" : "OUTDOOR GEAR")}</span>
                    {!product.photo && <i>{words.noPhoto}</i>}
                  </Link>
                  <div className="ed-home-product-copy">
                    <h3><Link href={`/store/${encodeURIComponent(product.slug)}?lang=${language}`}>{name}</Link></h3>
                    {description && <p>{description}</p>}
                    <div className="ed-home-product-bottom">
                      <b>{product.price_piasters === null ? "" : `${words.price} ${new Intl.NumberFormat(rtl ? "ar-EG-u-nu-latn" : "en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(product.price_piasters) / 100)} ${rtl ? "ج.م" : "EGP"}`}</b>
                      <span className={product.available ? "" : "is-unavailable"}>{product.available ? words.details : words.unavailable}</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
