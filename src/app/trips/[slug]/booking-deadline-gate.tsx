"use client";

import { useEffect, useState } from "react";
import { BookingRequestForm } from "./booking-request-form";

type Policy = { slug: string; version: string; title: string; body: string };

export function BookingDeadlineGate({
  deadline,
  tripId,
  slug,
  pricePiasters,
  available,
  ar,
  policies,
}: {
  deadline: string | null;
  tripId: string;
  slug: string;
  pricePiasters: string;
  available: number;
  ar: boolean;
  policies: Policy[];
}) {
  const [state, setState] = useState<"checking" | "open" | "closed">("checking");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const deadlineTime = deadline ? Date.parse(deadline) : Number.POSITIVE_INFINITY;
      setState(deadlineTime < Date.now() ? "closed" : "open");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [deadline]);

  if (state === "checking") {
    return <div className="booking-unavailable" role="status">{ar ? "جارٍ التحقق من موعد الحجز…" : "Checking booking availability…"}</div>;
  }

  if (state === "closed") {
    return (
      <div className="booking-unavailable">
        <b>{ar ? "انتهى الحجز لهذا الموعد." : "Booking has closed for this departure."}</b>
        <span>{ar ? "تواصل معنا للاستفسار عن موعد قادم." : "Contact us to ask about a future departure."}</span>
        <a href="https://m.me/egyptiandiscovery" target="_blank" rel="noreferrer">
          {ar ? "تواصل عبر ماسنجر" : "Message us on Messenger"} ↗
        </a>
      </div>
    );
  }

  return (
    <BookingRequestForm
      tripId={tripId}
      slug={slug}
      pricePiasters={pricePiasters}
      available={available}
      ar={ar}
      policies={policies}
    />
  );
}
