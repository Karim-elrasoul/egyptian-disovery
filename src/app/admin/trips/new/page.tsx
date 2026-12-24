import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { TripForm } from "../trip-form";

export const instant = false;

export default async function NewTrip({ searchParams }: { searchParams: Promise<{ destination?: string }> }) {
  const { destination } = await searchParams;
  const s = await createClient();
  const { data: user } = await s.auth.getUser();
  if (!user.user) redirect("/admin");
  const { data: role } = await s
    .from("admin_identities")
    .select("user_id")
    .eq("user_id", user.user.id)
    .eq("is_active", true)
    .maybeSingle();
  const { data: assurance } = await s.auth.mfa.getAuthenticatorAssuranceLevel();
  if (!role || assurance?.currentLevel !== "aal2") redirect("/admin");

  const [{ data: destinations }, { data: products }] = await Promise.all([
    s
      .from("destinations")
      .select("id,name_en,name_ar,is_published")
      .order("created_at", { ascending: false }),
    s
      .from("store_products")
      .select("id,name_en,name_ar,category,status")
      .order("name_en"),
  ]);

  return (
    <TripForm destinations={destinations ?? []} storeProducts={products ?? []} initialDestinationId={destinations?.find(d => d.id === destination && d.is_published)?.id} />
  );
}
