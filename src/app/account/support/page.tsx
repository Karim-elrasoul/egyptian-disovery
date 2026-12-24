import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SupportForm } from "./form";
import { accountStatus } from "@/lib/account-display";

export const instant = false;

export default async function SupportPage() {
  const s = await createClient();
  const { data: auth } = await s.auth.getUser();
  if (!auth.user) redirect("/account/login?next=%2Faccount%2Fsupport");
  const { data: profile } = await s.from("profiles").select("preferred_language").eq("id", auth.user.id).maybeSingle();
  const ar = profile?.preferred_language === "ar";
  const [{ data: threads }, { data: bookings }, { data: orders }] = await Promise.all([
    s.from("support_threads").select("id,reference,subject,category,status,last_message_at").order("last_message_at", { ascending: false }),
    s.from("bookings").select("id,reference,trip_snapshot,created_at").is("customer_hidden_at", null).order("created_at", { ascending: false }),
    s.from("store_orders").select("id,reference,created_at").order("created_at", { ascending: false }),
  ]);
  const orderIds = (orders ?? []).map(o => o.id);
  const { data: items } = orderIds.length
    ? await s.from("store_order_items").select("order_id,product_name_snapshot,quantity").in("order_id", orderIds)
    : { data: [] };
  const trips = (bookings ?? []).map(b => {
    const name = b.trip_snapshot as { name_en?: string; name_ar?: string };
    return { id: b.id, reference: b.reference, name: (ar ? name.name_ar ?? name.name_en : name.name_en ?? name.name_ar) ?? (ar ? "رحلة" : "Trip") };
  });
  const purchases = (orders ?? []).map(o => {
    const names = (items ?? []).filter(i => i.order_id === o.id).map(i => {
      const name = i.product_name_snapshot as { en?: string; ar?: string };
      return `${(ar ? name.ar ?? name.en : name.en ?? name.ar) ?? (ar ? "منتج" : "Product")} × ${i.quantity}`;
    });
    return { id: o.id, reference: o.reference, name: names.join(", ") || (ar ? "طلب متجر" : "Store order") };
  });
  return <main className="auth-page account-page" dir={ar ? "rtl" : "ltr"}>
    <Link className="auth-back" href="/account">← {ar ? "الحساب" : "Account"}</Link>
    <section className="account-section">
      <div className="section-mark">{ar ? "دعم العملاء" : "CUSTOMER SUPPORT"}</div>
      <h1>{ar ? "كيف نساعدك؟" : "How can we help?"}</h1>
      <p>{ar ? "أرسل رسالة لفريق الدعم وتابع الردود هنا في حسابك." : "Send a message to the support team and read their replies here in your account."}</p>
      <SupportForm ar={ar} bookings={trips} orders={purchases}/>
    </section>
    <section className="account-section">
      <div className="section-mark">{ar ? "طلبات الدعم" : "YOUR SUPPORT REQUESTS"}</div>
      {threads?.length ? <div className="booking-list">{threads.map(t =>
        <Link className="booking-card support-thread-link" href={`/account/support/${t.id}`} key={t.id}>
          <b>{t.subject}</b><span>{accountStatus(t.status, ar)} · {t.reference}</span>
        </Link>)}</div> : <p className="empty-account">{ar ? "لا توجد طلبات دعم بعد." : "No support requests yet."}</p>}
    </section>
  </main>;
}
