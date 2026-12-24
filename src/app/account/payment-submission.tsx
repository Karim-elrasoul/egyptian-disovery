"use client";
import { FormEvent, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { PaymentProofUpload } from "@/components/payment-proof-upload";
import { useRouter } from "next/navigation";

type Method = { method: string; account_name_en: string; account_name_ar: string; destination_identifier: string; instructions_en: string; instructions_ar: string };
function amountLabel(piasters: string, ar: boolean) {
  const value = BigInt(piasters);
  return `${new Intl.NumberFormat(ar ? "ar-EG-u-nu-latn" : "en-EG").format(value / 100n)}.${String(value % 100n).padStart(2, "0")} ${ar ? "ج.م" : "EGP"}`;
}

export function PaymentSubmission({ bookingId, amountPiasters, walletBalance="0", methods, ar, disabled=false }: { bookingId: string; amountPiasters: string; walletBalance?:string; methods: Method[]; ar: boolean; disabled?:boolean }) {
  const router=useRouter();
  const [method, setMethod] = useState(methods[0]?.method ?? "");
  const [proofPath, setProofPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [walletUse,setWalletUse]=useState("0");
  const due=BigInt(amountPiasters);const available=BigInt(walletBalance);const walletAmount=/^\d+(?:\.\d{1,2})?$/.test(walletUse)?(()=>{const [p,f=""]=walletUse.split(".");return BigInt(p)*100n+BigInt(f.padEnd(2,"0"))})():0n;const remainder=due-walletAmount;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if(walletAmount<0n||walletAmount>available||walletAmount>due){setError(ar?"قيمة المحفظة تتجاوز الرصيد أو المبلغ المستحق.":"Wallet amount exceeds your balance or the amount due.");return}
    if (remainder>0n&&!proofPath) { setError(ar ? "ارفع صورة إثبات التحويل أولاً." : "Upload a photo of the transfer receipt first."); return; }
    setBusy(true); setError("");
    try {
      const storageKey = `payment-submission:${bookingId}`;
      let key = sessionStorage.getItem(storageKey);
      if (!key) { key = crypto.randomUUID(); sessionStorage.setItem(storageKey, key); }
      const { data, error: rpcError } = await createClient().rpc("customer_pay_booking_from_wallet", {
        p_booking_id: bookingId, p_amount_piasters:walletAmount.toString(), p_method: method, p_evidence_path: proofPath, p_idempotency_key: key,
      });
      if (rpcError) throw rpcError;
      setStatus(BigInt(String(data??0))===0n?"confirmed":"submitted"); sessionStorage.removeItem(storageKey);router.refresh();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      setError(message.includes("payment_deadline_passed") ? (ar ? "انتهى الموعد المحدد. تواصل مع الوكالة لمعرفة الخطوة التالية." : "The payment deadline has passed. Contact the agency for next steps.") : (ar ? "تعذر تسجيل الدفع. تحقق من صورة الإثبات وحاول مرة أخرى." : "Payment could not be submitted. Check the proof photo and retry."));
    } finally { setBusy(false); }
  }

  if (status) return <div className="payment-note" role="status"><b>{status==="confirmed"?(ar?"تم تأكيد الحجز والدفع من المحفظة.":"Booking confirmed and paid from your wallet."):(ar ? "تم إرسال صورة إثبات الدفع للتحقق." : "Payment proof photo submitted for agency review.")}</b></div>;
  return <form className="payment-submission" onSubmit={submit}>
    <fieldset className="trip-payment-fields" disabled={disabled}>
    <div className="request-total"><span>{ar ? "المبلغ المطلوب كاملاً" : "Full amount due"}</span><b>{amountLabel(amountPiasters, ar)}</b></div>
    <label>{ar?"المبلغ من المحفظة (اختياري)":"Pay from wallet (optional)"}<input inputMode="decimal" value={walletUse} onChange={e=>setWalletUse(e.target.value)}/></label><small>{ar?`الرصيد المتاح: ${amountLabel(walletBalance,ar)} · المتبقي: ${remainder>=0n?amountLabel(remainder.toString(),ar):"—"}`:`Available: ${amountLabel(walletBalance,ar)} · Remaining: ${remainder>=0n?amountLabel(remainder.toString(),ar):"—"}`}</small>
    {remainder===0n&&walletAmount>0n?<button className="primary-button" disabled={busy}>{busy?(ar?"جارٍ الدفع…":"Paying…"):(ar?"الدفع بالكامل من المحفظة":"Pay full amount from wallet")}<span>↗</span></button>:methods.length === 0 ? <div className="booking-unavailable"><b>{ar ? "تعليمات الدفع غير متاحة بعد." : "Payment instructions are not available yet."}</b><span>{ar ? "ستظهر عند إعداد الوكالة لطريقة دفع معتمدة." : "The agency must configure a payment method first."}</span></div> : <>
      <label>{ar ? "طريقة الدفع" : "Payment method"}<select required value={method} onChange={event => setMethod(event.target.value)}>{methods.map(item => <option value={item.method} key={item.method}>{item.method.replaceAll("_", " ")}</option>)}</select></label>
      {methods.filter(item => item.method === method).map(item => <div className="payment-instructions" key={item.method}><b>{ar ? item.account_name_ar : item.account_name_en}</b><strong dir="ltr">{item.destination_identifier}</strong><p>{ar ? item.instructions_ar : item.instructions_en}</p></div>)}
      <PaymentProofUpload ownerId={bookingId} kind="booking" ar={ar} onUploaded={setProofPath} />
      <button className="primary-button" disabled={busy || walletAmount>0n&&walletAmount>available || !proofPath}>{busy ? (ar ? "جارٍ الإرسال…" : "Submitting…") : (ar ? "إرسال الدفع للتحقق" : "Submit payment for verification")}<span>↗</span></button>
    </>}
    </fieldset>
    {error && <p className="auth-error" role="alert">{error}</p>}
  </form>;
}
