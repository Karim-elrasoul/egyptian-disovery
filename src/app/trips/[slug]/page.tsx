import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { createClient } from "@/lib/supabase/server";
import { BookingDeadlineGate } from "./booking-deadline-gate";

export const instant = false;
type Item = Record<string, unknown>;

function val(item: Item, key: string, language: "en" | "ar") {
  return String(
    item[language === "ar" ? `${key}_ar` : `${key}_en`] ??
      item[language === "ar" ? `${key}_en` : `${key}_ar`] ??
      ""
  );
}

export default async function TripDetail({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ lang?: string }>;
}) {
  const [{ slug }, { lang }] = await Promise.all([params, searchParams]);
  const ar = lang === "ar";
  const locale = ar ? "ar" : "en";

  let s;
  try {
    s = await createClient();
  } catch {
    return (
      <main className="trip-detail-page" dir={ar ? "rtl" : "ltr"} lang={locale}>
        <SiteHeader language={locale} showCart />
        <div className="catalog-main">
          <div className="trip-feed-state">
            {ar
              ? "تفاصيل الرحلات غير متصلة في هذه البيئة."
              : "Trip details are not connected in this environment."}
          </div>
        </div>
        <SiteFooter language={locale} />
      </main>
    );
  }

  const { data: trip, error } = await s
    .from("trips")
    .select(
      "id,slug,name_en,name_ar,story_en,story_ar,description_en,description_ar,experience_type,difficulty,departure_at,return_at,booking_deadline_at,price_piasters,capacity,allocated_seats,meeting_point_en,meeting_point_ar,transport_en,transport_ar,itinerary,requirements,destination_id"
    )
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle();

  if (error || !trip) notFound();

  const { data: tripPhotos } = await s
    .from("trip_media")
    .select("id,storage_path,alt_en,alt_ar,sort_order")
    .eq("trip_id", trip.id)
    .eq("media_kind", "image")
    .order("sort_order");
  const gallery = (tripPhotos ?? []).map((photo) => ({
    ...photo,
    url: s.storage.from("adventure-media").getPublicUrl(photo.storage_path).data.publicUrl,
  }));

  const { data: place } = trip.destination_id
    ? await s
        .from("destinations")
        .select("name_en,name_ar,governorate,city_or_area")
        .eq("id", trip.destination_id)
        .maybeSingle()
    : { data: null };

  type StoreSuggestion = {
    id: string;
    slug: string;
    name_en: string;
    name_ar: string;
    category: string | null;
    image_url: string | null;
    cover_url: string | null;
  };
  let storeSuggestions: StoreSuggestion[] = [];
  try {
    const { data: recommendationRows } = await s
      .from("trip_store_recommendations")
      .select("product_id,sort_order")
      .eq("trip_id", trip.id)
      .order("sort_order");
    const selectedIds = (recommendationRows ?? []).map((row) => row.product_id);
    if (selectedIds.length === 0) throw new Error("no_recommendations");
    const { data: products } = await s
      .from("store_products")
      .select("id,slug,name_en,name_ar,category,image_url")
      .eq("status", "published")
      .in("id", selectedIds);
    const productsById = new Map((products ?? []).map((product) => [product.id, product]));
    const selected = selectedIds
      .map((productId) => productsById.get(productId))
      .filter((product): product is NonNullable<typeof product> => Boolean(product));
    const photoByProduct = new Map<string, string>();
    if (selectedIds.length) {
      const { data: productPhotos } = await s
        .from("store_product_media")
        .select("product_id,storage_path")
        .in("product_id", selectedIds)
        .order("sort_order");
      for (const photo of productPhotos ?? []) {
        if (!photoByProduct.has(photo.product_id)) {
          photoByProduct.set(
            photo.product_id,
            s.storage.from("adventure-media").getPublicUrl(photo.storage_path).data.publicUrl
          );
        }
      }
    }
    storeSuggestions = selected.map((product) => ({
      ...product,
      cover_url: photoByProduct.get(product.id) ?? product.image_url,
    }));
  } catch {
    storeSuggestions = [];
  }

  const { data: bookingPolicies } = await s
    .from("legal_policies")
    .select("slug,version,title_en,title_ar,body_en,body_ar")
    .in("slug", ["trip-booking", "terms-and-conditions", "privacy-policy"])
    .eq("is_published", true);

  const t = trip as unknown as Item;
  const name = val(t, "name", locale);
  const story = val(t, "story", locale);
  const description = val(t, "description", locale);
  const meta = trip as unknown as { itinerary: unknown; requirements: unknown };
  const dateOpts: Intl.DateTimeFormatOptions = {
    dateStyle: "long",
    timeZone: "Africa/Cairo",
  };
  const date = trip.departure_at
    ? new Intl.DateTimeFormat(ar ? "ar-EG-u-nu-latn" : "en-EG", dateOpts).format(
        new Date(trip.departure_at)
      )
    : "";
  const end = trip.return_at
    ? new Intl.DateTimeFormat(ar ? "ar-EG-u-nu-latn" : "en-EG", dateOpts).format(
        new Date(trip.return_at)
      )
    : "";
  const piasters = BigInt(String(trip.price_piasters ?? 0));
  const price = `${new Intl.NumberFormat(ar ? "ar-EG-u-nu-latn" : "en-EG").format(piasters / BigInt(100))}.${String(piasters % BigInt(100)).padStart(2, "0")} ${ar ? "ج.م" : "EGP"}`;
  const availability =
    trip.capacity === null
      ? null
      : Math.max(0, trip.capacity - trip.allocated_seats);
  const itinerary = Array.isArray(meta.itinerary)
    ? (meta.itinerary as Item[])
    : [];
  const requirements = Array.isArray(meta.requirements)
    ? (meta.requirements as Item[])
    : [];

  return (
    <main className="trip-detail-page" dir={ar ? "rtl" : "ltr"} lang={locale}>
      <SiteHeader language={locale} showCart />
      <article className="trip-detail">
        <div className="section-mark">
          {ar ? "رحلة استكشاف" : "EGYPT DISCOVERY JOURNEY"}
        </div>
        <div className="trip-detail-place">
          {ar ? place?.name_ar ?? place?.name_en : place?.name_en ?? place?.name_ar}{" "}
          · {place?.governorate ?? "Egypt"}
        </div>
        <h1>{name}</h1>
        {story && <p className="trip-detail-story">{story}</p>}

        {gallery.length > 0 && (
          <section className="journey-gallery" aria-label={ar ? "صور الرحلة" : "Journey photos"}>
            {gallery.map((photo, index) => (
              <figure className={index === 0 ? "cover" : undefined} key={photo.id}>
                <Image
                  src={photo.url}
                  alt={(ar ? photo.alt_ar ?? photo.alt_en : photo.alt_en ?? photo.alt_ar) ?? name}
                  width={index === 0 ? 1600 : 800}
                  height={index === 0 ? 900 : 600}
                  unoptimized
                  priority={index === 0}
                />
              </figure>
            ))}
          </section>
        )}

        {storeSuggestions.length > 0 && (
          <section className="trip-detail-section trip-store-suggestions">
            <div className="suggestions-heading">
              <div>
                <div className="section-mark">
                  {ar ? "تجهيزات الرحلة" : "PACK FOR THE JOURNEY"}
                </div>
                <h2>{ar ? "قد تحتاجها في الرحلة" : "Suggested for this journey"}</h2>
              </div>
              <Link className="text-link" href={`/store?lang=${locale}`}>
                {ar ? "عرض كل المتجر" : "Explore the store"} <span aria-hidden="true">↗</span>
              </Link>
            </div>
            <div className="suggested-store-grid">
              {storeSuggestions.map((product) => (
                <Link
                  className="suggested-store-card"
                  href={`/store/${encodeURIComponent(product.slug)}?lang=${locale}`}
                  key={product.id}
                >
                  <div
                    className="suggested-store-image"
                    style={product.cover_url ? { backgroundImage: `url(${JSON.stringify(product.cover_url)})` } : undefined}
                  >
                    <span>{product.category ?? (ar ? "معدات خارجية" : "OUTDOOR GEAR")}</span>
                  </div>
                  <div className="suggested-store-copy">
                    <h3>{ar ? product.name_ar : product.name_en}</h3>
                    <span>{ar ? "عرض المنتج" : "View item"} <span aria-hidden="true">↗</span></span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        <div className="trip-facts">
          <div>
            <small>{ar ? "الموعد" : "DATES"}</small>
            <b>
              {date}
              {end && end !== date ? ` — ${end}` : ""}
            </b>
          </div>
          <div>
            <small>{ar ? "السعر للفرد" : "PRICE PER PARTICIPANT"}</small>
            <b>{price}</b>
          </div>
          <div>
            <small>{ar ? "المقاعد المتاحة" : "AVAILABLE SEATS"}</small>
            <b>
              {availability === null
                ? ar
                  ? "غير محدد"
                  : "To be confirmed"
                : availability}
            </b>
          </div>
          <div>
            <small>{ar ? "مستوى التحدي" : "DIFFICULTY"}</small>
            <b>{trip.difficulty ?? (ar ? "غير محدد" : "To be confirmed")}</b>
          </div>
        </div>

        {description && (
          <section className="trip-detail-section">
            <h2>{ar ? "عن الرحلة" : "The journey"}</h2>
            <p>{description}</p>
          </section>
        )}

        {itinerary.length > 0 && (
          <section className="trip-detail-section">
            <h2>{ar ? "برنامج الرحلة" : "Itinerary"}</h2>
            <ol className="itinerary-list">
              {itinerary.map((item, index) => (
                <li key={index}>
                  <b>{ar ? `اليوم ${index + 1}` : `Day ${index + 1}`}</b>
                  <span>{val(item, "activity", locale)}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        {requirements.length > 0 && (
          <section className="trip-detail-section">
            <h2>{ar ? "ما تحتاج معرفته" : "Before you go"}</h2>
            <ul>
              {requirements.map((item, index) => (
                <li key={index}>{val(item, "text", locale)}</li>
              ))}
            </ul>
          </section>
        )}

        {(trip.meeting_point_en || trip.meeting_point_ar) && (
          <section className="trip-detail-section">
            <h2>
              {ar ? "نقطة اللقاء والتنقل" : "Meeting point and transport"}
            </h2>
            <p>
              {ar
                ? trip.meeting_point_ar ?? trip.meeting_point_en
                : trip.meeting_point_en ?? trip.meeting_point_ar}
            </p>
            <p>
              {ar
                ? trip.transport_ar ?? trip.transport_en
                : trip.transport_en ?? trip.transport_ar}
            </p>
          </section>
        )}

        <section className="trip-detail-section">
          <h2>{ar ? "اطلب الحجز" : "Request a place"}</h2>
          <BookingDeadlineGate
            deadline={trip.booking_deadline_at}
            tripId={trip.id}
            slug={trip.slug}
            pricePiasters={String(trip.price_piasters ?? 0)}
            available={availability ?? 0}
            ar={ar}
            policies={(bookingPolicies ?? []).map((p) => ({
              slug: p.slug,
              version: p.version,
              title: ar ? p.title_ar ?? p.title_en : p.title_en ?? p.title_ar,
              body: ar ? p.body_ar ?? p.body_en : p.body_en ?? p.body_ar,
            }))}
          />
        </section>

        <Link className="text-link" href={`/trips?lang=${locale}`}>
          {ar ? "العودة إلى كل الرحلات" : "Back to all journeys"}
        </Link>
      </article>
      <SiteFooter language={locale} />
    </main>
  );
}
