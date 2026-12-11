"use client";

import { FormEvent,useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function NewDestination(){
  const router=useRouter();
  const [busy,setBusy]=useState(false);const [error,setError]=useState("");
  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setBusy(true);setError("");const f=new FormData(event.currentTarget);
    try{
      const supabase=createClient();const {error:saveError}=await supabase.rpc("admin_save_destination",{
        p_id:null,p_slug:String(f.get("slug")),p_name_en:String(f.get("name_en")),p_name_ar:String(f.get("name_ar")),
        p_governorate:String(f.get("governorate")),p_city_or_area:String(f.get("city")),p_story_en:String(f.get("story_en")),p_story_ar:String(f.get("story_ar")),
        p_special_en:String(f.get("special_en")),p_special_ar:String(f.get("special_ar")),p_practical_en:String(f.get("practical_en")),p_practical_ar:String(f.get("practical_ar")),
        p_latitude:f.get("lat")?Number(f.get("lat")):null,p_longitude:f.get("lng")?Number(f.get("lng")):null,p_is_published:f.get("published")==="on",p_reason:String(f.get("reason"))||"Initial agency content entry",
      });
      if(saveError)throw saveError;router.push("/admin/destinations");
    }catch(e){setError(e instanceof Error&&e.message.includes("not_authorized")?"Administrator access must be re-verified with your authenticator.":"Could not save this destination. Check the required fields, unique URL slug, database migration and administrator access.");}
    finally{setBusy(false);}
  }
  return <main className="admin-content standalone-admin"><Link className="auth-back" href="/admin/destinations">← Destinations</Link><div className="section-mark">BILINGUAL CONTENT</div><h1>Add a destination</h1><p className="admin-form-intro">Use agency-confirmed location and visitor information. Leave details empty until verified.</p><form className="cms-form" onSubmit={save}>
    <div className="cms-grid"><label>URL slug<input name="slug" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxLength={100} placeholder="aswan-nubian-villages" /></label><label>Governorate<input name="governorate" /></label><label>City / area<input name="city" /></label><label>Latitude<input name="lat" type="number" step="any" min="-90" max="90" /></label><label>Longitude<input name="lng" type="number" step="any" min="-180" max="180" /></label></div>
    <div className="cms-grid"><label>English name<input name="name_en" maxLength={180} /></label><label dir="rtl">الاسم بالعربية<input name="name_ar" maxLength={180} /></label></div>
    <div className="cms-grid"><label>English story<textarea name="story_en" rows={4}/></label><label dir="rtl">نبذة بالعربية<textarea name="story_ar" rows={4}/></label></div>
    <div className="cms-grid"><label>What makes it special (English)<textarea name="special_en" rows={3}/></label><label dir="rtl">ما يميز المكان (بالعربية)<textarea name="special_ar" rows={3}/></label></div>
    <div className="cms-grid"><label>Visitor information (English)<textarea name="practical_en" rows={3}/></label><label dir="rtl">معلومات للزوار (بالعربية)<textarea name="practical_ar" rows={3}/></label></div>
    <label className="check-row"><input name="published" type="checkbox"/> Publish this page (requires verified location details)</label><div className="cms-actions"><button className="primary-button" disabled={busy}>{busy?"Saving…":"Save destination"}<span>↗</span></button><Link className="auth-link" href="/admin/destinations">Cancel</Link></div>{error&&<p className="auth-error" role="alert">{error}</p>}
  </form></main>;
}
