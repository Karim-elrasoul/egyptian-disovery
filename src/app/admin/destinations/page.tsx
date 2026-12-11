import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

export default async function DestinationsAdmin(){
  const supabase=await createClient(); const {data:user}=await supabase.auth.getUser();
  if(!user.user)redirect("/admin");
  const {data:role}=await supabase.from("admin_identities").select("user_id").eq("user_id",user.user.id).eq("is_active",true).maybeSingle();
  const {data:aal}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel(); if(!role||aal?.currentLevel!=="aal2")redirect("/admin");
  const {data:destinations,error}=await supabase.from("destinations").select("id,slug,name_en,name_ar,governorate,city_or_area,is_published").order("created_at",{ascending:false});
  return <main className="admin-content standalone-admin"><header className="admin-top"><div><Link className="auth-back" href="/admin/dashboard">← Dashboard</Link><div className="section-mark">DESTINATION CONTENT</div><h1>Places in Egypt</h1></div><Link className="primary-button" href="/admin/destinations/new">Add a destination <span>↗</span></Link></header>
    {error&&<p className="auth-error">Could not load destinations. Check the project migration and your admin session.</p>}
    <section className="admin-panel"><div className="admin-list">{destinations?.map(d=><article className="admin-list-row" key={d.id}><div><b>{d.name_en??d.name_ar??d.slug}</b><span>{d.governorate??"Location not set"} · {d.city_or_area??""}</span></div><div className="admin-row-actions"><small>{d.is_published?"Published":"Draft"}</small><Link href={`/admin/destinations/${d.id}`}>Edit</Link></div></article>)}{(!destinations||destinations.length===0)&&!error&&<p className="empty-account">No destinations yet. Add agency-verified places before publishing trips.</p>}</div></section>
  </main>;
}
