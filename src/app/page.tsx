"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Reveal, useHeroParallax } from "@/components/scroll-effects";
import { SiteFooter, SiteHeader, type Locale } from "@/components/site-shell";
import { TripFeed } from "@/components/trip-feed";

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
    stats: [
      { value: "Max 14", label: "Travellers per group" },
      { value: "4 Regions", label: "Desert, Sinai, Nile & Red Sea" },
      { value: "100%", label: "Locally guided routes" },
    ],
    heroTag: "WESTERN DESERT · EGYPT",
    heroCaption: "Where the horizon opens up",
    heroFloat: "2027 SEASON LIVE",
    ticker: [
      "DESERT CAMPS",
      "SINAI TRAILS",
      "RED SEA REEFS",
      "HIDDEN OASES",
      "SMALL GROUPS",
    ],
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
    kindsLabel: "PICK A DIRECTION",
    kindsTitle: "The outside is calling.",
    allTrips: "View all journeys",
    kinds: [
      {
        title: "Desert Nights",
        tag: "WHITE DESERT & SIWA",
        query: "desert",
      },
      {
        title: "Trails & Peaks",
        tag: "SINAI HIGHLANDS",
        query: "mountain",
      },
      {
        title: "Red Sea Days",
        tag: "DAHAB & SOUTH",
        query: "sea",
      },
      {
        title: "Places Less Travelled",
        tag: "OASES & NILE",
        query: "oasis",
      },
    ],
    kindsLink: "Explore routes",
    tripsLabel: "NEXT DEPARTURES",
    tripsTitle: "Upcoming journeys",
    destinationsLabel: "A MAP FULL OF MAYBES",
    destinationsTitle: "Egypt keeps a few secrets.",
    destinationsText:
      "Trace a path from the high granite peaks of Sinai to the salt lakes of Siwa and the reefs of the south.",
    destinationsLink: "Explore Destinations",
    mapCaption: "SIWA OASIS · WESTERN DESERT",
    storeLabel: "GOOD GEAR, GOOD TO GO",
    storeTitle: "Practical essentials for the way.",
    storeText:
      "Field-tested outdoor gear, hydration bottles, and desert-ready packs curated for our expeditions.",
    storeLink: "Visit Outdoor Store",
    contactLabel: "PLAN YOUR TRIP",
    contactTitle: "Let’s find your kind of Egypt.",
    contactText:
      "Not sure which route fits your dates or pace? Message our team directly on WhatsApp and we’ll help you choose.",
    contactLink: "Talk to us on WhatsApp",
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
    stats: [
      { value: "١٤ فرداً", label: "الحد الأقصى للمجموعة" },
      { value: "٤ أقاليم", label: "الصحراء، سيناء، النيل والبحر الأحمر" },
      { value: "١٠٠٪", label: "مسارات بقيادة محلية" },
    ],
    heroTag: "الصحراء الغربية · مصر",
    heroCaption: "حيث ينفتح الأفق على المجهول",
    heroFloat: "موسم ٢٠٢٧ متاح",
    ticker: [
      "مخيمات صحراوية",
      "دروب سيناء",
      "شعاب البحر الأحمر",
      "واحات مخفية",
      "مجموعات صغيرة",
    ],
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
    kindsLabel: "اختر اتجاهك",
    kindsTitle: "الطبيعة تناديك.",
    allTrips: "كل الرحلات",
    kinds: [
      {
        title: "ليالٍ صحراوية",
        tag: "الصحراء البيضاء وسيوة",
        query: "desert",
      },
      {
        title: "دروب وقمم",
        tag: "مرتفعات سيناء",
        query: "mountain",
      },
      {
        title: "أيام البحر الأحمر",
        tag: "دهب والجنوب",
        query: "sea",
      },
      {
        title: "أماكن أقل شهرة",
        tag: "الواحات والنيل",
        query: "oasis",
      },
    ],
    kindsLink: "اكتشف المسارات",
    tripsLabel: "المغادرات القادمة",
    tripsTitle: "الرحلات القادمة",
    destinationsLabel: "خريطة مليئة بالاحتمالات",
    destinationsTitle: "في مصر أسرار تستحق الاكتشاف.",
    destinationsText:
      "ارسم طريقك من قمم جرانيت سيناء الشاهقة إلى بحيرات الملح في سيوة وشعاب الجنوب.",
    destinationsLink: "استكشف الوجهات",
    mapCaption: "واحة سيوة · الصحراء الغربية",
    storeLabel: "معدات مناسبة للطريق",
    storeTitle: "مستلزمات عملية لرحلتك القادمة.",
    storeText:
      "معدات خارجية مجرّبة ومستلزمات أساسية مختارة بعناية لتناسب مغامراتك.",
    storeLink: "زيارة متجر الرحلات",
    contactLabel: "خطّط لرحلتك",
    contactTitle: "لنجد مصر التي تناسبك.",
    contactText:
      "لست متأكداً أي مسار يناسب موعدك أو مستواك؟ راسل فريقنا مباشرة على واتساب وسنساعدك في الاختيار.",
    contactLink: "تواصل معنا على واتساب",
  },
} as const;

const photos = {
  hero: "https://images.unsplash.com/photo-1742496462383-990f244c9058?auto=format&fit=crop&w=1600&q=88",
  desert:
    "https://images.unsplash.com/photo-1695642351385-206661a00e72?auto=format&fit=crop&w=900&q=82",
  mountains:
    "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=900&q=82",
  sea: "https://images.unsplash.com/photo-1700482323555-182b61c90794?auto=format&fit=crop&w=900&q=82",
  oasis:
    "https://images.unsplash.com/photo-1539768942893-daf53e448371?auto=format&fit=crop&w=900&q=82",
  map: "https://images.unsplash.com/photo-1652375972258-1929f0160f25?auto=format&fit=crop&w=1200&q=84",
  gear1:
    "https://images.unsplash.com/photo-1501555088652-021faa106b9b?auto=format&fit=crop&w=900&q=82",
  gear2:
    "https://images.unsplash.com/photo-1551632811-561732d1e306?auto=format&fit=crop&w=900&q=82",
};

