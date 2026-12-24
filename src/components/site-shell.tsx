"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { NotificationBell } from "./notification-bell";
import { ScrollProgressBar } from "./scroll-effects";

export type Locale = "en" | "ar";

interface SiteHeaderProps {
  language: Locale;
  onToggleLanguage?: () => void;
  showCart?: boolean;
}

const shellCopy = {
  en: {
    brandTop: "EGYPTIAN",
    brandBottom: "DISCOVERY",
    nav: [
      { label: "Journeys", href: "/trips" },
      { label: "Destinations", href: "/destinations" },
      { label: "Our Approach", href: "/#approach" },
      { label: "Outdoor Store", href: "/store" },
    ],
    cart: "Cart",
    account: "Account",
    cta: "Find a Journey",
    languageToggle: "العربية",
    openMenu: "Open navigation menu",
    closeMenu: "Close navigation menu",
    footerTagline:
      "Small-group expeditions, desert camps, and local stories across Egypt.",
    footerExplore: "Explore",
    footerCompany: "Agency & Legal",
    footerContact: "Concierge",
    privacy: "Privacy Policy",
    terms: "Terms & Conditions",
    returns: "Store Returns",
    whatsapp: "Contact us on Messenger",
    copyright: "© Egyptian Discovery. Crafted for curious travellers.",
  },
  ar: {
    brandTop: "EGYPTIAN",
    brandBottom: "DISCOVERY",
    nav: [
      { label: "الرحلات", href: "/trips" },
      { label: "الوجهات", href: "/destinations" },
      { label: "طريقتنا", href: "/#approach" },
      { label: "متجر الرحلات", href: "/store" },
    ],
    cart: "السلة",
    account: "حسابي",
    cta: "اكتشف رحلة",
    languageToggle: "English",
    openMenu: "فتح القائمة",
    closeMenu: "إغلاق القائمة",
    footerTagline:
      "مغامرات بمجموعات صغيرة، مخيمات صحراوية، وحكايات محلية في أنحاء مصر.",
    footerExplore: "استكشف",
    footerCompany: "الوكالة والسياسات",
    footerContact: "تواصل مباشر",
    privacy: "سياسة الخصوصية",
    terms: "الشروط والأحكام",
    returns: "سياسة الاسترجاع",
    whatsapp: "تواصل معنا عبر ماسنجر",
    copyright: "© Egyptian Discovery · رحلات تتجاوز المألوف.",
  },
} as const;

function withLang(href: string, lang: Locale) {
  if (href.startsWith("/#")) return `${href}`;
  const sep = href.includes("?") ? "&" : "?";
  return `${href}${sep}lang=${lang}`;
}

