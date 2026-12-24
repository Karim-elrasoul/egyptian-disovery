"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState } from "react";
import { AdminIcon } from "./admin-icon";
import { SignOutButton } from "./dashboard/sign-out";

const adminOptions = [
  { label: "Add a trip", detail: "Create a journey and set dates, price, seats, and details", href: "/admin/trips/new", keywords: "journey expedition publish create" },
  { label: "Edit trips", detail: "Manage published journeys and trip details", href: "/admin/trips", keywords: "journeys expedition dates price seats" },
  { label: "Add a destination", detail: "Create a destination for trips and the map", href: "/admin/destinations/new", keywords: "place region map create" },
  { label: "Manage destinations", detail: "Edit destination descriptions and locations", href: "/admin/destinations", keywords: "place region map" },
  { label: "Destination interest", detail: "See customer demand in Destinations", href: "/admin/destinations#interest", keywords: "demand votes interested destinations plan" },
  { label: "Review booking requests", detail: "Accept or reject trip reservations and verify payments", href: "/admin/bookings", keywords: "reservations requests approve reject payment" },
  { label: "View confirmed reservations", detail: "See paid and confirmed trip guests", href: "/admin/bookings/confirmed", keywords: "live bookings guests trip" },
  { label: "Manage customers and send announcements", detail: "Find customers or message a trip group", href: "/admin/customers", keywords: "message notification specific group travelers" },
  { label: "Add or edit store products", detail: "Manage outdoor store products, stock, and prices", href: "/admin/store/products", keywords: "gear item inventory delete" },
  { label: "Configure delivery fees and zones", detail: "Set delivery areas and prices for store orders", href: "/admin/store/products", keywords: "shipping delivery location fee zones" },
  { label: "Manage store orders", detail: "Review and update customer orders", href: "/admin/store/orders", keywords: "store delivery pickup" },
  { label: "Trip operations and guest lists", detail: "Prepare upcoming departures and view participants", href: "/admin/operations", keywords: "trip equipment itinerary guests" },
  { label: "Record trip attendance", detail: "Mark guests present for a departure", href: "/admin/attendance", keywords: "check in register" },
  { label: "Manage trip waitlist", detail: "Review travelers waiting for a place", href: "/admin/waitlist", keywords: "seats availability" },
  { label: "Send departure reminders", detail: "Prepare reminders for upcoming trips", href: "/admin/reminders", keywords: "notify message email" },
  { label: "Customer support requests", detail: "Review and respond to customer issues", href: "/admin/support", keywords: "help contact case" },
  { label: "View finance reports", detail: "Review trip and store transactions", href: "/admin/reports", keywords: "revenue income export" },
  { label: "Edit loyalty and wallet settings", detail: "Configure points and wallet redemption", href: "/admin/loyalty", keywords: "rewards balance points wallet" },
  { label: "Add a payment method", detail: "Create payment instructions for trips or the store", href: "/admin/payment-methods/new", keywords: "instapay bank vodafone cash transfer" },
  { label: "Manage payment instructions", detail: "Edit or remove available payment methods", href: "/admin/payment-methods", keywords: "instapay bank vodafone cash transfer delete" },
  { label: "Edit policies", detail: "Update customer-facing policies", href: "/admin/policies", keywords: "terms cancellation returns privacy" },
] as const;

const navGroups = [
  { title: "Workspace", items: [
    ["Overview", "/admin/dashboard", "grid"], ["Journeys", "/admin/trips", "mountain"],
    ["Destinations", "/admin/destinations", "pin"], ["Bookings", "/admin/bookings", "calendar"],
    ["Confirmed reservations", "/admin/bookings/confirmed", "clipboard"], ["Customers", "/admin/customers", "users"],
  ] },
  { title: "Operations", items: [
    ["Outdoor store", "/admin/store/products", "box"], ["Store orders", "/admin/store/orders", "clipboard"],
    ["Trip operations", "/admin/operations", "mountain"], ["Attendance", "/admin/attendance", "calendar"],
    ["Trip waitlist", "/admin/waitlist", "calendar"], ["Reminders", "/admin/reminders", "calendar"],
    ["Customer support", "/admin/support", "support"],
  ] },
  { title: "Management", items: [
    ["Finance reports", "/admin/reports", "chart"], ["Loyalty programme", "/admin/loyalty", "wallet"],
    ["Policies", "/admin/policies", "clipboard"], ["Payment instructions", "/admin/payment-methods", "wallet"],
  ] },
];

export function AdminNavigation({ displayName }: { displayName: string }) {
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const results = useMemo(() => normalizedQuery ? adminOptions.filter(option =>
    (option.label + " " + option.detail + " " + option.keywords).toLocaleLowerCase().includes(normalizedQuery)
  ).slice(0, 8) : [], [normalizedQuery]);
  if (pathname === "/admin" || pathname === "/admin/") return null;
  const activeHref = navGroups.flatMap(g => g.items).filter(([, href]) => pathname === href || pathname.startsWith(href + "/"))
    .sort((a, b) => b[1].length - a[1].length)[0]?.[1];
  return <>
    {open && <button className="agency-nav-overlay" aria-label="Close navigation" onClick={() => setOpen(false)} />}
    <aside className={"agency-sidebar" + (open ? " is-open" : "")}>
      <Link href="/admin/dashboard" className="agency-brand" onClick={() => setOpen(false)}>
        <Image src="/brand-mark.png" alt="" width={52} height={44} />
        <span><b>Egyptian Discovery</b><small>Agency workspace</small></span>
      </Link>
      <nav aria-label="Admin navigation">
        {navGroups.map(group => <div className="agency-nav-group" key={group.title}>
          <p>{group.title}</p>
          {group.items.map(([label, href, icon]) => <Link href={href} key={href}
            aria-current={activeHref === href ? "page" : undefined} onClick={() => setOpen(false)}>
            <AdminIcon name={icon}/><span>{label}</span>
          </Link>)}
        </div>)}
      </nav>
      <Link className="agency-site-link" href="/">View website <span>↗</span></Link>
    </aside>
    <header className="agency-topbar">
      <button className="agency-menu-toggle" aria-label="Open navigation" aria-expanded={open} onClick={() => setOpen(!open)}><AdminIcon name="menu"/></button>
      <div className="agency-search">
        <label><AdminIcon name="search"/><input value={query} onChange={e => setQuery(e.target.value)}
          onKeyDown={e => { if (e.key === "Escape") setQuery(""); if (e.key === "Enter" && results[0]) window.location.assign(results[0].href); }}
          placeholder="Search admin options" aria-label="Search admin options"/></label>
        {normalizedQuery && <div className="agency-search-results">
          {results.length ? results.map(option => <Link href={option.href} key={option.label} onClick={() => setQuery("")}>
            <b>{option.label}</b><small>{option.detail}</small>
          </Link>) : <p>No matching options</p>}
        </div>}
      </div>
      <details className="agency-profile"><summary><span className="agency-avatar">{displayName.slice(0, 1).toUpperCase()}</span>
        <span><b>{displayName}</b><small>Administrator</small></span><i>⌄</i></summary>
        <div><SignOutButton/></div>
      </details>
    </header>
  </>;
}