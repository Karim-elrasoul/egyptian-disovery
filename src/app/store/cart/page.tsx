import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { createClient } from "@/lib/supabase/server";
import { CartCheckout } from "../cart-checkout";

export const instant = false;

export default async function StoreCartPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const { lang } = await searchParams;
  const ar = lang === "ar";
  const locale = ar ? "ar" : "en";

  let policies: {
    slug: string;
    title_en: string;
    title_ar: string;
    body_en: string;
    body_ar: string;
    version: string;
  }[] = [];
  let pickupEnabled = false;
  let deliveryEnabled = false;
  let deliveryFee = "0";

  try {
    const s = await createClient();
    const [{ data: p }, { data: settings }] = await Promise.all([
      s
        .from("legal_policies")
        .select("slug,title_en,title_ar,body_en,body_ar,version")
        .in("slug", ["terms-and-conditions", "store-returns"])
        .eq("is_published", true),
      s
        .from("store_settings")
        .select("pickup_enabled,delivery_enabled,delivery_fee_piasters")
        .eq("id", true)
        .maybeSingle(),
    ]);
    policies = p ?? [];
    pickupEnabled = settings?.pickup_enabled ?? false;
    deliveryEnabled = settings?.delivery_enabled ?? false;
    deliveryFee = String(settings?.delivery_fee_piasters ?? 0);
  } catch {}

  return (
    <main className="catalog-page" dir={ar ? "rtl" : "ltr"} lang={locale}>
      <SiteHeader language={locale} showCart />
      <div className="catalog-main">
        <section className="catalog-intro">
          <div className="section-mark">
            {ar ? "مراجعة الطلب" : "REVIEW YOUR ORDER"}
          </div>
          <h1>{ar ? "سلتك." : "Your cart."}</h1>
          <p>
            {ar
              ? "راجع المنتجات والكمية وطريقة الاستلام قبل إرسال الطلب."
              : "Review products, quantities, and fulfilment options before submitting your order."}
          </p>
        </section>
        <CartCheckout
          ar={ar}
          policies={policies}
          pickupEnabled={pickupEnabled}
          deliveryEnabled={deliveryEnabled}
          deliveryFee={deliveryFee}
        />
      </div>
      <SiteFooter language={locale} />
    </main>
  );
}
