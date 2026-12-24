import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { TripForm } from "../trip-form";

export const instant = false;

export default async function EditTrip({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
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

  const [
    { data: trip, error },
    { data: destinations },
    { data: photos },
    { data: recommendations },
    { data: products },
  ] = await Promise.all([
    s.from("trips").select("*").eq("id", id).maybeSingle(),
    s.from("destinations").select("id,name_en,name_ar,is_published"),
    s
      .from("trip_media")
      .select("id,storage_path,alt_en,alt_ar,sort_order")
      .eq("trip_id", id)
      .eq("media_kind", "image")
      .order("sort_order"),
    s
      .from("trip_store_recommendations")
      .select("product_id,sort_order")
      .eq("trip_id", id)
      .order("sort_order"),
    s
      .from("store_products")
      .select("id,name_en,name_ar,category,status")
      .order("name_en"),
  ]);

  if (error || !trip) notFound();
  return (
    <TripForm
      destinations={destinations ?? []}
      trip={trip}
      photos={photos ?? []}
      storeProducts={products ?? []}
      recommendedProductIds={(recommendations ?? []).map((item) => item.product_id)}
    />
  );
}
