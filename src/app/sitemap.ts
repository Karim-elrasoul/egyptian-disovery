import type {MetadataRoute} from "next";
import {createClient} from "@/lib/supabase/server";

function productionOrigin(){const configured=process.env.NEXT_PUBLIC_SITE_URL;const vercelDomain=process.env.VERCEL_ENV==="production"?process.env.VERCEL_PROJECT_PRODUCTION_URL:undefined;const value=configured??(vercelDomain?`https://${vercelDomain}`:undefined);if(!value)return null;try{const url=new URL(value);return url.protocol==="https:"?url.origin:null}catch{return null}}

export default async function sitemap():Promise<MetadataRoute.Sitemap>{
  const origin=productionOrigin();
  if(!origin)return [];
  const s=await createClient();
  const [{data:trips},{data:destinations},{data:products}]=await Promise.all([
    s.from("trips").select("slug,updated_at").eq("status","published"),
    s.from("destinations").select("slug,updated_at").eq("is_published",true),
    s.from("store_products").select("slug,updated_at").eq("status","published"),
  ]);
  const staticRoutes=["/","/trips","/destinations","/store","/policies"];
  return [
    ...staticRoutes.map(path=>({url:`${origin}${path}`,changeFrequency:path==="/"?"weekly" as const:"daily" as const,priority:path==="/"?1:0.7})),
    ...(trips??[]).map(row=>({url:`${origin}/trips/${row.slug}`,lastModified:row.updated_at?new Date(row.updated_at):undefined,changeFrequency:"weekly" as const,priority:0.8})),
    ...(destinations??[]).map(row=>({url:`${origin}/destinations/${row.slug}`,lastModified:row.updated_at?new Date(row.updated_at):undefined,changeFrequency:"monthly" as const,priority:0.7})),
    ...(products??[]).map(row=>({url:`${origin}/store/${row.slug}`,lastModified:row.updated_at?new Date(row.updated_at):undefined,changeFrequency:"monthly" as const,priority:0.6})),
  ];
}
