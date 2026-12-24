"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { WaitlistAction } from "@/app/trips/waitlist-action";

type Locale = "en" | "ar";
type Trip = {
  id: string;
  slug: string;
  name_en: string | null;
  name_ar: string | null;
  story_en: string | null;
  story_ar: string | null;
  experience_type: string | null;
  difficulty: string | null;
  departure_at: string | null;
  return_at: string | null;
  booking_deadline_at: string | null;
  price_piasters: string | number | null;
  capacity: number | null;
  allocated_seats: number;
  destination_id: string | null;
  cover_url?: string | null;
};
type Place = {
  id: string;
  name_en: string | null;
  name_ar: string | null;
  governorate: string | null;
  city_or_area: string | null;
};

function parsePiasters(value: string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const [a, b = ""] = value.split(".");
  return BigInt(a) * BigInt(100) + BigInt((b + "00").slice(0, 2));
}

function formatEgp(value: string | number | null, locale: string) {
  const minor = BigInt(String(value ?? 0));
  const whole = minor / BigInt(100);
  const fraction = String(minor % BigInt(100)).padStart(2, "0");
  return `${new Intl.NumberFormat(locale).format(whole)}.${fraction} ${locale === "ar-EG-u-nu-latn" ? "ج.م" : "EGP"}`;
}

