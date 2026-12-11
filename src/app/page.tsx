"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { TripFeed } from "@/components/trip-feed";

type Language = "en" | "ar";

const pageCopy = {
  en: {
    nav: ["Journeys", "Destinations", "Our approach", "Outdoor store"],
    language: "العربية", account: "Sign in", book: "Find a journey",
    overline: "EGYPTIAN DISCOVERY · FIELD NOTES 01",
    title: "Find your way\ninto Egypt.",
    intro: "A little farther from the crowds. A little closer to the place, the people, and the story.",
    explore: "Explore the journeys", destinations: "Browse destinations",
    ticker: ["WALK", "WANDER", "SWIM", "STAY AWHILE"],
    reasonLabel: "A DIFFERENT KIND OF GETAWAY",
    reasonTitle: "For the curious, the outdoorsy, and the let’s-see-where-this-goes.",
    reasonText: "We bring small groups together for thoughtful adventures across Egypt. Real places, good company, and room to take the long way around.",
    reasonLink: "How we travel",
    kindsLabel: "PICK A DIRECTION",
    kindsTitle: "The outside is calling.",
    kinds: ["Desert nights", "Trails & peaks", "Red Sea days", "Places less travelled"],
    kindsLink: "See the journeys",
    tripsLabel: "YOUR NEXT FIELD NOTE",
    tripsTitle: "Upcoming journeys",
    allTrips: "All journeys",
    destinationsLabel: "A MAP FULL OF MAYBES",
    destinationsTitle: "Egypt keeps a few secrets.",
    destinationsText: "Trace a path from the mountains to the sea. Find lesser-known places and the journeys that bring them to life.",
    destinationsLink: "Open the destination map",
    storyLabel: "THE EGYPTIAN DISCOVERY WAY",
    storyTitle: "Go slowly. Look closer. Come back with a story.",
    storyText: "We believe the best trips leave space for the unexpected. Our adventures are shaped around local knowledge, small groups, and the places that make Egypt extraordinary.",
    storeLabel: "GOOD GEAR, GOOD TO GO",
    storeTitle: "A few useful things for the way.",
    storeText: "Practical outdoor essentials for the journeys ahead.",
    storeLink: "Explore the outdoor store",
    contactLabel: "WHEN YOU’RE READY",
    contactTitle: "Let’s find your kind of Egypt.",
    contactText: "Tell us what you’re curious about. We’ll help you find a way in.",
    contactLink: "Talk to us on WhatsApp",
    footer: "Go where the road gets interesting.",
  },
  ar: {
    nav: ["الرحلات", "الوجهات", "طريقتنا", "متجر الرحلات"],
    language: "English", account: "دخول", book: "اكتشف رحلة",
    overline: "رحلات مصر · ملاحظات ميدانية ٠١",
    title: "اكتشف طريقك\nإلى مصر.",
    intro: "ابتعد قليلاً عن الزحام، واقترب أكثر من المكان وأهله وحكايته.",
    explore: "اكتشف الرحلات", destinations: "تصفّح الوجهات",
    ticker: ["امشِ", "اكتشف", "اسبح", "تمهّل"],
    reasonLabel: "مغامرة من نوع مختلف",
    reasonTitle: "للفضوليين ومحبي الطبيعة وكل من يقول: لنرَ إلى أين يقودنا الطريق.",
    reasonText: "نجمع مجموعات صغيرة في مغامرات مدروسة في أنحاء مصر. أماكن حقيقية، ورفقة طيبة، ووقت لاختيار الطريق الأطول.",
    reasonLink: "طريقتنا في السفر",
    kindsLabel: "اختر طريقك",
    kindsTitle: "الطبيعة تناديك.",
    kinds: ["ليالٍ صحراوية", "دروب وقمم", "أيام البحر الأحمر", "أماكن أقل شهرة"],
    kindsLink: "اكتشف الرحلات",
    tripsLabel: "حكايتك الميدانية القادمة",
    tripsTitle: "الرحلات القادمة",
    allTrips: "كل الرحلات",
    destinationsLabel: "خريطة مليئة بالاحتمالات",
    destinationsTitle: "في مصر أسرار صغيرة.",
    destinationsText: "ارسم طريقك من الجبال إلى البحر. اكتشف الأماكن الأقل شهرة والرحلات التي تمنحها الحياة.",
    destinationsLink: "افتح خريطة الوجهات",
    storyLabel: "بطريقتنا المصرية",
    storyTitle: "تمهّل. انظر عن قرب. عُد بحكاية.",
    storyText: "نؤمن أن أجمل الرحلات تترك مساحة لما لا نتوقعه. نصمم مغامراتنا حول المعرفة المحلية والمجموعات الصغيرة والأماكن التي تجعل مصر استثنائية.",
    storeLabel: "معدات مناسبة للطريق",
    storeTitle: "أشياء مفيدة لرحلتك القادمة.",
    storeText: "مستلزمات خارجية عملية للمغامرات القادمة.",
    storeLink: "اكتشف متجر الرحلات",
    contactLabel: "عندما تكون مستعداً",
    contactTitle: "لنجد مصر التي تناسبك.",
    contactText: "أخبرنا عما تود اكتشافه وسنساعدك في اختيار الطريق.",
    contactLink: "تواصل معنا على واتساب",
    footer: "اتبع الطريق حين يصبح أكثر إثارة.",
  },
} satisfies Record<Language, Record<string, string | string[]>>;

