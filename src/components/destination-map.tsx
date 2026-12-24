"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Map } from "leaflet";
import { createClient } from "@/lib/supabase/client";

type Destination = {
  id: string;
  slug: string;
  name_en: string | null;
  name_ar: string | null;
  governorate: string | null;
  city_or_area: string | null;
  latitude: number | null;
  longitude: number | null;
};

type MappedDestination = Destination & {
  lat: number;
  lng: number;
  approximate: boolean;
};

const dahabRegion = { lat: 28.476667, lng: 34.494444 };

function getMapPoint(destination: Destination): MappedDestination | null {
  if (destination.latitude !== null && destination.longitude !== null) {
    const lat = Number(destination.latitude);
    const lng = Number(destination.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return { ...destination, lat, lng, approximate: false };
    }
  }

  const region = `${destination.slug} ${destination.governorate ?? ""} ${destination.city_or_area ?? ""}`.toLowerCase();
  if (region.includes("sinai") || region.includes("dahab") || region.includes("abu galum")) {
    return { ...destination, ...dahabRegion, approximate: true };
  }
  return null;
}

export function DestinationMap({
  language,
  regionalNote,
}: {
  language: "en" | "ar";
  regionalNote: string;
}) {
  const router = useRouter();
  const mapElement = useRef<HTMLDivElement>(null);
  const [destinations, setDestinations] = useState<MappedDestination[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const rtl = language === "ar";

  useEffect(() => {
    let active = true;
    async function loadDestinations() {
      setLoading(true);
      setError(false);
      try {
        const supabase = createClient();
        const { data, error: queryError } = await supabase
          .from("destinations")
          .select("id,slug,name_en,name_ar,governorate,city_or_area,latitude,longitude")
          .eq("is_published", true)
          .order("name_en", { ascending: true });
        if (queryError) throw queryError;
        if (active) setDestinations(((data ?? []) as Destination[]).map(getMapPoint).filter((item): item is MappedDestination => item !== null));
      } catch {
        if (active) setError(true);
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadDestinations();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!mapElement.current || loading || error) return;
    let active = true;
    let createdMap: Map | null = null;

    async function setupMap() {
      const L = await import("leaflet");
      if (!active || !mapElement.current) return;
      const map = L.map(mapElement.current, { scrollWheelZoom: false, zoomControl: false });
      L.control.zoom({ position: "topright" }).addTo(map);
      createdMap = map;
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      }).addTo(map);

      const points = destinations.map((destination) => {
        const name = rtl
          ? destination.name_ar ?? destination.name_en ?? "وجهة"
          : destination.name_en ?? destination.name_ar ?? "Destination";
        const marker = L.circleMarker([destination.lat, destination.lng], {
          radius: 10,
          color: "#ffffff",
          weight: 3,
          fillColor: "#ed5a36",
          fillOpacity: 1,
        }).addTo(map);
        const tooltip = document.createElement("span");
        tooltip.textContent = name;
        marker.bindTooltip(tooltip, { direction: "top", offset: [0, -8] });
        marker.on("click", () => { router.push(`/destinations/${destination.slug}?lang=${language}`); });
        return marker;
      });

      if (points.length > 1) {
        map.fitBounds(L.featureGroup(points).getBounds().pad(0.25), { maxZoom: 7 });
      } else if (points.length === 1) {
        map.setView([destinations[0].lat, destinations[0].lng], 7);
      } else {
        map.setView([26.8, 30.8], 5);
      }
      window.setTimeout(() => map.invalidateSize(), 80);
    }
    void setupMap();
    return () => {
      active = false;
      createdMap?.remove();
    };
    }, [destinations, error, language, loading, router, rtl]);

  return (
    <div className="ed-destination-map-wrap" dir={rtl ? "rtl" : "ltr"}>
      <div className="ed-destination-map" ref={mapElement} aria-label={rtl ? "خريطة الوجهات المنشورة" : "Map of published destinations"} />
      <div className="ed-map-status" aria-live="polite">
        {loading ? (rtl ? "جارٍ تحميل الوجهات…" : "Loading destinations…") : error ? (rtl ? "تعذر تحميل الوجهات" : "Could not load destinations") : destinations.length === 0 ? (rtl ? "لا توجد وجهات منشورة بإحداثيات حتى الآن." : "No published destinations with map locations yet.") : `${destinations.length} ${rtl ? "وجهات متاحة" : destinations.length === 1 ? "available destination" : "available destinations"}`}
      </div>
      {!loading && !error && destinations.length > 0 && (
        <ul className="ed-map-destination-list">
          {destinations.map((destination) => (
            <li key={destination.id}>
              <Link href={`/destinations/${destination.slug}?lang=${language}`}>
                {rtl ? destination.name_ar ?? destination.name_en : destination.name_en ?? destination.name_ar}
                {destination.approximate && <small>{rtl ? "موقع تقريبي" : "Approximate area"}</small>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {destinations.some((destination) => destination.approximate) && <p className="ed-map-note">{regionalNote}</p>}
    </div>
  );
}
