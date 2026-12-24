import Link from "next/link";
import Image from "next/image";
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
  const [trips,requests,payments,confirmed,storeOrders,storePayments,tripCancellations,storeCancellations,interests]=await Promise.all([
    supabase.from("trips").select("id",{count:"exact",head:true}).eq("status","published"),
    supabase.from("bookings").select("id",{count:"exact",head:true}).in("status",["requested","under_review"]),
    supabase.from("payment_submissions").select("id",{count:"exact",head:true}).eq("status","submitted"),
    supabase.from("bookings").select("id",{count:"exact",head:true}).eq("status","confirmed"),
    supabase.from("store_orders").select("id",{count:"exact",head:true}).eq("status","requested"),
    supabase.from("store_payments").select("id",{count:"exact",head:true}).eq("status","submitted"),
    supabase.from("booking_cancellations").select("id",{count:"exact",head:true}).eq("status","requested"),
    supabase.from("store_order_cancellations").select("id",{count:"exact",head:true}).eq("status","requested"),
    supabase.from("destination_interests").select("customer_id",{count:"exact",head:true}),
  ]);
  const metrics=[
    {name:"Destination interest",value:interests.error?"—":interests.count??0,note:"Customer interests",href:"/admin/destination-interest"},
    {name:"Published trips",value:trips.error?"—":trips.count??0,note:"Live catalogue",href:"/admin/trips"},
    {name:"Requests to review",value:requests.error?"—":requests.count??0,note:"Awaiting decision",href:"/admin/bookings"},
    {name:"Payments to verify",value:payments.error?"—":payments.count??0,note:"Manual review required",href:"/admin/bookings"},
    {name:"Confirmed bookings",value:confirmed.error?"—":confirmed.count??0,note:"Paid and confirmed",href:"/admin/bookings/confirmed"},
    {name:"Store orders",value:storeOrders.error?"—":storeOrders.count??0,note:"Awaiting order review",href:"/admin/store/orders"},
    {name:"Store payments",value:storePayments.error?"—":storePayments.count??0,note:"Manual payment review",href:"/admin/store/orders"},
    {name:"Trip cancellations",value:tripCancellations.error?"—":tripCancellations.count??0,note:"Review and decide",href:"/admin/bookings"},
    {name:"Store cancellations",value:storeCancellations.error?"—":storeCancellations.count??0,note:"Review and decide",href:"/admin/store/orders"},
  ];
  const workspaceGroups=[
    {title:"Journeys & bookings",description:"Keep the trip catalogue and guest requests up to date.",links:[
      {label:"Manage destinations",href:"/admin/destinations"},
      {label:"Destination interest",href:"/admin/destination-interest"},
      {label:"Manage trips",href:"/admin/trips"},
      {label:"Bookings and payments",href:"/admin/bookings"},
      {label:"Confirmed reservations · Live",href:"/admin/bookings/confirmed"},
      {label:"Manage customers",href:"/admin/customers"},
      {label:"Trip waitlist",href:"/admin/waitlist"},
    ]},
    {title:"Store",description:"Manage products, orders, returns and customer reviews.",links:[
      {label:"Products and inventory",href:"/admin/store/products"},
      {label:"Store orders",href:"/admin/store/orders"},
      {label:"Returns and issues",href:"/admin/store/returns"},
      {label:"Review moderation",href:"/admin/store/reviews"},
    ]},
    {title:"Trip operations",description:"Prepare departures and support guests in the field.",links:[
      {label:"Departure reminders",href:"/admin/reminders"},
      {label:"Attendance",href:"/admin/attendance"},
      {label:"Suppliers and preparation",href:"/admin/operations"},
      {label:"Customer support",href:"/admin/support"},
    ]},
    {title:"Finance & settings",description:"Review performance and maintain agency settings.",links:[
      {label:"Finance reports",href:"/admin/reports"},
      {label:"Loyalty programme",href:"/admin/loyalty"},
      {label:"Policies",href:"/admin/policies"},
      {label:"Payment instructions",href:"/admin/payment-methods"},
    ]},
  ];

  const hasDataError=[trips,requests,payments,confirmed,storeOrders,storePayments,tripCancellations,storeCancellations,interests].some(x=>x.error);
  const updatedAt=new Intl.DateTimeFormat("en-EG",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Cairo"}).format(new Date(now));

  return (
    <main className="admin-dashboard" dir="ltr">
      <aside className="admin-dashboard-sidebar">
        <Link className="admin-dashboard-brand" href="/" aria-label="Egyptian Discovery home">
          <Image src="/brand-mark.png" alt="" width={56} height={44} priority />
          <span><b>EGYPTIAN</b><strong>DISCOVERY</strong></span>
        </Link>
        <div className="admin-dashboard-nav-label">WORKSPACE</div>
        <nav className="admin-dashboard-nav" aria-label="Administrator workspace">
          <Link className="current" href="/admin/dashboard"><span>01</span>Overview</Link>
          <Link href="/admin/trips"><span>02</span>Journeys</Link>
          <Link href="/admin/bookings"><span>03</span>Bookings</Link>
          <Link href="/admin/bookings/confirmed"><span>04</span>Confirmed reservations · Live</Link>
          <Link href="/admin/customers"><span>05</span>Customers</Link>
          <Link href="/admin/store/products"><span>06</span>Outdoor store</Link>
          <Link href="/admin/operations"><span>07</span>Trip operations</Link>
          <Link href="/admin/reports"><span>08</span>Reports</Link>
        </nav>
        <div className="admin-dashboard-sidebar-bottom">
          <span className="admin-dashboard-online-dot" /> SECURE ADMIN SESSION
        </div>
      </aside>

      <section className="admin-dashboard-main">
        <header className="admin-dashboard-header">
          <div>
            <div className="section-mark">OPERATIONS OVERVIEW</div>
            <h1>Good day, {admin.display_name}.</h1>
            <p>Your trips, bookings and store activity at a glance.</p>
          </div>
          <div className="admin-dashboard-header-actions">
            <span className="admin-dashboard-updated">Updated {updatedAt}</span>
            <SignOutButton />
          </div>
        </header>

        <section className="admin-dashboard-welcome">
          <div className="admin-dashboard-welcome-copy">
            <span>EGYPTIAN DISCOVERY · AGENCY WORKSPACE</span>
            <h2>Everything moving across your journeys.</h2>
            <p>Review new requests, keep departures prepared and stay on top of store activity.</p>
          </div>
          <div className="admin-dashboard-welcome-mark" aria-hidden="true">ED<span>✳</span></div>
        </section>

        {hasDataError && (
          <p className="auth-error admin-dashboard-alert" role="alert">
            Some counts could not be loaded. Check database access before relying on these totals.
          </p>
        )}

        <section className="admin-dashboard-metrics" aria-label="Live operational counts">
          {metrics.map((item,index)=>(
            <Link className="admin-dashboard-metric" href={item.href} key={item.name}>
              <div><span>{item.name}</span><small>0{index+1}</small></div>
              <strong>{item.value}</strong>
              <p>{item.note}</p>
            </Link>
          ))}
        </section>

        <section className="admin-dashboard-workspace">
          <div className="admin-dashboard-section-heading">
            <div className="section-mark">QUICK ACCESS</div>
            <h2>Your workspace</h2>
          </div>
          <div className="admin-dashboard-groups">
            {workspaceGroups.map(group=>(
              <article className="admin-dashboard-group" key={group.title}>
                <div className="admin-dashboard-group-heading">
                  <div><h3>{group.title}</h3><p>{group.description}</p></div>
                  <span aria-hidden="true">↗</span>
                </div>
                <nav aria-label={group.title}>
                  {group.links.map(item=><Link href={item.href} key={item.href}>{item.label}<span aria-hidden="true">↗</span></Link>)}
                </nav>
              </article>
            ))}
          </div>
        </section>

        <section className="admin-dashboard-security" aria-label="Session status">
          <div><span className="admin-dashboard-security-icon">✓</span><div><b>Secure administrator session</b><p>Authenticator verification is active for this session.</p></div></div>
          <span className="admin-dashboard-project-state"><i /> SUPABASE CONNECTED</span>
        </section>
        <footer className="admin-dashboard-footer">Egyptian Discovery · All times shown in Cairo · EGP</footer>
      </section>
    </main>
  );
}
