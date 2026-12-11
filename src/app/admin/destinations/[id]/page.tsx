import { notFound,redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { EditDestinationForm } from "./form";

export const instant = false;

export default async function EditDestination({params}:{params:Promise<{id:string}>}){
  const {id}=await params;const supabase=await createClient();const {data:user}=await supabase.auth.getUser();if(!user.user)redirect("/admin");
  const {data:role}=await supabase.from("admin_identities").select("user_id").eq("user_id",user.user.id).eq("is_active",true).maybeSingle();
  const {data:aal}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();if(!role||aal?.currentLevel!=="aal2")redirect("/admin");
  const {data,error}=await supabase.from("destinations").select("id,slug,name_en,name_ar,governorate,city_or_area,story_en,story_ar,special_en,special_ar,practical_info_en,practical_info_ar,latitude,longitude,is_published").eq("id",id).maybeSingle();
  if(error||!data)notFound();return <EditDestinationForm value={data}/>;
}
