import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ReviewForm } from "./actions";

export const instant = false;

export default async function CustomerReviews() {
  const supabase = await createClient();
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) redirect("/account/login");
  const { data: profile } = await supabase.from("profiles").select("preferred_language").eq("id", user.user.id).maybeSingle();
  const ar = profile?.preferred_language === "ar";
  const { data: orders, error: orderError } = await supabase.from("store_orders").select("id,reference").eq("status", "delivered").order("created_at", { ascending: false });
  const orderIds = (orders ?? []).map((order) => order.id);
  const [itemResult, reviewResult] = await Promise.all([
    orderIds.length ? supabase.from("store_order_items").select("id,order_id,product_id,product_name_snapshot,variant_label_snapshot,quantity").in("order_id", orderIds) : Promise.resolve({ data: [], error: null }),
    orderIds.length ? supabase.from("store_product_reviews").select("id,order_item_id,rating,title,body,status,moderation_note").in("order_id", orderIds) : Promise.resolve({ data: [], error: null }),
  ]);
  const items = itemResult.data;
  const reviews = reviewResult.data;
  const failed = orderError || itemResult.error || reviewResult.error;
  return (
    <main className="auth-page account-page" dir={ar ? "rtl" : "ltr"} lang={ar ? "ar" : "en"}>
      <Link className="auth-back" href="/account">← {ar ? "الحساب" : "Account"}</Link>
      <section className="account-section">
        <div className="section-mark">{ar ? "تقييمات المتجر" : "YOUR STORE REVIEWS"}</div>
        <h1>{ar ? "شارك تجربتك" : "Share your experience"}</h1>
        <p>{ar ? "يمكنك تقييم المنتجات بعد استلام الطلب. كل التقييمات تُراجع قبل نشرها." : "You can review items from delivered orders. Reviews are moderated before they appear publicly."}</p>
        {failed && <p className="auth-error">{ar ? "التقييمات غير متاحة حالياً." : "Reviews are unavailable right now. Check the database migrations."}</p>}
        {items?.length ? <div className="booking-list">{items.map((item) => {
          const title = item.product_name_snapshot as { en?: string; ar?: string };
          const variant = item.variant_label_snapshot as { en?: string; ar?: string };
          const review = reviews?.find((row) => row.order_item_id === item.id);
          return <article className="booking-card" key={item.id}>
            <b>{ar ? (title.ar ?? title.en) : (title.en ?? title.ar)} · {ar ? (variant.ar ?? variant.en) : (variant.en ?? variant.ar)} × {item.quantity}</b>
            <span>{orders?.find((order) => order.id === item.order_id)?.reference}</span>
            <ReviewForm itemId={item.id} initial={review ?? undefined} ar={ar}/>
          </article>;
        })}</div> : <p className="empty-account">{ar ? "التقييمات متاحة بعد استلام طلب متجر." : "Reviews become available after a store order is delivered."}</p>}
      </section>
    </main>
  );
}
