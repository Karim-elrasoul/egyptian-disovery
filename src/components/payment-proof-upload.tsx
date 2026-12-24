"use client";

import { useEffect, useState, type ChangeEvent } from "react";
import { createClient } from "@/lib/supabase/client";

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];

export function PaymentProofUpload({
  ownerId,
  kind,
  ar,
  onUploaded,
}: {
  ownerId: string;
  kind: "booking" | "store-order" | "refund" | "supplier-cost";
  ar: boolean;
  onUploaded: (path: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [path, setPath] = useState<string | null>(null);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    setError("");
    setPath(null);
    onUploaded(null);
    if (!ACCEPTED_TYPES.includes(file.type) || file.size > MAX_BYTES) {
      setError(ar ? "اختر صورة JPG أو PNG أو WebP أو AVIF بحجم أقصى 5 ميجابايت." : "Choose a JPG, PNG, WebP, or AVIF image up to 5 MB.");
      event.currentTarget.value = "";
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("sign_in_required");
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "-").slice(-40);
      const objectPath = `${auth.user.id}/${kind}/${ownerId}/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await supabase.storage.from("payment-proofs").upload(objectPath, file, { contentType: file.type, upsert: false });
      if (uploadError) throw uploadError;
      setPath(objectPath);
      onUploaded(objectPath);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      setError(message.includes("sign_in_required") ? (ar ? "سجّل الدخول لرفع الإثبات." : "Sign in to upload proof.") : (ar ? "تعذر رفع الصورة. تحقق من الاتصال وحاول مرة أخرى." : "The photo could not be uploaded. Check your connection and retry."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="payment-proof-upload">
      <label>{ar ? "صورة إثبات التحويل" : "Photo of the transfer receipt"}
        <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" required={!path} disabled={busy} onChange={(event) => void upload(event)} />
      </label>
      <small>{busy ? (ar ? "جارٍ رفع الصورة…" : "Uploading photo…") : path ? (ar ? "تم رفع صورة الإثبات." : "Proof photo uploaded.") : (ar ? "ارفع صورة واضحة للإيصال أو تأكيد التحويل (حتى 5 ميجابايت)." : "Upload a clear photo of the receipt or transfer confirmation (up to 5 MB).")}</small>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </div>
  );
}

export function PaymentProofImage({ path, alt = "Payment proof" }: { path: string | null | undefined; alt?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!path) return;
    let active = true;
    void createClient().storage.from("payment-proofs").createSignedUrl(path, 300).then(({ data, error }) => {
      if (!active) return;
      if (error || !data?.signedUrl) {
        setFailed(true);
      } else {
        setFailed(false);
        setUrl(data.signedUrl);
      }
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [path]);
  if (!path) return <p className="sensitive-note">No payment proof photo was attached.</p>;
  if (failed || !url) return <p className="sensitive-note">{failed ? "Payment proof could not be loaded." : "Loading payment proof…"}</p>;
  // eslint-disable-next-line @next/next/no-img-element -- dynamic signed Supabase storage URL
  return <a className="payment-proof-preview" href={url} target="_blank" rel="noreferrer"><img src={url} alt={alt} /><span>View full photo ↗</span></a>;
}
