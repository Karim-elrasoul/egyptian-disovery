import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PaymentMethodForm, type Method } from "../method-form";

export const instant = false;

export default async function EditPaymentMethod({
  params,
  searchParams,
}: {
  params: Promise<{ method: string }>;
  searchParams: Promise<{ scope?: string }>;
}) {
  const [{ method }, { scope: requestedScope }] = await Promise.all([params, searchParams]);
  const scope = requestedScope === "store" ? "store" : "trips";
  const allowedMethods = scope === "trips"
    ? ["instapay", "bank_transfer", "vodafone_cash"]
    : ["instapay", "vodafone_cash", "cash_on_pickup", "cash_on_delivery"];
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/admin");
  const [{ data: admin }, { data: assurance }] = await Promise.all([
    supabase.from("admin_identities").select("user_id").eq("user_id", auth.user.id).eq("is_active", true).maybeSingle(),
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  if (!admin || assurance?.currentLevel !== "aal2") redirect("/admin");
  const { data, error } = await supabase.from("payment_method_settings")
    .select("scope,method,account_name_en,account_name_ar,destination_identifier,instructions_en,instructions_ar,is_enabled")
    .eq("scope", scope).eq("method", method).in("method", allowedMethods).maybeSingle();
  if (error || !data) notFound();
  return <PaymentMethodForm value={data as Method} />;
}
