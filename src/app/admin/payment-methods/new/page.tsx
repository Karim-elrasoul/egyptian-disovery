import {redirect} from "next/navigation";import {createClient} from "@/lib/supabase/server";import {PaymentMethodForm} from "../method-form";
export const instant=false;
export default async function NewPaymentMethod(){const s=await createClient();const {data:u}=await s.auth.getUser();if(!u.user)redirect("/admin");const {data:r}=await s.from("admin_identities").select("user_id").eq("user_id",u.user.id).eq("is_active",true).maybeSingle();const {data:a}=await s.auth.mfa.getAuthenticatorAssuranceLevel();if(!r||a?.currentLevel!=="aal2")redirect("/admin");return <PaymentMethodForm/>}