export function SiteHeader({
  language,
  onToggleLanguage,
  showCart = false,
}: SiteHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountName, setAccountName] = useState<string | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  const rtl = language === "ar";
  const t = shellCopy[language];
  const nextLang: Locale = rtl ? "en" : "ar";

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = rtl ? "rtl" : "ltr";
  }, [language, rtl]);

  useEffect(() => {
    let active = true;
    const supabase = createClient();
    const loadAccountName = async () => {
      const { data } = await supabase.auth.getUser();
      if (!active) return;
      if (!data.user) {
        setAccountName(null);
        return;
      }
      const fallback = typeof data.user.user_metadata?.full_name === "string"
        ? data.user.user_metadata.full_name
        : null;
      setAccountName(fallback);
      const { data: profile } = await supabase
        .from("profiles")
        .select("full_name")
        .eq("id", data.user.id)
        .maybeSingle();
      if (active) setAccountName(profile?.full_name?.trim() || fallback || t.account);
    };
    void loadAccountName();
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        setAccountName(null);
        return;
      }
      const fallback = typeof session.user.user_metadata?.full_name === "string"
        ? session.user.user_metadata.full_name
        : null;
      setAccountName(fallback);
      window.setTimeout(() => { if (active) void loadAccountName(); }, 0);
    });
    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, [t.account]);

  useEffect(() => {
    if (!pathname || pathname.startsWith("/account")) return;
    const current = `${pathname}${window.location.search}${window.location.hash}`;
    window.sessionStorage.setItem("ed-return-after-auth", current);
  }, [pathname]);

  async function openAccount(event: React.MouseEvent<HTMLAnchorElement>) {
    if (accountName) return;
    event.preventDefault();
    const { data: { user } } = await createClient().auth.getUser();
    if (user) {
      router.push("/account");
      return;
    }
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (current.startsWith("/account")) {
      router.push("/account/login");
      return;
    }
    window.sessionStorage.setItem("ed-return-after-auth", current);
    router.push(`/account/login?next=${encodeURIComponent(current)}`);
  }

  const accountHref = accountName ? "/account" : "/account/login";

  const langHref = `${pathname || "/"}?lang=${nextLang}`;

  return (
    <>
      <ScrollProgressBar />
      <header className="site-shell-header">
        <Link
          className="site-shell-brand"
          href={language === "ar" ? "/?lang=ar" : "/"}
          aria-label="Egyptian Discovery"
        >
          <Image
            src="/brand-mark.png"
            alt=""
            width={52}
            height={36}
            className="site-shell-logo"
            priority
          />
          <span>
            {t.brandTop}
            <br />
            <b>{t.brandBottom}</b>
          </span>
        </Link>

        <nav
          className="site-shell-nav"
          aria-label={rtl ? "القائمة الرئيسية" : "Main navigation"}
        >
          {t.nav.map((item) => {
            const active =
              item.href !== "/#approach" && pathname?.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={withLang(item.href, language)}
                className={active ? "active" : undefined}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="site-shell-actions">
          <NotificationBell language={language} />
          {onToggleLanguage ? (
            <button
              type="button"
              className="site-shell-lang"
              onClick={onToggleLanguage}
            >
              {t.languageToggle}
            </button>
          ) : (
            <Link className="site-shell-lang" href={langHref}>
              {t.languageToggle}
            </Link>
          )}

          {showCart && (
            <Link
              className="site-shell-link"
              href={`/store/cart?lang=${language}`}
            >
              {t.cart}
            </Link>
          )}

          <Link className="site-shell-link" href={accountHref} onClick={openAccount}>
            {accountName || t.account}
          </Link>

          <Link
            className="site-shell-cta"
            href={`/trips?lang=${language}`}
          >
            {t.cta}
            <span aria-hidden="true">{rtl ? "↖" : "↗"}</span>
          </Link>

          <button
            type="button"
            className="site-shell-menu-btn"
            aria-label={menuOpen ? t.closeMenu : t.openMenu}
            aria-expanded={menuOpen}
            aria-controls="site-mobile-drawer"
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            {menuOpen ? "✕" : "☰"}
          </button>
        </div>
      </header>

      {menuOpen && (
        <div
          className="site-shell-backdrop"
          aria-hidden="true"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <nav
        id="site-mobile-drawer"
        className={`site-shell-drawer${menuOpen ? " open" : ""}`}
        aria-label={rtl ? "القائمة الرئيسية" : "Mobile navigation"}
        dir={rtl ? "rtl" : "ltr"}
      >
        {t.nav.map((item) => (
          <Link
            key={item.href}
            href={withLang(item.href, language)}
            onClick={() => setMenuOpen(false)}
          >
            <span>{item.label}</span>
            <span aria-hidden="true">{rtl ? "↖" : "↗"}</span>
          </Link>
        ))}
        {showCart && (
          <Link
            href={`/store/cart?lang=${language}`}
            onClick={() => setMenuOpen(false)}
          >
            <span>{t.cart}</span>
            <span aria-hidden="true">{rtl ? "↖" : "↗"}</span>
          </Link>
        )}
        <Link href={accountHref} onClick={(event) => { setMenuOpen(false); openAccount(event); }}>
          <span>{accountName || t.account}</span>
          <span aria-hidden="true">{rtl ? "↖" : "↗"}</span>
        </Link>
        <Link
          className="drawer-cta"
          href={`/trips?lang=${language}`}
          onClick={() => setMenuOpen(false)}
        >
          <span>{t.cta}</span>
          <span aria-hidden="true">{rtl ? "↖" : "↗"}</span>
        </Link>
      </nav>
    </>
  );
}

export function SiteFooter({ language }: { language: Locale }) {
  const rtl = language === "ar";
  const t = shellCopy[language];
  const router = useRouter();
  const [accountName, setAccountName] = useState<string | null>(null);
  useEffect(() => {
    const client = createClient();
    let active = true;
    const update = async (userId: string | null, fallback: string | null) => {
      if (!userId) { if (active) setAccountName(null); return; }
      if (active) setAccountName(fallback);
      const { data } = await client.from("profiles").select("full_name").eq("id", userId).maybeSingle();
      if (active) setAccountName(data?.full_name?.trim() || fallback || t.account);
    };
    void client.auth.getUser().then(({ data }) => update(data.user?.id ?? null, typeof data.user?.user_metadata?.full_name === "string" ? data.user.user_metadata.full_name : null));
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => { if (active) void update(session?.user.id ?? null, typeof session?.user.user_metadata?.full_name === "string" ? session.user.user_metadata.full_name : null); }, 0);
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [t.account]);
  async function openAccount(event: React.MouseEvent<HTMLAnchorElement>) {
    if (accountName) return;
    event.preventDefault();
    const { data: { user } } = await createClient().auth.getUser();
    if (user) { router.push("/account"); return; }
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    window.sessionStorage.setItem("ed-return-after-auth", current);
    router.push(`/account/login?next=${encodeURIComponent(current)}`);
  }

  return (
    <footer className="site-shell-footer" dir={rtl ? "rtl" : "ltr"}>
      <div className="site-shell-footer-grid">
        <div className="site-shell-footer-brand">
          <Link
            className="site-shell-brand"
            href={language === "ar" ? "/?lang=ar" : "/"}
          >
            <Image
              src="/brand-mark.png"
              alt=""
              width={52}
              height={36}
              className="site-shell-logo"
            />
            <span>
              {t.brandTop}
              <br />
              <b>{t.brandBottom}</b>
            </span>
          </Link>
          <p>{t.footerTagline}</p>
        </div>

        <div className="site-shell-footer-col">
          <h4>{t.footerExplore}</h4>
          <nav aria-label={t.footerExplore}>
            {t.nav.map((item) => (
              <Link key={item.href} href={withLang(item.href, language)}>
                {item.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="site-shell-footer-col">
          <h4>{t.footerCompany}</h4>
          <nav aria-label={t.footerCompany}>
            <Link href={`/policies/privacy-policy?lang=${language}`}>
              {t.privacy}
            </Link>
            <Link href={`/policies/terms-and-conditions?lang=${language}`}>
              {t.terms}
            </Link>
            <Link href={`/policies/store-returns?lang=${language}`}>
              {t.returns}
            </Link>
            <Link href={`/policies?lang=${language}`}>
              {rtl ? "كل السياسات" : "All Policies"}
            </Link>
          </nav>
        </div>

        <div className="site-shell-footer-col">
          <h4>{t.footerContact}</h4>
          <a
            href="https://m.me/egyptiandiscovery"
            target="_blank"
            rel="noreferrer"
          >
            {t.whatsapp}
          </a>
          <a href="tel:+201063022060" dir="ltr">
            +20 106 302 2060
          </a>
          <Link href={accountName ? "/account" : "/account/login"} onClick={openAccount}>
            {accountName || t.account}
          </Link>
        </div>
      </div>

      <div className="site-shell-footer-bottom">
        <span>{t.copyright}</span>
        <span dir="ltr">+20 106 302 2060</span>
      </div>
    </footer>
  );
}
