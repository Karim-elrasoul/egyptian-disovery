import Link from "next/link";
import {createClient} from "@/lib/supabase/server";
export const instant=false;
type PolicyRow={slug:string;title_en:string;title_ar:string;version:string};
export default async function PoliciesPage({searchParams}:{searchParams:Promise<{lang?:string}>}){
 const {lang}=await searchParams;const ar=lang==="ar";let pages:PolicyRow[]=[];
 try{const s=await createClient();const {data}=await s.from("legal_policies").select("slug,title_en,title_ar,version,updated_at").eq("is_published",true).order("slug");pages=(data??[]) as PolicyRow[]}
 catch{return <main className="trip-feed-state">{ar?"السياسات غير متاحة في هذه البيئة.":"Policies are unavailable in this environment."}</main>}
 return <main className="catalog-page" dir={ar?"rtl":"ltr"} lang={ar?"ar":"en"}><header className="catalog-top"><Link className="brand" href="/"><span>EGYPTIAN<br/><b>DISCOVERY</b></span></Link><Link className="language-switch" href={`/policies?lang=${ar?"en":"ar"}`}>{ar?"English":"العربية"}</Link></header><section className="catalog-intro"><div className="section-mark">{ar?"معلومات قانونية وخصوصية":"LEGAL AND PRIVACY INFORMATION"}</div><h1>{ar?"السياسات والشروط.":"Policies and terms."}</h1><p>{ar?"السياسات المعتمدة من الوكالة فقط تظهر هنا.":"Only policies approved by the agency appear here."}</p></section><div className="admin-list">{pages.map(p=><Link className="admin-list-row policy-list-row" href={`/policies/${p.slug}?lang=${ar?"ar":"en"}`} key={p.slug}><b>{ar?(p.title_ar??p.title_en):(p.title_en??p.title_ar)}</b><span>{ar?"الإصدار":"Version"} {p.version} ↗</span></Link>)}{pages.length===0&&<p className="trip-feed-state">{ar?"لا توجد سياسات منشورة بعد.":"No policies have been published yet."}</p>}</div></main>
}