const kindPhotos = [photos.desert, photos.mountains, photos.sea, photos.oasis];

export default function Home() {
  const [language, setLanguage] = useState<Locale>("en");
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
            backgroundImage: `url("${photos.hero}")`,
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

            <div className="ed-hero-stats">
              {copy.stats.map((stat) => (
                <div className="ed-hero-stat" key={stat.label}>
                  <strong>{stat.value}</strong>
                  <span>{stat.label}</span>
                </div>
              ))}
            </div>
          </div>

          <div
            className="ed-hero-visual"
            style={{
              transform: `translate3d(0, ${-scrollY * 0.08}px, 0)`,
            }}
          >
            <div className="ed-hero-card">
              <div
                className="ed-hero-img"
                style={{ backgroundImage: `url("${photos.hero}")` }}
                role="img"
                aria-label={
                  rtl
                    ? "واحة مصرية وسط الصحراء"
                    : "An Egyptian oasis surrounded by desert"
                }
              />
              <div className="ed-hero-scrim" aria-hidden="true" />
              <span className="ed-hero-float">{copy.heroFloat}</span>
              <div className="ed-hero-caption">
                <small>{copy.heroTag}</small>
                <b>{copy.heroCaption}</b>
              </div>
            </div>
          </div>
        </div>

        <a href="#approach" className="ed-scroll-cue">
          <span>{copy.scrollCue}</span>
          <span aria-hidden="true">↓</span>
        </a>
      </section>

      <div
        className="ed-marquee"
        aria-label={rtl ? "أنواع المغامرات" : "Expedition highlights"}
      >
        {[0, 1].map((dup) => (
          <div className="ed-marquee-track" key={dup} aria-hidden={dup === 1}>
            {copy.ticker.map((word) => (
              <span className="ed-marquee-item" key={`${dup}-${word}`}>
                {word}
                <i aria-hidden="true">✦</i>
              </span>
            ))}
          </div>
        ))}
      </div>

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

      <section className="ed-kinds-band">
        <div className="ed-kinds-inner">
          <Reveal className="ed-section-head">
            <div>
              <span className="expedition-kicker">{copy.kindsLabel}</span>
              <h2>{copy.kindsTitle}</h2>
            </div>
            <Link className="text-link" href={`/trips?lang=${language}`}>
              {copy.allTrips}
              <span aria-hidden="true">{arrow}</span>
            </Link>
          </Reveal>

          <div className="ed-kind-grid">
            {copy.kinds.map((kind, index) => (
              <Reveal key={kind.query} delay={index * 100} variant="scale">
                <Link
                  className="ed-kind-card"
                  href={`/trips?q=${kind.query}&lang=${language}`}
                >
                  <div
                    className="ed-kind-bg"
                    style={{ backgroundImage: `url("${kindPhotos[index]}")` }}
                    aria-hidden="true"
                  />
                  <div className="ed-kind-top">
                    <span className="ed-kind-index">0{index + 1}</span>
                    <span className="ed-kind-tag">{kind.tag}</span>
                  </div>
                  <div className="ed-kind-bottom">
                    <h3>{kind.title}</h3>
                    <span>
                      {copy.kindsLink}
                      <i aria-hidden="true">{arrow}</i>
                    </span>
                  </div>
                </Link>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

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
          <Reveal delay={120}>
            <TripFeed language={language} compact />
          </Reveal>
        </div>
      </section>

      <section className="ed-section" style={{ paddingTop: 0 }}>
        <Reveal variant="scale">
          <div className="ed-map-band">
            <div
              className="ed-map-visual"
              style={{ backgroundImage: `url("${photos.map}")` }}
              role="img"
              aria-label={
                rtl ? "كثبان رملية في سيوة" : "Sand dunes in Siwa, Egypt"
              }
            >
              <div className="ed-map-pin">EG</div>
              <span className="ed-map-caption">{copy.mapCaption}</span>
            </div>
            <div className="ed-map-copy">
              <span className="expedition-kicker">
                {copy.destinationsLabel}
              </span>
              <h2>{copy.destinationsTitle}</h2>
              <p>{copy.destinationsText}</p>
              <Link
                className="ed-btn-primary"
                href={`/destinations?lang=${language}`}
              >
                {copy.destinationsLink}
                <span aria-hidden="true">{arrow}</span>
              </Link>
            </div>
          </div>
        </Reveal>
      </section>

      <section className="ed-gear-band">
        <div className="ed-gear-inner">
          <Reveal variant="left">
            <div className="ed-gear-collage" aria-hidden="true">
              <div style={{ backgroundImage: `url("${photos.gear1}")` }} />
              <div style={{ backgroundImage: `url("${photos.gear2}")` }} />
            </div>
          </Reveal>
          <Reveal variant="right" delay={120}>
            <div className="ed-gear-copy">
              <span className="expedition-kicker">{copy.storeLabel}</span>
              <h2>{copy.storeTitle}</h2>
              <p>{copy.storeText}</p>
              <Link
                className="ed-btn-primary"
                href={`/store?lang=${language}`}
              >
                {copy.storeLink}
                <span aria-hidden="true">{arrow}</span>
              </Link>
            </div>
          </Reveal>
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
              href="https://wa.me/201063022060"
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
