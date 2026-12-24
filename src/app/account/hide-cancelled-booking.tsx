"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";

export function HideCancelledBookingButton({ bookingId, ar }: { bookingId: string; ar: boolean }) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState("");

  function removeBooking() {
    const confirmed = window.confirm(ar
      ? "هل تريد إزالة هذا الحجز الملغي من حسابك؟ ستظل سجلات الحجز والدفع محفوظة."
      : "Remove this cancelled booking from your account? Booking and payment records will be retained.");
    if (!confirmed) return;

    setError("");
    startTransition(async () => {
      const { error: removalError } = await createClient().rpc("customer_hide_cancelled_booking", { p_booking_id: bookingId });
      if (removalError) {
        setError(ar ? "تعذرت إزالة الحجز. حدّث الصفحة وحاول مرة أخرى." : "Could not remove the booking. Refresh and try again.");
        return;
      }
      router.refresh();
    });
  }

  return <div className="account-cancelled-booking-remove">
    <button type="button" className="secondary-button" onClick={removeBooking} disabled={busy}>
      {busy ? (ar ? "جارٍ الإزالة…" : "Removing…") : (ar ? "إزالة الحجز الملغي من حسابي" : "Remove cancelled booking from my account")}
    </button>
    {error && <p className="auth-error" role="alert">{error}</p>}
  </div>;
}
