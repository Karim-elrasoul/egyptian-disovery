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
  let methods: { method: string; account_name_en: string; account_name_ar: string; destination_identifier: string; instructions_en: string; instructions_ar: string }[] = [];
  let zones: {id:string;name_en:string;name_ar:string;fee_piasters:string|number}[]=[];
  let pickupTrips: {id:string;name_en:string;name_ar:string}[]=[];
  let walletBalance="0";

  try {
    const s = await createClient();
    const [{ data: p }, { data: settings }, { data: paymentMethods }, {data:deliveryZones}] = await Promise.all([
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
      s.from("payment_method_settings")
        .select("method,account_name_en,account_name_ar,destination_identifier,instructions_en,instructions_ar")
        .eq("scope", "store").eq("is_enabled", true),
      s.from("store_delivery_zones").select("id,name_en,name_ar,fee_piasters").eq("is_active",true).order("name_en"),
    ]);
    policies = p ?? [];
    pickupEnabled = settings?.pickup_enabled ?? false;
    deliveryEnabled = settings?.delivery_enabled ?? false;
    deliveryFee = String(settings?.delivery_fee_piasters ?? 0);
    methods = paymentMethods ?? [];
    const {data:wallet}=await s.rpc("customer_wallet_balance");walletBalance=String(wallet??0);
    zones = deliveryZones ?? [];
    const {data:confirmed}=await s.from("bookings").select("trip_id").eq("status","confirmed");
    const ids=[...new Set((confirmed??[]).map(b=>b.trip_id))];
    if(ids.length){const {data:incoming}=await s.from("trips").select("id,name_en,name_ar,departure_at").in("id",ids).gt("departure_at",new Date().toISOString()).order("departure_at");pickupTrips=(incoming??[]).map(t=>({id:t.id,name_en:t.name_en,name_ar:t.name_ar}));}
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
          methods={methods}
          zones={zones}
          pickupTrips={pickupTrips}
          walletBalance={walletBalance}
        />
      </div>
      <SiteFooter language={locale} />
    </main>
  );
}
