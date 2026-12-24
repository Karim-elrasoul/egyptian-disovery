"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Reveal, useHeroParallax } from "@/components/scroll-effects";
import { SiteFooter, SiteHeader, type Locale } from "@/components/site-shell";
import { HomeTripSlider } from "@/components/home-trip-slider";
import { HomeLeaderboard } from "@/components/home-leaderboard";
import { DestinationMap } from "@/components/destination-map";
import { HomeFeaturedStore } from "@/components/home-featured-store";
import { createClient } from "@/lib/supabase/client";

type FeaturedTrip = {
  slug: string;
  name_en: string | null;
  name_ar: string | null;
  departure_at: string;
  price_piasters: number | null;
  destination_name_en: string | null;
  destination_name_ar: string | null;
  governorate: string | null;
  image_url: string | null;
};

const pageCopy = {
  en: {
    titleTag: "Egyptian Discovery — Modern Expeditions Across Egypt",
    badge: "CURATED EGYPTIAN EXPEDITIONS",
    titlePrefix: "Explore the\n",
    titleAccent: "Untamed Egypt.",
    intro:
      "Small-group expeditions led by local Bedouin trackers and mountaineers—farther from the crowds, closer to the desert, peaks, and sea.",
    explore: "Explore Journeys",
    destinations: "Browse Destinations",
    scrollCue: "Scroll to explore",
    featuredLabel: "NEXT DEPARTURE",
    featuredFallback: "See the journeys currently available",
    reasonLabel: "A DIFFERENT KIND OF GETAWAY",
    reasonTitle:
      "For the curious, the outdoorsy, and the let’s-see-where-this-goes.",
    reasonText:
      "We bring small groups together for thoughtful adventures across Egypt. Real places, unhurried schedules, and local knowledge you won’t find in a standard tour brochure.",
    reasonLink: "Browse destinations",
    pillars: [
      {
        num: "01",
        title: "Local Knowledge",
        text: "Every route is shaped with Bedouin trackers, Sinai mountaineers, and oasis hosts who know these landscapes by heart.",
      },
      {
        num: "02",
        title: "Small Groups",
        text: "Intimate groups mean flexible pacing, real conversations around the fire, and zero bus-tour rush.",
      },
      {
        num: "03",
        title: "Unhurried Pace",
        text: "We leave room for sunrise tea, unexpected detours, and quiet moments in places few travellers reach.",
      },
    ],
    allTrips: "View all journeys",
    tripsLabel: "NEXT DEPARTURES",
    tripsTitle: "Upcoming journeys",
    destinationsLabel: "DESTINATIONS ON THE MAP",
    destinationsTitle: "Find the places we go.",
    destinationsText: "Explore every destination currently published on Egyptian Discovery.",
    destinationsLink: "Explore Destinations",
    mapRegionalNote: "Regional pins are approximate until exact coordinates are added.",
    storeLabel: "FROM THE OUTDOOR STORE",
    storeTitle: "Gear worth taking along.",
    storeText: "A handpicked set of real products from our store, with current product photos and prices.",
    storeLink: "Visit Outdoor Store",
    contactLabel: "PLAN YOUR TRIP",
    contactTitle: "Let’s find your kind of Egypt.",
    contactText:
      "Not sure which route fits your dates or pace? Message our team directly on Messenger and we’ll help you choose.",
    contactLink: "Talk to us on Messenger",
  },
  ar: {
    titleTag: "Egyptian Discovery — رحلات استكشافية حديثة في مصر",
    badge: "رحلات استكشافية مصرية مختارة",
    titlePrefix: "اكتشف\n",
    titleAccent: "مصر البرّية.",
    intro:
      "رحلات بمجموعات صغيرة بصحبة مرشدين محليين — أبعد عن الزحام، وأقرب إلى الصحراء والجبال والبحر والحكايات الحقيقية.",
    explore: "استكشف الرحلات",
    destinations: "تصفّح الوجهات",
    scrollCue: "اسحب للاستكشاف",
    featuredLabel: "المغادرة القادمة",
    featuredFallback: "تعرّف على الرحلات المتاحة حالياً",
    reasonLabel: "مغامرة من نوع مختلف",
    reasonTitle:
      "للفضوليين ومحبي الطبيعة وكل من يقول: لنرَ إلى أين يقودنا الطريق.",
    reasonText:
      "نجمع مجموعات صغيرة في مغامرات مدروسة في أنحاء مصر. أماكن حقيقية، وإيقاع هادئ، ومعرفة محلية لن تجدها في البرامج السياحية التقليدية.",
    reasonLink: "تصفّح الوجهات",
    pillars: [
      {
        num: "٠١",
        title: "معرفة محلية أصيلة",
        text: "كل مسار يُصمم بالتعاون مع أدلاء البدو ومتسلقي سيناء ومضيفي الواحات الذين يعرفون هذه الأرض عن قرب.",
      },
      {
        num: "٠٢",
        title: "مجموعات صغيرة",
        text: "عدد محدود يضمن مرونة في الحركة، وأجواء دافئة حول النار، وتجربة بعيدة تماماً عن زحام الحافلات.",
      },
      {
        num: "٠٣",
        title: "سفر بلا عجلة",
        text: "نترك مساحة لشاي الشروق، والتوقفات العفوية، ولحظات السكون في أماكن قلّما يصلها المسافرون.",
      },
    ],
    allTrips: "كل الرحلات",
    tripsLabel: "المغادرات القادمة",
    tripsTitle: "الرحلات القادمة",
    destinationsLabel: "الوجهات على الخريطة",
    destinationsTitle: "تعرّف على الأماكن التي نزورها.",
    destinationsText: "استكشف الوجهات المنشورة حالياً على موقع Egyptian Discovery.",
    destinationsLink: "استكشف الوجهات",
    mapRegionalNote: "المواقع الإقليمية تقريبية حتى إضافة الإحداثيات الدقيقة.",
    storeLabel: "من متجر الرحلات",
    storeTitle: "معدات ترافقك في الطريق.",
    storeText: "مجموعة مختارة من المنتجات المتاحة في متجرنا، بصورها وأسعارها الحالية.",
    storeLink: "زيارة متجر الرحلات",
    contactLabel: "خطّط لرحلتك",
    contactTitle: "لنجد مصر التي تناسبك.",
    contactText:
      "لست متأكداً أي مسار يناسب موعدك أو مستواك؟ راسل فريقنا مباشرة على ماسنجر وسنساعدك في الاختيار.",
    contactLink: "تواصل معنا على ماسنجر",
  },
} as const;

