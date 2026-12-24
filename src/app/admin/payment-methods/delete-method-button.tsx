"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export function DeletePaymentMethodButton({ scope, method }: { scope: "trips" | "store"; method: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    if (!window.confirm(`Delete the ${method.replaceAll("_", " ")} payment method? Customers will no longer be able to select it.`)) return;
    setBusy(true);
    setError("");
    const { error: deleteError } = await createClient().rpc("admin_delete_payment_method", {
      p_scope: scope,
      p_method: method,
      p_reason: "Removed by admin from payment instructions",
    });
    setBusy(false);
    if (deleteError) {
      setError("Could not delete payment method.");
      return;
    }
    router.refresh();
  }

  return <span className="payment-method-delete-wrap">
    <button type="button" className="admin-delete-payment-method" onClick={remove} disabled={busy}>{busy ? "Deleting…" : "Delete"}</button>
    {error && <small role="alert">{error}</small>}
  </span>;
}
