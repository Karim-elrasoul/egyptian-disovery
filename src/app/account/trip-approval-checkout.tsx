"use client";

import { useState } from "react";
import { BookingIdUpload } from "./booking-id-upload";
import { PaymentSubmission } from "./payment-submission";

type Guest = { id: string; full_name: string };
type Method = {
  method: string;
  account_name_en: string;
  account_name_ar: string;
  destination_identifier: string;
  instructions_en: string;
  instructions_ar: string;
};

export function TripApprovalCheckout({
  bookingId,
  guests,
  requiresId,
  amountPiasters,
  walletBalance,
  methods,
  ar,
}: {
  bookingId: string;
  guests: Guest[];
  requiresId: boolean;
  amountPiasters: string;
  walletBalance: string;
  methods: Method[];
  ar: boolean;
}) {
  const [idComplete, setIdComplete] = useState(!requiresId);

  return (
    <section className="trip-approval-checkout">
      <h3>{ar ? "استكمال الحجز" : "Complete your trip booking"}</h3>
      <div className="trip-approval-checkout-grid">
        <div className="trip-approval-checkout-participant">
          <h4>{ar ? "هويات المشاركين" : "Participant ID photos"}</h4>
          {requiresId ? (
            <BookingIdUpload
              bookingId={bookingId}
              guests={guests}
              ar={ar}
              onUploaded={() => setIdComplete(true)}
            />
          ) : (
            <p className="payment-note" role="status">
              {ar ? "تم استلام صور الهوية المطلوبة." : "Required ID photos have been received."}
            </p>
          )}
        </div>
        <div className="trip-approval-checkout-payment">
          <h4>{ar ? "الدفع" : "Payment"}</h4>
          {!idComplete && (
            <p className="trip-payment-lock">
              {ar ? "ارفع صور الهوية لتفعيل الدفع." : "Upload the ID photos to enable payment."}
            </p>
          )}
          <PaymentSubmission
            bookingId={bookingId}
            amountPiasters={amountPiasters}
            walletBalance={walletBalance}
            methods={methods}
            ar={ar}
            disabled={!idComplete}
          />
        </div>
      </div>
    </section>
  );
}
