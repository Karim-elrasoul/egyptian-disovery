import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { SignOutButton } from "./sign-out";
export const instant = false;

export default async function AdminDashboard() {
  const supabase=await createClient();
  const {data:userData,error:userError}=await supabase.auth.getUser();
  if(userError||!userData.user) redirect("/admin");
  const {data:admin}=await supabase.from("admin_identities").select("display_name").eq("user_id",userData.user.id).eq("is_active",true).maybeSingle();
  const {data:assurance}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if(!admin) redirect("/admin");
  if(assurance?.currentLevel!=="aal2") redirect("/admin");

  const now=new Date().toISOString();
  const [trips,requests,payments,confirmed,storeOrders,storePayments,tripCancellations,storeCancellations]=await Promise.all([
    supabase.from("trips").select("id",{count:"exact",head:true}).eq("status","published"),
    supabase.from("bookings").select("id",{count:"exact",head:true}).in("status",["requested","under_review"]),
    supabase.from("payment_submissions").select("id",{count:"exact",head:true}).eq("status","submitted"),
    supabase.from("bookings").select("id",{count:"exact",head:true}).eq("status","confirmed"),
    supabase.from("store_orders").select("id",{count:"exact",head:true}).eq("status","requested"),
    supabase.from("store_payments").select("id",{count:"exact",head:true}).eq("status","submitted"),
    supabase.from("booking_cancellations").select("id",{count:"exact",head:true}).eq("status","requested"),
    supabase.from("store_order_cancellations").select("id",{count:"exact",head:true}).eq("status","requested"),
  ]);
  const metrics=[
    {name:"Published trips",value:trips.error?"—":trips.count??0,note:"Live catalogue"},
    {name:"Requests to review",value:requests.error?"—":requests.count??0,note:"Awaiting decision"},
    {name:"Payments to verify",value:payments.error?"—":payments.count??0,note:"Manual review required"},
    {name:"Confirmed bookings",value:confirmed.error?"—":confirmed.count??0,note:"Paid and confirmed"},
    {name:"Store orders",value:storeOrders.error?"—":storeOrders.count??0,note:"Awaiting order review"},
    {name:"Store payments",value:storePayments.error?"—":storePayments.count??0,note:"Manual payment review"},
    {name:"Trip cancellations",value:tripCancellations.error?"—":tripCancellations.count??0,note:"Review and decide"},
    {name:"Store cancellations",value:storeCancellations.error?"—":storeCancellations.count??0,note:"Review and decide"},
  ];

  return <main className="admin-shell" dir="ltr">
    <aside className="admin-sidebar"><Link className="footer-brand" href="/">ED<span>✳</span></Link><div className="admin-label">WORKSPACE</div><div className="admin-active">Overview</div><div className="admin-label">SETUP STATUS</div><p>Trips, store, support and finance management are being delivered in phases.</p><div className="admin-sidebar-bottom">EGYPT DISCOVERY<br/>ADMIN CONSOLE</div></aside>
    <section className="admin-content">
      <header className="admin-top"><div><div className="section-mark">ADMINISTRATION</div><h1>Good day, {admin.display_name}.</h1></div><SignOutButton/></header>
      <div className="admin-grid">{metrics.map(item=><article className="admin-metric" key={item.name}><span>{item.name}</span><b>{item.value}</b><small>{item.note}</small></article>)}</div>
      <section className="admin-panel"><div className="section-mark">FOUNDATION STATUS</div><h2>Connected to live data</h2><p>These counts are read from this Supabase project under your administrator session. Capacity, inventory and payment changes use audited database operations.</p>{[trips,requests,payments,confirmed,storeOrders,storePayments,tripCancellations,storeCancellations].some(x=>x.error)&&<p className="auth-error" role="alert">Some counts could not be loaded. Check the database migrations, RLS grants and admin session before relying on these totals.</p>}<div className="admin-status"><i/>Authenticated with verified two-factor assurance</div><div className="admin-status"><i/>Supabase project: configured</div><div className="admin-quick-links"><Link href="/admin/destinations">Manage destinations <span>↗</span></Link><Link href="/admin/trips">Manage trips <span>↗</span></Link><Link href="/admin/bookings">Review bookings and payments <span>↗</span></Link><Link href="/admin/waitlist">Review trip waitlist <span>↗</span></Link><Link href="/admin/reminders">Trip departure reminders <span>↗</span></Link><Link href="/admin/attendance">Record trip attendance <span>↗</span></Link><Link href="/admin/operations">Suppliers, costs and trip prep <span>↗</span></Link><Link href="/admin/reports">Finance summary and CSV <span>↗</span></Link><Link href="/admin/support">Customer support inbox <span>↗</span></Link><Link href="/admin/loyalty">Loyalty points and rewards <span>↗</span></Link><Link href="/admin/store/products">Manage store products and inventory <span>↗</span></Link><Link href="/admin/store/orders">Review store orders <span>↗</span></Link><Link href="/admin/store/reviews">Moderate product reviews <span>↗</span></Link><Link href="/admin/store/returns">Internal returns and product issues <span>↗</span></Link><Link href="/admin/policies">Manage legal policies <span>↗</span></Link><Link href="/admin/payment-methods">Manage payment instructions <span>↗</span></Link><Link href="/admin">Sign-in and security <span>↗</span></Link></div></section>
      <p className="admin-footnote">As of {new Intl.DateTimeFormat("en-EG",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Cairo"}).format(new Date(now))} · EGP only</p>
    </section>
  </main>;
}
