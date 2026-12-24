"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

type CustomerOption = { id: string; full_name: string | null; email: string | null };
type TripOption = { id: string; name_en: string | null; name_ar: string | null; slug: string };

export function AnnouncementComposer({ customers, trips }: { customers: CustomerOption[]; trips: TripOption[] }) {
  const [audience, setAudience] = useState("all");
  const [customerId, setCustomerId] = useState("all");
  const [tripId, setTripId] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [titleAr, setTitleAr] = useState("");
  const [bodyEn, setBodyEn] = useState("");
  const [bodyAr, setBodyAr] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setError("");
    const supabase = createClient();
    const { data, error: sendError } = audience === "trip"
      ? await supabase.rpc("admin_send_trip_group_announcement", {
        p_trip_id: tripId,
        p_title_en: titleEn.trim(), p_title_ar: titleAr.trim(),
        p_body_en: bodyEn.trim(), p_body_ar: bodyAr.trim(),
      })
      : await supabase.rpc("admin_send_customer_announcement", {
      p_customer_id: audience === "all" ? null : customerId,
      p_title_en: titleEn.trim(),
      p_title_ar: titleAr.trim(),
      p_body_en: bodyEn.trim(),
      p_body_ar: bodyAr.trim(),
    });
    if (sendError) {
      setError(sendError.message.includes("not_authorized")
        ? "Your admin session is no longer authorized. Sign in again and retry."
        : "The announcement could not be sent. Check the text and try again.");
    } else {
      const count = Number(data ?? 0);
      setMessage(`Announcement sent to ${count} ${count === 1 ? "customer" : "customers"}${audience === "trip" ? " in this trip group" : ""}.`);
      setTitleEn(""); setTitleAr(""); setBodyEn(""); setBodyAr("");
    }
    setBusy(false);
  }

  return <section className="admin-panel announcement-composer">
    <div className="section-mark">CUSTOMER MESSAGES</div>
    <h2>Send an announcement</h2>
    <p>It appears in the customer notification feed. Email and device delivery follow each customer’s notification settings.</p>
    <form className="announcement-form" onSubmit={send}>
      <label>Send to
        <select value={audience} onChange={event => { setAudience(event.target.value); if (event.target.value === "customer") setCustomerId(customers[0]?.id ?? ""); }}>
          <option value="all">All customers</option>
          <option value="customer">One customer</option>
          <option value="trip">Customers in a trip group</option>
        </select>
      </label>
      {audience === "customer" && <label>Customer
        <select required value={customerId} onChange={event => setCustomerId(event.target.value)}>
          <option value="" disabled>Select a customer</option>
          {customers.map(customer => <option key={customer.id} value={customer.id}>{customer.full_name || customer.email || "Unnamed customer"}{customer.email ? ` · ${customer.email}` : ""}</option>)}
        </select>
      </label>}
      {audience === "trip" && <label>Trip group
        <select required value={tripId} onChange={event => setTripId(event.target.value)}>
          <option value="" disabled>Select a trip</option>
          {trips.map(trip => <option key={trip.id} value={trip.id}>{trip.name_en || trip.name_ar || trip.slug}</option>)}
        </select>
        <small>Only customers with a request or active booking for this trip will receive the message.</small>
      </label>}
      <div className="announcement-fields">
        <label>Title (English)<input value={titleEn} onChange={event => setTitleEn(event.target.value)} maxLength={120} required /></label>
        <label>Title (Arabic)<input value={titleAr} onChange={event => setTitleAr(event.target.value)} maxLength={120} dir="rtl" required /></label>
        <label>Message (English)<textarea value={bodyEn} onChange={event => setBodyEn(event.target.value)} maxLength={2000} rows={4} required /></label>
        <label>Message (Arabic)<textarea value={bodyAr} onChange={event => setBodyAr(event.target.value)} maxLength={2000} rows={4} dir="rtl" required /></label>
      </div>
      <button className="primary-button" type="submit" disabled={busy || customers.length === 0}>{busy ? "Sending…" : "Send announcement"}<span>↗</span></button>
      {message && <p className="announcement-success" role="status">{message}</p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
    </form>
  </section>;
}
