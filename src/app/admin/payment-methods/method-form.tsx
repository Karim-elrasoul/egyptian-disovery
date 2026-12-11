"use client";
import {FormEvent,useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {createClient} from "@/lib/supabase/client";

export type Method={method:string;account_name_en:string;account_name_ar:string;destination_identifier:string;instructions_en:string;instructions_ar:string;is_enabled:boolean};
const methods=["instapay","bank_transfer","vodafone_cash","mobile_wallet"];
export function PaymentMethodForm({value}:{value?:Method}){
 const router=useRouter();const [busy,setBusy]=useState(false);const [error,setError]=useState("");
 async function save(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError("");const f=new FormData(e.currentTarget);try{const s=createClient();const {error:e2}=await s.rpc("admin_save_payment_method",{p_method:String(f.get("method")),p_account_name_en:String(f.get("account_name_en")),p_account_name_ar:String(f.get("account_name_ar")),p_identifier:String(f.get("identifier")),p_instructions_en:String(f.get("instructions_en")),p_instructions_ar:String(f.get("instructions_ar")),p_is_enabled:f.get("enabled")==="on",p_reason:String(f.get("reason"))||"Initial personal payment setup"});if(e2)throw e2;router.push("/admin/payment-methods")}catch{setError("Could not save this method. Check all bilingual details, identifier, reason and database migration.")}finally{setBusy(false)}}
 return <main className="admin-content standalone-admin">
  <Link className="auth-back" href="/admin/payment-methods">← Payment instructions</Link><div className="section-mark">CUSTOMER PAYMENT DESTINATION</div><h1>{value?"Edit instructions":"Add a payment method"}</h1>
  <p className="admin-form-intro">Only enter an account you own. Enabled receiving details are visible to customers.</p>
  <form className="cms-form" onSubmit={save}>
   <div className="cms-grid"><label>Method{value?<><input type="hidden" name="method" value={value.method}/><select disabled defaultValue={value.method}><option value={value.method}>{value.method.replaceAll("_"," ")}</option></select></>:<select name="method" required defaultValue=""><option value="" disabled>Select a method</option>{methods.map(m=><option value={m} key={m}>{m.replaceAll("_"," ")}</option>)}</select>}</label>
   <label>Receiving account identifier<input name="identifier" required maxLength={180} defaultValue={value?.destination_identifier??""}/></label><label>Account name in English<input name="account_name_en" required defaultValue={value?.account_name_en??""}/></label><label dir="rtl">اسم الحساب بالعربية<input name="account_name_ar" required defaultValue={value?.account_name_ar??""}/></label></div>
   <div className="cms-grid"><label>Instructions in English<textarea name="instructions_en" required rows={4} defaultValue={value?.instructions_en??""}/></label><label dir="rtl">تعليمات الدفع بالعربية<textarea name="instructions_ar" required rows={4} defaultValue={value?.instructions_ar??""}/></label></div>
   <label className="check-row"><input type="checkbox" name="enabled" defaultChecked={value?.is_enabled??false}/> Show to customers</label>{value&&<label>Reason for change<input name="reason" required minLength={3}/></label>}
   <div className="cms-actions"><button className="primary-button" disabled={busy}>{busy?"Saving…":"Save payment method"}<span>↗</span></button><Link className="auth-link" href="/admin/payment-methods">Cancel</Link></div>{error&&<p className="auth-error" role="alert">{error}</p>}
  </form>
 </main>
}
