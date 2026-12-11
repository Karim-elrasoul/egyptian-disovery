"use client";

import Image from "next/image";
import { useState } from "react";

type Language = "en" | "ar";

const copy = {
  en: {
    eyebrow: "A different side of Egypt",
    title: "The way out is closer than you think.",
    intro: "Walk quieter trails. Wake up under open skies. Find the Egypt that stays with you.",
    explore: "Explore the journeys", discover: "Made for the curious",
    body: "Small-group adventures, thoughtfully planned around the places and people that make Egypt extraordinary.",
    nav: ["Journeys", "Places", "Our story"],
    note: "Our first journeys are being prepared. Check back soon.",
    section: "Go beyond the familiar", contact: "Start a conversation",
    contactBody: "Tell us what kind of Egypt you want to find. We’ll help you get there.",
    footer: "Made for the long way around.", language: "العربية",
  },
  ar: {
    eyebrow: "اكتشف جانباً مختلفاً من مصر",
    title: "المغامرة أقرب مما تتخيل.",
    intro: "امشِ في دروب هادئة. استيقظ تحت سماء مفتوحة. اكتشف مصر التي تبقى في الذاكرة.",
    explore: "اكتشف الرحلات", discover: "للباحثين عن الاكتشاف",
    body: "رحلات جماعية صغيرة، نخطط لها بعناية لتعرّفك على الأماكن والناس الذين يجعلون مصر استثنائية.",
    nav: ["الرحلات", "الوجهات", "قصتنا"],
    note: "نعمل حالياً على تجهيز أولى رحلاتنا. تابعنا قريباً.",
    section: "اكتشف ما وراء المألوف", contact: "ابدأ حواراً",
    contactBody: "أخبرنا عن مصر التي ترغب في اكتشافها، وسنساعدك في الوصول إليها.",
    footer: "لمن يختار الطريق الأجمل.", language: "English",
  },
} satisfies Record<Language, Record<string, string | string[]>>;

export default function Home() {
  const [language, setLanguage] = useState<Language>("en");
  const t = copy[language];
  const rtl = language === "ar";

  return (
    <main dir={rtl ? "rtl" : "ltr"} lang={language}>
      <header className="site-header">
        <a className="brand" href="#home" aria-label="Egypt Adventure home">
          <Image src="/Minimalist_Hiker_Mountain_Sunset_Logo-removebg-preview1.png" alt="" width={54} height={54} priority />
          <span>EGYPT<br /><b>DISCOVERY</b></span>
        </a>
        <nav className="desktop-nav" aria-label="Main navigation">
          {(t.nav as string[]).map((item, i) => <a key={item} href={["#journeys", "#places", "#story"][i]}>{item}</a>)}
        </nav>
        <button className="language-switch" onClick={() => setLanguage(rtl ? "en" : "ar")} aria-label="Change language">{t.language as string}</button>
      </header>

      <section className="hero" id="home">
        <div className="hero-art" aria-hidden="true">
          <div className="sun" /><div className="ridge ridge-back" /><div className="ridge ridge-front" />
          <div className="trail-line" />
          <div className="coordinates">27° 10′ N<br />30° 48′ E</div>
          <div className="art-label">FIELD NOTES&nbsp; / &nbsp;EGYPT</div>
        </div>
        <div className="hero-copy">
          <div className="eyebrow"><span />{t.eyebrow as string}</div>
          <h1>{t.title as string}</h1>
          <p>{t.intro as string}</p>
          <a className="primary-button" href="#journeys">{t.explore as string}<span aria-hidden="true">↗</span></a>
          <div className="scroll-note"><span>01</span><i />{rtl ? "تابع للاستكشاف" : "SCROLL TO EXPLORE"}</div>
        </div>
        <div className="hero-index">01 — 03</div>
      </section>

      <section className="manifesto" id="story">
        <div className="section-mark">{rtl ? "رحلات مصممة بعناية" : "THOUGHTFULLY MADE JOURNEYS"}</div>
        <div className="manifesto-copy">
          <h2>{t.discover as string}<span className="period">.</span></h2>
          <p>{t.body as string}</p>
          <a className="text-link" href="#places">{rtl ? "اعرف قصتنا" : "A little about us"}<span>↗</span></a>
        </div>
        <div className="manifesto-number">01<span>/</span>04</div>
      </section>

      <section className="journeys" id="journeys">
        <div className="journeys-head"><div><div className="section-mark">{rtl ? "الخطوة التالية" : "YOUR NEXT GOOD STORY"}</div><h2>{t.section as string}<span className="period">.</span></h2></div><span className="journeys-count">{rtl ? "قريباً" : "COMING SOON"}</span></div>
        <div className="empty-state">
          <div className="compass">✳</div>
          <p>{t.note as string}</p>
          <span>{rtl ? "نجهّز تجارب محلية أصيلة" : "Real places. Real people. No rush."}</span>
        </div>
      </section>

      <section className="contact" id="places">
        <div><div className="section-mark">{rtl ? "لنخطط معاً" : "LET’S FIND YOUR EGYPT"}</div><h2>{t.contact as string}<span className="period">.</span></h2><p>{t.contactBody as string}</p></div>
        <a className="contact-arrow" href="mailto:hello@egyptdiscovery.example" aria-label={t.contact as string}>↗</a>
      </section>

      <footer><a className="footer-brand" href="#home">ED<span>✳</span></a><span>{t.footer as string}</span><span>EGYPT&nbsp; · &nbsp;31°E</span></footer>
    </main>
  );
}