export default function Home() {
  const [language, setLanguage] = useState<Locale>("en");
  const [featuredTrip, setFeaturedTrip] = useState<FeaturedTrip | null>(null);
  const scrollY = useHeroParallax();
  const rtl = language === "ar";
  const copy = pageCopy[language];
  const arrow = rtl ? "↖" : "↗";

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("lang") === "ar") {
      queueMicrotask(() => setLanguage("ar"));
    }
  }, []);

  useEffect(() => {
    document.title = copy.titleTag;
  }, [copy.titleTag]);

  useEffect(() => {
    let active = true;
    async function loadFeaturedTrip() {
      try {
        const supabase = createClient();
        const { data: trip } = await supabase
          .from("trips")
          .select("id,slug,name_en,name_ar,departure_at,price_piasters,destination_id")
          .eq("status", "published")
          .not("departure_at", "is", null)
          .gte("departure_at", new Date().toISOString())
          .order("departure_at", { ascending: true })
          .limit(1)
          .maybeSingle();

        if (!trip || !active) return;
        const [{ data: destination }, { data: media }] = await Promise.all([
          trip.destination_id
            ? supabase.from("destinations").select("name_en,name_ar,governorate").eq("id", trip.destination_id).maybeSingle()
            : Promise.resolve({ data: null }),
          supabase.from("trip_media").select("storage_path").eq("trip_id", trip.id).eq("media_kind", "image").order("sort_order").limit(1),
        ]);
        const storagePath = media?.[0]?.storage_path;
        const imageUrl = storagePath ? supabase.storage.from("adventure-media").getPublicUrl(storagePath).data.publicUrl : null;
        if (active) {
          setFeaturedTrip({
            slug: trip.slug,
            name_en: trip.name_en,
            name_ar: trip.name_ar,
            departure_at: trip.departure_at!,
            price_piasters: trip.price_piasters,
            destination_name_en: destination?.name_en ?? null,
            destination_name_ar: destination?.name_ar ?? null,
            governorate: destination?.governorate ?? null,
            image_url: imageUrl,
          });
        }
      } catch {
        if (active) setFeaturedTrip(null);
      }
    }
    void loadFeaturedTrip();
    return () => { active = false; };
  }, []);

  return (
    <main
      className="expedition-home"
      dir={rtl ? "rtl" : "ltr"}
      lang={language}
    >
      <SiteHeader
        language={language}
        onToggleLanguage={() => setLanguage(rtl ? "en" : "ar")}
        showCart
      />

      <section className="ed-hero-dark" id="top">
        <div
          className="ed-hero-bg"
          aria-hidden="true"
          style={{
            backgroundImage: 'url("https://images.unsplash.com/photo-1742496462383-990f244c9058?auto=format&fit=crop&w=1600&q=88")',
            transform: `translate3d(0, ${scrollY * 0.22}px, 0) scale(${1 + scrollY * 0.0003})`,
          }}
        />
        <div className="ed-hero-overlay" aria-hidden="true" />

        <div className="ed-hero-inner">
          <div className="ed-hero-copy">
            <span className="ed-hero-badge">
              <i aria-hidden="true" />
              {copy.badge}
            </span>
            <h1>
              {copy.titlePrefix}
              <em>{copy.titleAccent}</em>
            </h1>
            <p className="ed-hero-lead">{copy.intro}</p>

            <div className="ed-hero-actions">
              <Link className="ed-btn-primary" href={`/trips?lang=${language}`}>
                {copy.explore}
                <span aria-hidden="true">{arrow}</span>
              </Link>
              <Link
                className="ed-btn-glass"
                href={`/destinations?lang=${language}`}
              >
                {copy.destinations}
              </Link>
            </div>

          </div>

          <div
            className="ed-hero-visual"
            style={{
              transform: `translate3d(0, ${-scrollY * 0.08}px, 0)`,
            }}
          >
            <Link
              className="ed-hero-card"
              href={featuredTrip ? `/trips/${featuredTrip.slug}?lang=${language}` : `/trips?lang=${language}`}
            >
              <div
                className="ed-hero-img"
                style={{
                  backgroundImage: `url("${featuredTrip?.image_url || "https://images.unsplash.com/photo-1695642351385-206661a00e72?auto=format&fit=crop&w=1200&q=84"}")`,
                }}
                role="img"
                aria-label={
                  featuredTrip
                    ? (rtl ? featuredTrip.name_ar ?? featuredTrip.name_en ?? "رحلة قادمة" : featuredTrip.name_en ?? featuredTrip.name_ar ?? "Upcoming journey")
                    : (rtl ? "رحلات مصر" : "Journeys in Egypt")
                }
              />
              <div className="ed-hero-scrim" aria-hidden="true" />
              <span className="ed-hero-float">{featuredTrip ? new Intl.DateTimeFormat(rtl ? "ar-EG-u-nu-latn" : "en-EG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo" }).format(new Date(featuredTrip.departure_at)) : (rtl ? "موسم ٢٠٢٧" : "2027 SEASON")}</span>
              <div className="ed-hero-caption">
                <small>{featuredTrip ? [rtl ? featuredTrip.destination_name_ar ?? featuredTrip.destination_name_en : featuredTrip.destination_name_en ?? featuredTrip.destination_name_ar, featuredTrip.governorate].filter(Boolean).join(" · ") : copy.featuredLabel}</small>
                <b>{featuredTrip ? (rtl ? featuredTrip.name_ar ?? featuredTrip.name_en : featuredTrip.name_en ?? featuredTrip.name_ar) : copy.featuredFallback}</b>
              </div>
            </Link>
          </div>
        </div>

        <a href="#journeys" className="ed-scroll-cue">
          <span>{copy.scrollCue}</span>
          <span aria-hidden="true">↓</span>
        </a>
      </section>

      <HomeLeaderboard language={language} />

      <section className="ed-upcoming-band" id="journeys">
        <div className="ed-upcoming-inner">
          <Reveal className="ed-section-head">
            <div>
              <span className="expedition-kicker">{copy.tripsLabel}</span>
              <h2>{copy.tripsTitle}</h2>
            </div>
            <Link className="text-link" href={`/trips?lang=${language}`}>
              {copy.allTrips}
              <span aria-hidden="true">{arrow}</span>
            </Link>
          </Reveal>
          <HomeTripSlider language={language} />
        </div>
      </section>

      <section className="ed-section" style={{ paddingTop: 0 }}>
        <Reveal variant="scale">
          <div className="ed-map-band">
            <div className="ed-map-visual">
              <DestinationMap language={language} regionalNote={copy.mapRegionalNote} />
            </div>
            <div className="ed-map-copy">
              <span className="expedition-kicker">{copy.destinationsLabel}</span>
              <h2>{copy.destinationsTitle}</h2>
              <p>{copy.destinationsText}</p>
              <Link className="ed-btn-primary" href={`/destinations?lang=${language}`}>
                {copy.destinationsLink}
                <span aria-hidden="true">{arrow}</span>
              </Link>
            </div>
          </div>
        </Reveal>
      </section>

      <HomeFeaturedStore language={language} title={copy.storeTitle} intro={copy.storeText} storeLink={copy.storeLink} />

      <section className="ed-section" id="approach">
        <Reveal className="ed-approach-grid">
          <div>
            <span className="expedition-kicker">{copy.reasonLabel}</span>
            <h2>{copy.reasonTitle}</h2>
          </div>
          <div className="ed-approach-copy">
            <p>{copy.reasonText}</p>
            <Link className="text-link" href={`/destinations?lang=${language}`}>
              {copy.reasonLink}
              <span aria-hidden="true">{arrow}</span>
            </Link>
          </div>
        </Reveal>
        <div className="ed-pillars">
          {copy.pillars.map((pillar, idx) => (
            <Reveal key={pillar.num} delay={idx * 110}>
              <article className="ed-pillar-card">
                <span className="ed-pillar-num">{pillar.num}</span>
                <h3>{pillar.title}</h3>
                <p>{pillar.text}</p>
              </article>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="ed-contact-band" id="contact">
        <Reveal>
          <span className="expedition-kicker">{copy.contactLabel}</span>
          <h2>{copy.contactTitle}</h2>
          <p>{copy.contactText}</p>
          <div className="ed-contact-actions">
            <a
              className="ed-btn-gold"
              href="https://m.me/egyptiandiscovery"
              target="_blank"
              rel="noreferrer"
            >
              {copy.contactLink}
              <span aria-hidden="true">{arrow}</span>
            </a>
            <a className="ed-phone-pill" href="tel:+201063022060" dir="ltr">
              +20 106 302 2060
            </a>
          </div>
        </Reveal>
      </section>

      <SiteFooter language={language} />
    </main>
  );
}
