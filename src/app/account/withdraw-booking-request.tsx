"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function WithdrawBookingRequest({ bookingId, ar }: { bookingId: string; ar: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function withdraw() {
    if (!window.confirm(ar ? "هل تريد سحب طلب الرحلة؟" : "Withdraw this trip request?")) return;
    setBusy(true);
    setError("");
    const { error: rpcError } = await createClient().rpc("customer_withdraw_booking_request", { p_booking_id: bookingId });
    if (rpcError) setError(ar ? "لم يعد بالإمكان سحب الطلب. حدّث الصفحة للتحقق من حالته." : "This request can no longer be withdrawn. Refresh to check its status.");
    else router.refresh();
    setBusy(false);
  }
  return <div className="booking-withdraw-action"><button type="button" className="secondary-button" disabled={busy} onClick={() => void withdraw()}>{busy ? (ar ? "جارٍ السحب…" : "Withdrawing…") : (ar ? "سحب طلب الرحلة" : "Withdraw trip request")}</button>{error && <small className="auth-error" role="alert">{error}</small>}</div>;
}
