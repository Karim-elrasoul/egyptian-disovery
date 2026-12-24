import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { NotificationList } from "../notifications";

export const instant = false;

export default async function AccountNotifications() {
  const s = await createClient();
  const { data: auth } = await s.auth.getUser();
  if (!auth.user) redirect("/account/login?next=%2Faccount%2Fnotifications");
  const [{ data: profile }, { data: rows }] = await Promise.all([
    s.from("profiles").select("preferred_language").eq("id", auth.user.id).maybeSingle(),
    s.from("customer_notifications").select("id,category,title,body,href,created_at,read_at").order("created_at", { ascending: false }).limit(100),
  ]);
  const ar = profile?.preferred_language === "ar";
  return <main className="auth-page account-page" dir={ar ? "rtl" : "ltr"} lang={ar ? "ar" : "en"}>
    <Link className="auth-back" href="/account">← {ar ? "الحساب" : "Account"}</Link>
    <header className="account-welcome"><div className="section-mark">{ar ? "التنبيهات والإعلانات" : "NOTIFICATIONS & ANNOUNCEMENTS"}</div><h1>{ar ? "كل التحديثات في مكان واحد." : "All your updates, in one place."}</h1><p>{ar ? "تنبيهات طلبات الرحلات والمتجر وإعلانات الموقع." : "Trip and store updates, plus site announcements."}</p></header>
    <section className="account-section notification-page-section"><NotificationList rows={rows ?? []} ar={ar} showMarkAll/></section>
  </main>;
}
