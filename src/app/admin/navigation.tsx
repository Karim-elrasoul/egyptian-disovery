"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState } from "react";

const links = [
  ["Overview", "/admin/dashboard"],
  ["Journeys", "/admin/trips"],
  ["Destinations", "/admin/destinations"],
  ["Destination interest", "/admin/destination-interest"],
  ["Bookings and payments", "/admin/bookings"],
  ["Confirmed reservations", "/admin/bookings/confirmed"],
  ["Customers", "/admin/customers"],
  ["Outdoor store", "/admin/store/products"],
  ["Store orders", "/admin/store/orders"],
  ["Trip operations", "/admin/operations"],
  ["Attendance", "/admin/attendance"],
  ["Trip waitlist", "/admin/waitlist"],
  ["Departure reminders", "/admin/reminders"],
  ["Customer support", "/admin/support"],
  ["Finance reports", "/admin/reports"],
  ["Loyalty programme", "/admin/loyalty"],
  ["Policies", "/admin/policies"],
  ["Payment instructions", "/admin/payment-methods"],
] as const;

const adminOptions = [
  { label: "Add a trip", detail: "Create a journey and set dates, price, seats, and details", href: "/admin/trips/new", keywords: "journey expedition publish create" },
  { label: "Edit trips", detail: "Manage published journeys and trip details", href: "/admin/trips", keywords: "journeys expedition dates price seats" },
  { label: "Add a destination", detail: "Create a destination for trips and the map", href: "/admin/destinations/new", keywords: "place region map create" },
  { label: "Manage destinations", detail: "Edit destination descriptions and locations", href: "/admin/destinations", keywords: "place region map" },
  { label: "Destination interest", detail: "See customer demand for future trips", href: "/admin/destination-interest", keywords: "demand votes interested destinations plan" },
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

export function AdminNavigation() {
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const results = useMemo(() => {
    if (!normalizedQuery) return [];
    return adminOptions
      .filter((option) => `${option.label} ${option.detail} ${option.keywords}`.toLocaleLowerCase().includes(normalizedQuery))
      .slice(0, 8);
  }, [normalizedQuery]);

  if (pathname === "/admin" || pathname === "/admin/") return null;

  return (
    <header className="admin-global-shell">
      <div className="admin-global-top">
        <Link href="/admin/dashboard" className="admin-global-brand">
          <Image src="/brand-mark.png" alt="" width={46} height={38} />
          <span><b>EGYPTIAN</b><strong>DISCOVERY</strong></span>
        </Link>
        <div className="admin-global-search-wrap">
          <label className="admin-global-search">
            <span aria-hidden="true">⌕</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setQuery("");
                if (event.key === "Enter" && results[0]) window.location.assign(results[0].href);
              }}
              placeholder="Search admin options"
              aria-label="Search admin options"
              role="combobox"
              aria-expanded={Boolean(normalizedQuery)}
              aria-controls="admin-option-results"
            />
          </label>
          {normalizedQuery && (
            <div className="admin-option-results" id="admin-option-results" role="listbox" aria-label="Matching admin options">
              {results.length ? results.map((option) => (
                <Link href={option.href} key={option.label} role="option" onClick={() => setQuery("")}>
                  <strong>{option.label}</strong>
                  <span>{option.detail}</span>
                </Link>
              )) : <p>No matching admin options</p>}
            </div>
          )}
        </div>
      </div>
      <nav className="admin-global-links" aria-label="Admin dashboard">
        {links.map(([label, href]) => (
          <Link key={href} href={href} aria-current={pathname === href || (href !== "/admin/dashboard" && pathname.startsWith(`${href}/`)) ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
