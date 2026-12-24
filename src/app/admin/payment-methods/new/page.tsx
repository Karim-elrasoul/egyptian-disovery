import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PaymentMethodForm } from "../method-form";

export const instant = false;

export default async function NewPaymentMethod({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const { scope: requestedScope } = await searchParams;
  const scope = requestedScope === "store" ? "store" : "trips";
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/admin");
  const [{ data: admin }, { data: assurance }] = await Promise.all([
    supabase.from("admin_identities").select("user_id").eq("user_id", auth.user.id).eq("is_active", true).maybeSingle(),
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  if (!admin || assurance?.currentLevel !== "aal2") redirect("/admin");
  return <PaymentMethodForm scope={scope} />;
}
