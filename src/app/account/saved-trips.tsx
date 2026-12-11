"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type SavedTrip = { id: string; slug: string | null; name_en: string | null; name_ar: string | null; capacity: number | null; allocated_seats: number; status: string | null; departure_at: string | null };
export function SavedTrips({ rows, ar }: { rows: SavedTrip[]; ar: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  async function remove(id: string) {
    setBusy(id); setError("");
    const { error: removeError } = await createClient().from("customer_wishlist").delete().eq("trip_id", id);
    if (removeError) setError(ar ? "تعذر تحديث قائمة الرحلات المحفوظة." : "Could not update your saved trips.");
    else router.refresh();
    setBusy(null);
  }
  return <div className="saved-trip-list">{rows.map(trip => <article className="saved-trip-row" key={trip.id}>
    <div>{trip.slug ? <Link href={`/trips/${trip.slug}?lang=${ar ? "ar" : "en"}`}>{ar ? trip.name_ar ?? trip.name_en ?? "رحلة" : trip.name_en ?? trip.name_ar ?? "Trip"}</Link> : <b>{ar ? trip.name_ar ?? trip.name_en ?? "رحلة غير متاحة" : trip.name_en ?? trip.name_ar ?? "Trip no longer available"}</b>}{!trip.slug ? <small>{ar ? "لم تعد هذه الرحلة منشورة." : "This trip is no longer published."}</small> : trip.capacity !== null && trip.allocated_seats >= trip.capacity ? <small>{ar ? "اكتمل العدد." : "Sold out"}</small> : null}</div>
    <button type="button" className="auth-link" disabled={busy === trip.id} onClick={() => void remove(trip.id)}>{busy === trip.id ? (ar ? "جارٍ الإزالة…" : "Removing…") : (ar ? "إزالة" : "Remove")}</button>
  </article>)}{rows.length === 0 && <p className="empty-account">{ar ? "لم تحفظ أي رحلات بعد." : "You have not saved any trips yet."}</p>}{error && <p className="auth-error" role="alert">{error}</p>}</div>;
}