export function TripFeed({
  language = "en",
  compact = false,
  filters = false,
}: {
  language?: Locale;
  compact?: boolean;
  filters?: boolean;
}) {
  const router = useRouter();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [now, setNow] = useState<string | null>(null);
  const [places, setPlaces] = useState<Place[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());
  const [wishlistError, setWishlistError] = useState("");

  const [place, setPlace] = useState("");
  const [category, setCategory] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [minPrice, setMinPrice] = useState("");
  const [maxDuration, setMaxDuration] = useState("");
  const [search, setSearch] = useState("");

  const rtl = language === "ar";
  const arrow = rtl ? "↖" : "↗";

  useEffect(() => {
    if (!filters) return;
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) queueMicrotask(() => setSearch(q));
  }, [filters]);

  const load = useCallback(async () => {
    try {
      const supabase = createClient();
      const { data: errorData } = await supabase.auth.getUser();
      const accountId = errorData.user?.id ?? null;
      setUserId(accountId);
      if (accountId) {
        const { data: saved } = await supabase
          .from("customer_wishlist")
          .select("trip_id")
          .eq("customer_id", accountId);
        setSavedIds(new Set((saved ?? []).map((row) => row.trip_id)));
      } else {
        setSavedIds(new Set());
      }

      const { data, error: tripError } = await supabase
        .from("trips")
        .select(
          "id,slug,name_en,name_ar,story_en,story_ar,experience_type,difficulty,departure_at,return_at,booking_deadline_at,price_piasters,capacity,allocated_seats,destination_id"
        )
        .eq("status", "published")
        .gte("departure_at", new Date().toISOString())
        .order("departure_at", { ascending: true })
        .limit(compact ? 4 : 100);

      if (tripError) throw tripError;
      setError("");
      const rows = (data ?? []) as Trip[];
      const tripIds = rows.map((trip) => trip.id);
      if (tripIds.length) {
        const { data: media } = await supabase
          .from("trip_media")
          .select("trip_id,storage_path,sort_order")
          .eq("media_kind", "image")
          .in("trip_id", tripIds)
          .order("sort_order");
        const coverByTrip = new Map<string, string>();
        for (const photo of media ?? []) {
          if (!coverByTrip.has(photo.trip_id)) {
            coverByTrip.set(
              photo.trip_id,
              supabase.storage.from("adventure-media").getPublicUrl(photo.storage_path).data.publicUrl,
            );
          }
        }
        setTrips(rows.map((trip) => ({ ...trip, cover_url: coverByTrip.get(trip.id) ?? null })));
      } else {
        setTrips(rows);
      }
      setNow(new Date().toISOString());

      const ids = [
        ...new Set(rows.flatMap((t) => (t.destination_id ? [t.destination_id] : []))),
      ];
      if (ids.length) {
        const { data: destinations, error: placeError } = await supabase
          .from("destinations")
          .select("id,name_en,name_ar,governorate,city_or_area")
          .in("id", ids);
        if (placeError) throw placeError;
        setPlaces((destinations ?? []) as Place[]);
      } else {
        setPlaces([]);
      }
    } catch (e) {
      setError(
        e instanceof Error && e.message.includes("not configured")
          ? rtl
            ? "قائمة الرحلات غير متصلة حالياً."
            : "Trip listings are not connected in this environment."
          : rtl
            ? "تعذر تحميل الرحلات. تحقق من اتصالك وحاول مرة أخرى."
            : "We could not load trips. Check your connection and retry."
      );
    } finally {
      setLoading(false);
    }
  }, [compact, rtl]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- starts an async Supabase fetch; state changes happen after the network response.
  useEffect(() => { void load(); }, [load]);

  const destinationMap = useMemo(
    () => new Map(places.map((p) => [p.id, p])),
    [places]
  );

  async function toggleSaved(tripId: string) {
    if (!userId) {
      const next = `${window.location.pathname}${window.location.search}`;
      router.push(`/account/login?next=${encodeURIComponent(next)}`);
      return;
    }
    if (savingIds.has(tripId)) return;
    setSavingIds((current) => new Set(current).add(tripId));
    setWishlistError("");
    const supabase = createClient();
    const wasSaved = savedIds.has(tripId);
    const result = wasSaved
      ? await supabase
          .from("customer_wishlist")
          .delete()
          .eq("customer_id", userId)
          .eq("trip_id", tripId)
      : await supabase
          .from("customer_wishlist")
          .insert({ customer_id: userId, trip_id: tripId });

    if (result.error) {
      setWishlistError(
        rtl
          ? "تعذر تحديث قائمة الرحلات المحفوظة."
          : "Could not update your saved trips."
      );
    } else {
      setSavedIds((current) => {
        const next = new Set(current);
        if (wasSaved) next.delete(tripId);
        else next.add(tripId);
        return next;
      });
    }
    setSavingIds((current) => {
      const next = new Set(current);
      next.delete(tripId);
      return next;
    });
  }

  function resetFilters() {
    setPlace("");
    setCategory("");
    setMaxPrice("");
    setMinPrice("");
    setFrom("");
    setTo("");
    setDifficulty("");
    setMaxDuration("");
    setSearch("");
    setOnlyAvailable(false);
  }

  const hasActiveFilter = Boolean(
    place ||
      category ||
      maxPrice ||
      minPrice ||
      from ||
      to ||
      difficulty ||
      maxDuration ||
      search ||
      onlyAvailable
  );

  const visible = trips.filter((t) => {
    const p = t.destination_id ? destinationMap.get(t.destination_id) : undefined;
    const searchLocation = [
      p?.governorate,
      p?.city_or_area,
      p?.name_en,
      p?.name_ar,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    const locationOk = !place || t.destination_id === place;
    const categoryOk = !category || t.experience_type === category;
    const maxPiasters = maxPrice ? parsePiasters(maxPrice) : null;
    const minPiasters = minPrice ? parsePiasters(minPrice) : null;
    const tripPrice = BigInt(String(t.price_piasters ?? 0));
    const priceOk =
      (!maxPrice || (maxPiasters !== null && tripPrice <= maxPiasters)) &&
      (!minPrice || (minPiasters !== null && tripPrice >= minPiasters));
    const dateOk =
      (!from || (!!t.departure_at && t.departure_at.slice(0, 10) >= from)) &&
      (!to || (!!t.departure_at && t.departure_at.slice(0, 10) <= to));
    const difficultyOk = !difficulty || t.difficulty === difficulty;
    const available = t.capacity !== null && t.capacity - t.allocated_seats > 0;
    const bookingClosed = Boolean(
      now && t.booking_deadline_at && Date.parse(t.booking_deadline_at) < Date.parse(now)
    );
    const duration =
      t.departure_at && t.return_at
        ? Math.max(
            1,
            Math.ceil(
              (Date.parse(t.return_at) - Date.parse(t.departure_at)) / 86400000
            )
          )
        : null;
    const durationOk =
      !maxDuration || (duration !== null && duration <= Number(maxDuration));
    const tripText = [
      t.name_en,
      t.name_ar,
      t.story_en,
      t.story_ar,
      t.experience_type,
      searchLocation,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    const searchOk = !search || tripText.includes(search.trim().toLowerCase());
    return (
      locationOk &&
      categoryOk &&
      priceOk &&
      dateOk &&
      difficultyOk &&
      durationOk &&
      searchOk &&
      (!onlyAvailable || (available && !bookingClosed)) &&
      (!place || searchLocation.length > 0)
    );
  });

  const categories = [
    ...new Set(trips.map((t) => t.experience_type).filter((v): v is string => !!v)),
  ];
  const difficulties = [
    ...new Set(trips.map((t) => t.difficulty).filter((v): v is string => !!v)),
  ];

  const words = rtl
    ? {
        loading: "جارٍ تحميل الرحلات…",
        retry: "أعد المحاولة",
        empty:
          "يتم حالياً تجهيز جدول الرحلات القادم. يمكنك التواصل معنا لترتيب رحلة خاصة أو استكشاف الوجهات.",
        emptyFiltered: "لا توجد رحلات تطابق عوامل التصفية الحالية.",
        reset: "مسح الفلاتر",
        whatsapp: "تواصل عبر ماسنجر",
        exploreDestinations: "تصفّح الوجهات",
        from: "ابتداءً من",
        seats: "مقعد متاح",
        full: "مكتملة",
        bookingClosed: "انتهى الحجز",
        filters: "تصفية الرحلات",
        allPlaces: "كل الوجهات",
        allTypes: "كل الأنشطة",
        allLevels: "كل المستويات",
        maxPrice: "السعر حتى (ج.م)",
        minPrice: "السعر من (ج.م)",
        fromDate: "من تاريخ",
        toDate: "إلى تاريخ",
        available: "المتاح فقط",
        results: "الرحلات القادمة",
        view: "اكتشف الرحلة",
        date: "موعد الرحلة سيُعلن قريباً",
        duration: "المدة حتى (أيام)",
        search: "ابحث عن رحلة أو مكان",
        searchPlaceholder: "مثال: سيوة، سيناء، صحراء...",
      }
    : {
        loading: "Loading journeys…",
        retry: "Try again",
        empty:
          "Our next seasonal departures are being finalized. Reach out on Messenger for a custom itinerary or browse our destinations.",
        emptyFiltered: "No journeys match your current filters.",
        reset: "Reset filters",
        whatsapp: "Message us on Messenger",
        exploreDestinations: "Browse destinations",
        from: "From",
        seats: "seats available",
        full: "Full",
        bookingClosed: "Booking closed",
        filters: "Filter journeys",
        allPlaces: "All destinations",
        allTypes: "All experiences",
        allLevels: "All levels",
        maxPrice: "Price up to (EGP)",
        minPrice: "Price from (EGP)",
        fromDate: "Departing from",
        toDate: "Departing by",
        available: "Available seats only",
        results: "Upcoming journeys",
        view: "Discover this trip",
        date: "Schedule to be announced",
        duration: "Duration up to (days)",
        search: "Search trips and places",
        searchPlaceholder: "e.g. Siwa, Sinai, desert...",
      };

  if (loading) {
    return (
      <div className="trip-feed-state" role="status">
        {words.loading}
      </div>
    );
  }

  if (error) {
    return (
      <div className="trip-feed-state" role="alert">
        <p>{error}</p>
        <button
          className="auth-link"
          onClick={() => {
            setLoading(true);
            void load();
          }}
        >
          {words.retry}
        </button>
      </div>
    );
  }

  return (
    <div className="trip-feed">
      {filters && (
        <div className="trip-filters">
          <div className="trip-filters-head">
            <div className="section-mark">{words.filters}</div>
            {hasActiveFilter && (
              <button
                type="button"
                className="trip-filters-reset"
                onClick={resetFilters}
              >
                {words.reset}
              </button>
            )}
          </div>
          <div className="filter-grid">
            <label>
              {words.search}
              <input
                type="search"
                placeholder={words.searchPlaceholder}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <label>
              {rtl ? "الوجهة" : "Destination"}
              <select value={place} onChange={(e) => setPlace(e.target.value)}>
                <option value="">{words.allPlaces}</option>
                {places.map((p) => (
                  <option key={p.id} value={p.id}>
                    {rtl ? p.name_ar ?? p.name_en : p.name_en ?? p.name_ar}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {rtl ? "نوع التجربة" : "Experience"}
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">{words.allTypes}</option>
                {categories.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {words.minPrice}
              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                placeholder="0"
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
              />
            </label>
            <label>
              {words.maxPrice}
              <input
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                placeholder="10000"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
              />
            </label>
            <label>
              {words.fromDate}
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              {words.toDate}
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
            <label>
              {words.duration}
              <input
                type="number"
                min="1"
                step="1"
                placeholder="7"
                value={maxDuration}
                onChange={(e) => setMaxDuration(e.target.value)}
              />
            </label>
            <label>
              {rtl ? "مستوى الصعوبة" : "Difficulty"}
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
              >
                <option value="">{words.allLevels}</option>
                {difficulties.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="filter-check">
            <input
              type="checkbox"
              checked={onlyAvailable}
              onChange={(e) => setOnlyAvailable(e.target.checked)}
            />
            {words.available}
          </label>
        </div>
      )}

      {!compact && (
        <div className="section-mark trip-result-label">
          {words.results} · {visible.length}
        </div>
      )}
      {wishlistError && (
        <p className="wishlist-error" role="alert">
          {wishlistError}
        </p>
      )}

      {visible.length === 0 ? (
        <div className="trip-feed-state">
          <p>{hasActiveFilter ? words.emptyFiltered : words.empty}</p>
          <div className="trip-feed-empty-actions">
            {hasActiveFilter ? (
              <button
                type="button"
                className="secondary-button"
                onClick={resetFilters}
              >
                {words.reset}
              </button>
            ) : (
              <>
                <a
                  className="primary-button"
                  style={{ marginTop: 0 }}
                  href="https://m.me/egyptiandiscovery"
                  target="_blank"
                  rel="noreferrer"
                >
                  {words.whatsapp}
                  <span aria-hidden="true">{arrow}</span>
                </a>
                <Link
                  className="secondary-button"
                  href={`/destinations?lang=${language}`}
                >
                  {words.exploreDestinations}
                </Link>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className={`trip-card-grid ${compact ? "compact" : ""}`}>
          {visible.map((t) => {
            const p = t.destination_id
              ? destinationMap.get(t.destination_id)
              : undefined;
            const name = rtl
              ? t.name_ar ?? t.name_en
              : t.name_en ?? t.name_ar;
            const placeName = rtl
              ? p?.name_ar ?? p?.name_en
              : p?.name_en ?? p?.name_ar;
            const seats =
              t.capacity === null
                ? null
                : Math.max(0, t.capacity - t.allocated_seats);
            const bookingClosed = Boolean(
              now && t.booking_deadline_at && Date.parse(t.booking_deadline_at) < Date.parse(now)
            );
            const date = t.departure_at
              ? new Intl.DateTimeFormat(rtl ? "ar-EG-u-nu-latn" : "en-EG", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  timeZone: "Africa/Cairo",
                }).format(new Date(t.departure_at))
              : words.date;
            return (
              <article className="trip-card" key={t.id}>
                <div
                  className={`trip-card-art ${t.cover_url ? "has-photo" : ""}`}
                  style={t.cover_url ? { backgroundImage: `linear-gradient(135deg,#241e1a55,#241e1a44),url(${JSON.stringify(t.cover_url)})` } : undefined}
                >
                  <span>
                    {t.experience_type ??
                      (rtl ? "رحلة استكشاف" : "DISCOVERY TRIP")}
                  </span>
                  <button
                    type="button"
                    className="wishlist-button"
                    aria-pressed={savedIds.has(t.id)}
                    aria-label={
                      !userId
                        ? rtl
                          ? "سجّل الدخول لحفظ الرحلة"
                          : "Sign in to save this trip"
                        : savedIds.has(t.id)
                          ? rtl
                            ? "إزالة من المحفوظات"
                            : "Remove from saved trips"
                          : rtl
                            ? "حفظ الرحلة"
                            : "Save trip"
                    }
                    disabled={savingIds.has(t.id)}
                    onClick={() => void toggleSaved(t.id)}
                    title={
                      !userId
                        ? rtl
                          ? "سجّل الدخول لحفظ الرحلة"
                          : "Sign in to save this trip"
                        : savedIds.has(t.id)
                        ? rtl
                          ? "إزالة من المحفوظات"
                          : "Remove from saved trips"
                        : rtl
                          ? "حفظ الرحلة"
                          : "Save trip"
                    }
                  >
                    {savedIds.has(t.id) ? "♥" : "♡"}
                  </button>
                  {!t.cover_url && (
                    <i className="trip-card-no-photo">
                      {rtl ? "أضف صور الرحلة" : "Photos coming soon"}
                    </i>
                  )}
                </div>
                <Link
                  className="trip-card-copy"
                  href={`/trips/${t.slug}?lang=${language}`}
                >
                  <div className="trip-card-place">
                    {placeName ?? (rtl ? "مصر" : "EGYPT")}
                    {p?.governorate ? ` · ${p.governorate}` : ""}
                  </div>
                  <h3>{name ?? (rtl ? "رحلة جديدة" : "New journey")}</h3>
                  <p>
                    {t.story_ar && rtl
                      ? t.story_ar
                      : t.story_en ?? t.story_ar ?? ""}
                  </p>
                  <div className="trip-card-meta">
                    <span>{date}</span>
                    <b>
                      {words.from}{" "}
                      {formatEgp(t.price_piasters, rtl ? "ar-EG-u-nu-latn" : "en-EG")}
                    </b>
                  </div>
                  <div className="trip-card-bottom">
                    <span>
                      {bookingClosed
                        ? words.bookingClosed
                        : seats === null
                        ? ""
                        : seats > 0
                          ? `${seats} ${words.seats}`
                          : words.full}
                    </span>
                    <span>
                      {words.view} {arrow}
                    </span>
                  </div>
                </Link>
                {seats === 0 && !bookingClosed && <WaitlistAction tripId={t.id} ar={rtl} />}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