const tripImages = {
  hero: "https://images.unsplash.com/photo-1742496462383-990f244c9058?auto=format&fit=crop&w=1600&q=88",
  sand: "https://images.unsplash.com/photo-1695642351385-206661a00e72?auto=format&fit=crop&w=900&q=82",
  mountains: "https://images.unsplash.com/photo-1652375972258-1929f0160f25?auto=format&fit=crop&w=900&q=82",
  reef: "https://images.unsplash.com/photo-1700482323555-182b61c90794?auto=format&fit=crop&w=900&q=82",
};

export default function Home() {
  const [language, setLanguage] = useState<Language>("en");
  const [menuOpen, setMenuOpen] = useState(false);
  const copy = pageCopy[language];
  const rtl = language === "ar";
  const nav = copy.nav as string[];
  const kinds = copy.kinds as string[];
  const navLinks = [`/trips?lang=${language}`, `/destinations?lang=${language}`, "#approach", `/store?lang=${language}`];

  return (
    <main className="expedition-home" dir={rtl ? "rtl" : "ltr"} lang={language}>
      <header className="expedition-header">
        <Link className="expedition-brand" href="#top" aria-label="Egyptian Discovery home">
          <Image src="/brand-mark.png" alt="" width={66} height={44} priority />
          <span>EGYPTIAN<br /><b>DISCOVERY</b></span>
        </Link>
        <nav className="expedition-nav" aria-label={rtl ? "القائمة الرئيسية" : "Main navigation"}>
          {nav.map((item, index) => <Link key={item} href={navLinks[index]}>{item}</Link>)}
        </nav>
        <div className="expedition-actions">
          <button className="expedition-language" onClick={() => setLanguage(rtl ? "en" : "ar")}>{copy.language as string}</button>
          <Link className="expedition-account" href="/account/login">{copy.account as string}</Link>
          <Link className="expedition-cta" href={`/trips?lang=${language}`}>{copy.book as string}<span aria-hidden="true">↗</span></Link>
        </div>
        <button type="button" className="expedition-menu-button" aria-label={menuOpen ? (rtl ? "إغلاق القائمة" : "Close menu") : (rtl ? "فتح القائمة" : "Open menu")} aria-expanded={menuOpen} aria-controls="expedition-mobile-nav" onClick={() => setMenuOpen(value => !value)}>{menuOpen ? "×" : "☰"}</button>
      </header>
      <nav id="expedition-mobile-nav" className={`expedition-mobile-nav${menuOpen ? " open" : ""}`} aria-label={rtl ? "القائمة الرئيسية" : "Main navigation"} dir={rtl ? "rtl" : "ltr"}>
        {nav.map((item, index) => <Link key={item} href={navLinks[index]} onClick={() => setMenuOpen(false)}>{item}<span aria-hidden="true">↗</span></Link>)}
        <Link href="/account/login" onClick={() => setMenuOpen(false)}>{copy.account as string}<span aria-hidden="true">↗</span></Link>
        <button onClick={() => setLanguage(rtl ? "en" : "ar")}>{copy.language as string}</button>
      </nav>

      <section className="field-hero" id="top">
        <div className="field-copy">
          <span className="field-overline"><i />{copy.overline as string}</span>
          <h1>{copy.title as string}</h1>
          <p>{copy.intro as string}</p>
          <div className="field-actions">
            <Link className="field-primary" href={`/trips?lang=${language}`}>{copy.explore as string}<span aria-hidden="true">↗</span></Link>
            <Link className="field-secondary" href={`/destinations?lang=${language}`}>{copy.destinations as string}</Link>
          </div>
          <span className="field-coordinate">27° 10′ N &nbsp;·&nbsp; 30° 48′ E</span>
        </div>
        <div className="field-image-frame">
          <div className="field-image" style={{ backgroundImage: `url("${tripImages.hero}")` }} role="img" aria-label={rtl ? "واحة مصرية وسط الصحراء" : "An Egyptian oasis surrounded by desert"} />
          <span className="field-image-tag">WESTERN DESERT <i>·</i> EGYPT</span>
          <span className="field-image-index">01 <i>/</i> 04</span>
        </div>
        <div className="field-vertical-label">FIELD NOTES <span>✳</span> 2026</div>
      </section>

      <div className="field-ticker" aria-label={rtl ? "أنواع المغامرات" : "Adventure types"}>
        {(copy.ticker as string[]).map((word, index) => <span key={word}>{word}{index < 3 && <i aria-hidden="true">✳</i>}</span>)}
      </div>

      <section className="expedition-intro" id="approach">
        <div className="intro-title"><span className="expedition-kicker">{copy.reasonLabel as string}</span><h2>{copy.reasonTitle as string}</h2></div>
        <div className="intro-detail"><p>{copy.reasonText as string}</p><Link className="expedition-text-link" href="#story">{copy.reasonLink as string}<span aria-hidden="true">↗</span></Link></div>
      </section>

      <section className="kind-section">
        <div className="kind-heading"><div><span className="expedition-kicker">{copy.kindsLabel as string}</span><h2>{copy.kindsTitle as string}</h2></div><Link className="expedition-text-link" href={`/trips?lang=${language}`}>{copy.allTrips as string}<span aria-hidden="true">↗</span></Link></div>
        <div className="kind-grid">
          {kinds.map((kind, index) => <Link key={kind} className={`kind-card kind-card-${index + 1}`} href={`/trips?lang=${language}`}>
            <span className="kind-index">0{index + 1}</span><div><h3>{kind}</h3><span>{copy.kindsLink as string}<i aria-hidden="true">↗</i></span></div>
          </Link>)}
        </div>
      </section>

      <section className="upcoming-section" id="journeys">
        <div className="upcoming-heading"><div><span className="expedition-kicker">{copy.tripsLabel as string}</span><h2>{copy.tripsTitle as string}</h2></div><Link className="expedition-text-link" href={`/trips?lang=${language}`}>{copy.allTrips as string}<span aria-hidden="true">↗</span></Link></div>
        <TripFeed language={language} compact />
      </section>

      <section className="map-invite">
        <div className="map-image" style={{ backgroundImage: `url("${tripImages.sand}")` }} role="img" aria-label={rtl ? "كثبان رملية في سيوة" : "Sand dunes in Siwa, Egypt"}>
          <div className="map-pin"><span>EG</span><i>✳</i></div>
          <span className="map-image-caption">SIWA · 29° 12′ N</span>
        </div>
        <div className="map-copy"><span className="expedition-kicker">{copy.destinationsLabel as string}</span><h2>{copy.destinationsTitle as string}</h2><p>{copy.destinationsText as string}</p><Link className="field-primary" href={`/destinations?lang=${language}`}>{copy.destinationsLink as string}<span aria-hidden="true">↗</span></Link></div>
      </section>

      <section className="story-section" id="story">
        <div><span className="expedition-kicker">{copy.storyLabel as string}</span><h2>{copy.storyTitle as string}</h2></div>
        <p>{copy.storyText as string}</p>
      </section>

      <section className="gear-section">
        <div className="gear-images" aria-hidden="true"><div style={{ backgroundImage: `url("${tripImages.mountains}")` }} /><div style={{ backgroundImage: `url("${tripImages.reef}")` }} /></div>
        <div className="gear-copy"><span className="expedition-kicker">{copy.storeLabel as string}</span><h2>{copy.storeTitle as string}</h2><p>{copy.storeText as string}</p><Link className="field-primary" href={`/store?lang=${language}`}>{copy.storeLink as string}<span aria-hidden="true">↗</span></Link></div>
      </section>

      <section className="contact-panel" id="contact">
        <span className="expedition-kicker">{copy.contactLabel as string}</span><h2>{copy.contactTitle as string}</h2><p>{copy.contactText as string}</p>
        <a className="field-primary" href="https://wa.me/201063022060" target="_blank" rel="noreferrer">{copy.contactLink as string}<span aria-hidden="true">↗</span></a>
        <a className="contact-number" href="tel:+201063022060" dir="ltr">01063022060</a>
      </section>

      <footer className="expedition-footer">
        <Link className="expedition-brand" href="#top"><Image src="/brand-mark.png" alt="" width={60} height={40} /><span>EGYPTIAN<br /><b>DISCOVERY</b></span></Link>
        <p>{copy.footer as string}</p>
        <nav aria-label={rtl ? "روابط سريعة" : "Quick links"}><Link href={`/trips?lang=${language}`}>{nav[0]}</Link><Link href={`/destinations?lang=${language}`}>{nav[1]}</Link><Link href={`/store?lang=${language}`}>{nav[3]}</Link><Link href="/policies/privacy-policy">{rtl ? "الخصوصية" : "Privacy"}</Link></nav>
        <span className="footer-phone" dir="ltr">© Egyptian Discovery · 01063022060</span>
      </footer>
    </main>
  );
}
