"use client";

import { Children, isValidElement, useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";

const order = ["overview", "trips", "store", "loyalty", "profile"];
const englishLabels: Record<string, string> = {
  overview: "Overview",
  trips: "My trips",
  store: "Store orders",
  loyalty: "Wallet and rewards",
  profile: "Profile settings",
};
const arabicLabels: Record<string, string> = {
  overview: "نظرة عامة",
  trips: "رحلاتي",
  store: "طلبات المتجر",
  loyalty: "المحفظة والمكافآت",
  profile: "إعدادات الملف الشخصي",
};

export function AccountTabs({ children, ar }: { children: ReactNode; ar: boolean }) {
  const entries = useMemo(() => Children.toArray(children).flatMap((node, index) => {
    if (!isValidElement<{ "data-tab-group"?: string; "data-tab-label"?: string }>(node)) return [];
    const key = node.props["data-tab-group"] ?? "overview";
    return [{ key, node: <div key={node.key ?? index}>{node}</div> }];
  }), [children]);
  const tabs = useMemo(() => [...new Set(entries.map(({ key }) => key))]
    .sort((a, b) => (order.indexOf(a) < 0 ? order.length : order.indexOf(a)) - (order.indexOf(b) < 0 ? order.length : order.indexOf(b))), [entries]);
  const [active, setActive] = useState("overview");

  useEffect(() => {
    function syncLocation() {
      const url = new URL(window.location.href);
      const hash = url.hash.slice(1);
      const requested = hash.startsWith("booking-") ? "trips" : hash.startsWith("store-order-") ? "store" : url.searchParams.get("tab");
      if (requested && tabs.includes(requested)) {
        setActive(requested);
        if (hash) window.setTimeout(() => {
          const record = document.getElementById(hash);
          if (record instanceof HTMLDetailsElement) record.open = true;
          record?.scrollIntoView({ block: "start" });
        }, 100);
      } else setActive("overview");
    }
    syncLocation();
    window.addEventListener("popstate", syncLocation);
    window.addEventListener("hashchange", syncLocation);
    return () => {
      window.removeEventListener("popstate", syncLocation);
      window.removeEventListener("hashchange", syncLocation);
    };
  }, [tabs]);

  function selectTab(key: string) {
    setActive(key);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", key);
    url.hash = "";
    window.history.replaceState(null, "", url);
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, key: string) {
    const current = tabs.indexOf(key);
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (current + 1) % tabs.length
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (current - 1 + tabs.length) % tabs.length
        : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    const nextKey = tabs[next];
    selectTab(nextKey);
    document.getElementById(`account-tab-${nextKey}`)?.focus();
  }

  return (
    <div className="account-tabs">
      <div className="account-tabs-heading">
        <div>
          <span>{ar ? "لوحة التحكم الشخصية" : "PERSONAL DASHBOARD"}</span>
          <strong>{ar ? (arabicLabels[active] ?? active) : (englishLabels[active] ?? active)}</strong>
        </div>
        <small>{ar ? "اختر قسماً لإدارة تفاصيل حسابك" : "Choose a section to manage your account"}</small>
      </div>
      <nav className="account-tab-nav" role="tablist" aria-label={ar ? "أقسام الحساب" : "Account sections"}>
        {tabs.map((key) => <button
          id={`account-tab-${key}`}
          type="button"
          role="tab"
          aria-selected={active === key}
          aria-controls={`account-panel-${key}`}
          tabIndex={active === key ? 0 : -1}
          key={key}
          onClick={() => selectTab(key)}
          onKeyDown={(event) => onTabKeyDown(event, key)}
        >
          <span className="account-tab-index" aria-hidden="true">{String(tabs.indexOf(key) + 1).padStart(2, "0")}</span>
          {ar ? (arabicLabels[key] ?? key) : (englishLabels[key] ?? key)}
        </button>)}
      </nav>
      {tabs.map((key) => <div
        className="account-tab-panel"
        id={`account-panel-${key}`}
        role="tabpanel"
        aria-labelledby={`account-tab-${key}`}
        tabIndex={0}
        key={key}
        hidden={active !== key}
      >
        {entries.filter((entry) => entry.key === key).map((entry) => entry.node)}
      </div>)}
    </div>
  );
}
