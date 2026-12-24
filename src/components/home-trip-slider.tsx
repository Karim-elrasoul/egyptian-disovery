"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Locale = "en" | "ar";
type HomeTrip = {
  id: string;
  slug: string;
  name_en: string | null;
  name_ar: string | null;
  story_en: string | null;
  story_ar: string | null;
  experience_type: string | null;
  departure_at: string;
  return_at: string | null;
  price_piasters: string | number | null;
  capacity: number | null;
  allocated_seats: number;
  destination_id: string | null;
  photo: string | null;
};
type HomePlace = { id: string; name_en: string | null; name_ar: string | null; governorate: string | null; city_or_area: string | null };

function money(value: string | number | null, language: Locale) {
  const piasters = Number(value ?? 0);
  return `${new Intl.NumberFormat(language === "ar" ? "ar-EG-u-nu-latn" : "en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(piasters / 100)} ${language === "ar" ? "ج.م" : "EGP"}`;
}

export function HomeTripSlider({ language }: { language: Locale }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [trips, setTrips] = useState<HomeTrip[]>([]);
  const [places, setPlaces] = useState<HomePlace[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const rtl = language === "ar";
  const words = rtl
    ? { previous: "الرحلة السابقة", next: "الرحلة التالية", loading: "جارٍ تحميل الرحلات…", failed: "تعذر تحميل الرحلات الآن.", empty: "لا توجد رحلات قادمة منشورة حالياً.", date: "موعد المغادرة", from: "ابتداءً من", seats: "مقعداً متاحاً", discover: "اكتشف الرحلة", photos: "أضف صور الرحلة" }
    : { previous: "Previous trip", next: "Next trip", loading: "Loading journeys…", failed: "Journeys could not be loaded right now.", empty: "There are no published upcoming trips yet.", date: "Departure", from: "From", seats: "seats available", discover: "Discover this trip", photos: "Trip photos coming soon" };

  useEffect(() => {
    let active = true;
    async function loadTrips() {
      try {
        const supabase = createClient();
        const { data, error: tripError } = await supabase
          .from("trips")
          .select("id,slug,name_en,name_ar,story_en,story_ar,experience_type,departure_at,return_at,price_piasters,capacity,allocated_seats,destination_id")
          .eq("status", "published")
          .gte("departure_at", new Date().toISOString())
          .order("departure_at", { ascending: true })
          .limit(12);
        if (tripError) throw tripError;
        const rows = (data ?? []) as Omit<HomeTrip, "photo">[];
        const ids = rows.map((trip) => trip.id);
        const destinationIds = [...new Set(rows.flatMap((trip) => trip.destination_id ? [trip.destination_id] : []))];
        const [mediaResult, placeResult] = await Promise.all([
          ids.length ? supabase.from("trip_media").select("trip_id,storage_path,sort_order").eq("media_kind", "image").in("trip_id", ids).order("sort_order", { ascending: true }) : Promise.resolve({ data: [], error: null }),
          destinationIds.length ? supabase.from("destinations").select("id,name_en,name_ar,governorate,city_or_area").in("id", destinationIds) : Promise.resolve({ data: [], error: null }),
        ]);
        if (mediaResult.error) throw mediaResult.error;
        if (placeResult.error) throw placeResult.error;
        const photoByTrip = new Map<string, string>();
        for (const image of mediaResult.data ?? []) {
          if (!photoByTrip.has(image.trip_id)) {
            photoByTrip.set(image.trip_id, supabase.storage.from("adventure-media").getPublicUrl(image.storage_path).data.publicUrl);
          }
        }
        if (!active) return;
        setTrips(rows.map((trip) => ({ ...trip, photo: photoByTrip.get(trip.id) ?? null })));
        setPlaces((placeResult.data ?? []) as HomePlace[]);
      } catch {
        if (active) setFailed(true);
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadTrips();
    return () => { active = false; };
  }, []);

  const move = useCallback((direction: -1 | 1) => {
    const track = viewportRef.current;
    const card = track?.querySelector<HTMLElement>(".ed-home-trip-card");
    if (track && card) track.scrollBy({ left: direction * (card.getBoundingClientRect().width + 22) * (rtl ? -1 : 1), behavior: "smooth" });
  }, [rtl]);
  const placeById = new Map(places.map((place) => [place.id, place]));

  return (
    <div className="ed-home-trip-slider" dir={rtl ? "rtl" : "ltr"}>
      {!loading && !failed && trips.length > 1 && (
        <div className="ed-home-slider-controls">
          <button type="button" onClick={() => move(-1)} aria-label={words.previous}>{rtl ? "→" : "←"}</button>
          <button type="button" onClick={() => move(1)} aria-label={words.next}>{rtl ? "←" : "→"}</button>
        </div>
      )}
      {loading ? <p className="ed-home-trip-state" role="status">{words.loading}</p> : failed ? <p className="ed-home-trip-state" role="alert">{words.failed}</p> : trips.length === 0 ? <p className="ed-home-trip-state">{words.empty}</p> : (
        <div className="ed-home-slider-track" ref={viewportRef} role="region" aria-label={rtl ? "الرحلات القادمة" : "Upcoming trips"} aria-roledescription={rtl ? "عارض شرائح" : "carousel"}>
          {trips.map((trip) => {
            const place = trip.destination_id ? placeById.get(trip.destination_id) : undefined;
            const title = rtl ? trip.name_ar ?? trip.name_en : trip.name_en ?? trip.name_ar;
            const placeName = rtl ? place?.name_ar ?? place?.name_en : place?.name_en ?? place?.name_ar;
            const date = new Intl.DateTimeFormat(rtl ? "ar-EG-u-nu-latn" : "en-EG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo" }).format(new Date(trip.departure_at));
            const seats = trip.capacity === null ? null : Math.max(0, trip.capacity - trip.allocated_seats);
            return (
              <article className="ed-home-trip-card" key={trip.id} role="group" aria-roledescription={rtl ? "شريحة" : "slide"}>
                <Link className="ed-home-trip-photo" href={`/trips/${trip.slug}?lang=${language}`} style={trip.photo ? { backgroundImage: `linear-gradient(0deg,rgba(26,20,16,.56),transparent 56%),url(${JSON.stringify(trip.photo)})` } : undefined} aria-label={title ?? words.discover}>
                  <span>{trip.experience_type ?? (rtl ? "رحلة استكشاف" : "DISCOVERY TRIP")}</span>
                  {!trip.photo && <i>{words.photos}</i>}
                </Link>
                <div className="ed-home-trip-copy">
                  <div className="trip-card-place">{placeName ?? (rtl ? "مصر" : "EGYPT")}{place?.governorate ? ` · ${place.governorate}` : ""}</div>
                  <h3><Link href={`/trips/${trip.slug}?lang=${language}`}>{title ?? (rtl ? "رحلة جديدة" : "New journey")}</Link></h3>
                  <p>{rtl ? trip.story_ar ?? trip.story_en ?? "" : trip.story_en ?? trip.story_ar ?? ""}</p>
                  <div className="ed-home-trip-meta"><span><small>{words.date}</small>{date}</span><b>{words.from} {money(trip.price_piasters, language)}</b></div>
                  <div className="ed-home-trip-bottom"><span>{seats === null ? "" : seats === 0 ? (rtl ? "اكتملت المقاعد" : "Fully booked") : `${seats} ${words.seats}`}</span><Link href={`/trips/${trip.slug}?lang=${language}`}>{words.discover} <i aria-hidden="true">{rtl ? "↖" : "↗"}</i></Link></div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
