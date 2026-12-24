import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { notificationDestination } from "@/lib/notification-links";
import { accountDate, accountStatus } from "@/lib/account-display";

export const instant = false;

export default async function NotificationDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await createClient();
  const { data: auth } = await s.auth.getUser();
  if (!auth.user) redirect(`/account/login?next=${encodeURIComponent(`/account/notifications/${id}`)}`);
  const [{ data: profile }, { data: notice }] = await Promise.all([
    s.from("profiles").select("preferred_language").eq("id", auth.user.id).maybeSingle(),
    s.from("customer_notifications").select("id,category,title,body,href,created_at").eq("id", id).eq("customer_id", auth.user.id).maybeSingle(),
  ]);
  if (!notice) notFound();
  const ar = profile?.preferred_language === "ar";
  const destination = notificationDestination(notice.href);
  const title = notice.title[ar ? "ar" : "en"] ?? notice.title.en ?? notice.title.ar;
  const body = notice.body[ar ? "ar" : "en"] ?? notice.body.en ?? notice.body.ar;
  const bookingId = notice.href?.match(/^\/account#booking-([0-9a-f-]{36})$/i)?.[1];
  const orderId = notice.href?.match(/^\/account#store-order-([0-9a-f-]{36})$/i)?.[1];
  const [{ data: booking }, { data: order }] = await Promise.all([
    bookingId ? s.from("bookings").select("reference,status,trip_snapshot,participant_count").eq("id", bookingId).maybeSingle() : Promise.resolve({ data: null }),
    orderId ? s.from("store_orders").select("reference,status,created_at").eq("id", orderId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const trip = booking?.trip_snapshot as { name_en?: string; name_ar?: string } | undefined;
  return <main className="auth-page account-page notification-detail" dir={ar ? "rtl" : "ltr"} lang={ar ? "ar" : "en"}>
    <Link className="auth-back" href="/account/notifications">← {ar ? "كل التنبيهات" : "All notifications"}</Link>
    <article className="account-section">
      <div className="section-mark">{ar ? "تفاصيل التنبيه" : "NOTIFICATION DETAILS"}</div>
      <h1>{title}</h1>
      <p className="notice-date">{new Intl.DateTimeFormat(ar ? "ar-EG-u-nu-latn" : "en-EG", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(notice.created_at))}</p>
      <p className="notice-body">{body}</p>
      {booking && <section className="notice-related">
        <div className="section-mark">{ar ? "الرحلة المرتبطة" : "RELATED TRIP"}</div>
        <h2>{ar ? trip?.name_ar ?? trip?.name_en : trip?.name_en ?? trip?.name_ar}</h2>
        <p>{booking.reference} · {accountStatus(booking.status, ar)} · {booking.participant_count} {ar ? "مشارك" : "travelers"}</p>
      </section>}
      {order && <section className="notice-related">
        <div className="section-mark">{ar ? "طلب المتجر المرتبط" : "RELATED STORE ORDER"}</div>
        <h2>{order.reference}</h2>
        <p>{accountStatus(order.status, ar)} · {accountDate(order.created_at, ar)}</p>
      </section>}
      {destination && <Link className="secondary-button" href={destination}>{ar ? "عرض العنصر المرتبط" : "View related details"} ↗</Link>}
    </article>
  </main>;
}
