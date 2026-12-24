"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function DestinationInterest({ destinationId, initialInterested, signedIn, ar }: {
  destinationId: string; initialInterested: boolean; signedIn: boolean; ar: boolean;
}) {
  const router = useRouter();
  const [interested, setInterested] = useState(initialInterested);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function update() {
    if (!signedIn) {
      const next = window.location.pathname + window.location.search + "#interest";
      router.push(`/account/login?next=${encodeURIComponent(next)}`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const s = createClient();
      const { data: { user } } = await s.auth.getUser();
      if (!user) {
        router.push(`/account/login?next=${encodeURIComponent(window.location.pathname + window.location.search + "#interest")}`);
        return;
      }
      const result = interested
        ? await s.from("destination_interests").delete().eq("destination_id", destinationId).eq("customer_id", user.id)
        : await s.from("destination_interests").insert({ destination_id: destinationId, customer_id: user.id });
      if (result.error) throw result.error;
      setInterested(!interested);
      router.refresh();
    } catch {
      setError(ar ? "تعذر تحديث اهتمامك. قد تكون هناك رحلة جديدة لهذه الوجهة." : "Could not update your interest. A trip may have been scheduled for this destination.");
    } finally { setBusy(false); }
  }
  return <section className="destination-interest-panel" id="interest">
    <div className="section-mark">{ar ? "اهتم بهذه الوجهة" : "DESTINATION INTEREST"}</div>
    <h3>{ar ? "هل ترغب في زيارة هذا المكان؟" : "Interested in visiting?"}</h3>
    <p>{ar ? "أخبرنا باهتمامك لمساعدتنا في التخطيط لرحلات مستقبلية. هذا لا يحجز مقعداً." : "Let us know so we can plan future trips here. Expressing interest does not reserve a seat."}</p>
    <button className="secondary-button" type="button" onClick={() => void update()} disabled={busy} aria-pressed={interested}>
      {busy ? (ar ? "جارٍ التحديث…" : "Updating…") : interested ? (ar ? "إلغاء اهتمامي" : "Remove my interest") : (ar ? "أبدِ اهتمامك" : "I'm interested")}
    </button>
    {interested && <p role="status">{ar ? "تم تسجيل اهتمامك بهذه الوجهة." : "Your interest has been recorded."}</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
  </section>;
}
