"use client";

import { useEffect, useState } from "react";

type Theme = "light" | "dark";

export function ThemeControl() {
  const [theme, setTheme] = useState<Theme>("light");
  const [arabic, setArabic] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      const saved = localStorage.getItem("ed-theme");
      const current = saved === "dark" || saved === "light" ? saved : media.matches ? "dark" : "light";
      document.documentElement.dataset.theme = current;
      setTheme(current);
      setArabic(document.documentElement.lang === "ar");
    };
    sync();
    const observer = new MutationObserver(() => setArabic(document.documentElement.lang === "ar"));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    media.addEventListener("change", sync);
    window.addEventListener("storage", sync);
    return () => { observer.disconnect(); media.removeEventListener("change", sync); window.removeEventListener("storage", sync); };
  }, []);
  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    localStorage.setItem("ed-theme", next);
    document.documentElement.dataset.theme = next;
    setTheme(next);
  }
  const label = theme === "dark" ? (arabic ? "الوضع الفاتح" : "Light mode") : (arabic ? "الوضع الداكن" : "Dark mode");
  return <button type="button" className="theme-control" onClick={toggle} aria-label={label} title={label}>
    {theme === "dark" ? <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2"/></svg>
      : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 15.5A9 9 0 0 1 8.5 4 9 9 0 1 0 20 15.5Z"/></svg>}
    <span>{label}</span>
  </button>;
}
