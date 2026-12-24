"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { PaymentProofUpload } from "@/components/payment-proof-upload";

type Method = {
  method: string;
  account_name_en: string;
  account_name_ar: string;
  destination_identifier: string;
  instructions_en: string;
  instructions_ar: string;
};
type FulfillmentMethod = "pickup" | "delivery";

const methodLabel = (method: string, ar: boolean) => {
  const labels: Record<string, [string, string]> = {
    instapay: ["InstaPay", "إنستاباي"],
    vodafone_cash: ["Vodafone Cash", "فودافون كاش"],
    cash_on_pickup: ["Cash on pickup", "الدفع نقداً عند الاستلام"],
    cash_on_delivery: ["Cash on delivery", "الدفع نقداً عند التوصيل"],
  };
  return labels[method]?.[ar ? 1 : 0] ?? method.replaceAll("_", " ");
};

export function StorePaymentSubmission({
  orderId,
  amountPiasters,
  walletBalance = "0",
  fulfillmentMethod,
  methods,
  ar,
}: {
  orderId: string;
  amountPiasters: string;
  walletBalance?: string;
  fulfillmentMethod: FulfillmentMethod;
  methods: Method[];
  ar: boolean;
}) {
  const cashMethod = fulfillmentMethod === "pickup" ? "cash_on_pickup" : "cash_on_delivery";
  const eligibleMethods = methods
    .filter(item => ["instapay", "vodafone_cash", cashMethod].includes(item.method))
    .sort((a, b) => ["instapay", "vodafone_cash", cashMethod].indexOf(a.method) - ["instapay", "vodafone_cash", cashMethod].indexOf(b.method));
  const [method, setMethod] = useState(eligibleMethods[0]?.method ?? "");
  const [proofPath, setProofPath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [submittedMethod, setSubmittedMethod] = useState("");
  const [error, setError] = useState("");
  const [walletUse, setWalletUse] = useState("0");
  const isCash = method === "cash_on_pickup" || method === "cash_on_delivery";
  const due=BigInt(amountPiasters);const available=BigInt(walletBalance);const walletAmount=/^\d+(?:\.\d{1,2})?$/.test(walletUse)?(()=>{const [p,f=""]=walletUse.split(".");return BigInt(p)*100n+BigInt(f.padEnd(2,"0"))})():0n;const remaining=due-walletAmount;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if(!/^\d+(?:\.\d{1,2})?$/.test(walletUse)||walletAmount>available||walletAmount>due){setError(ar?"قيمة المحفظة تتجاوز الرصيد أو المبلغ المستحق.":"Wallet amount exceeds your balance or amount due.");return}
    if (remaining>0n && !isCash && !proofPath) {
      setError(ar ? "ارفع صورة إثبات التحويل أولاً." : "Upload a photo of the transfer receipt first.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const keyName = `store-payment:${orderId}`;
      let key = sessionStorage.getItem(keyName);
      if (!key) { key = crypto.randomUUID(); sessionStorage.setItem(keyName, key); }
      const { data, error: rpcError } = await createClient().rpc("customer_pay_store_order_from_wallet", {
        p_order_id: orderId,
        p_amount_piasters: walletAmount.toString(),
        p_method: method,
        p_proof_path: isCash ? null : proofPath,
        p_idempotency_key: key,
      });
      if (rpcError) throw rpcError;
      setSubmittedMethod(BigInt(String(data??0))===0n?"wallet":method);
      sessionStorage.removeItem(keyName);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "";
      setError(message.includes("payment_deadline_passed")
        ? (ar ? "انتهى موعد الدفع. تواصل مع الوكالة." : "The payment deadline passed. Contact the agency.")
        : (ar ? "تعذر تسجيل طريقة الدفع. تحقق من التفاصيل وحاول مرة أخرى." : "Could not submit this payment method. Check the details and try again."));
    } finally {
      setBusy(false);
    }
  }

  const amount = BigInt(amountPiasters);
  const formatted = `${new Intl.NumberFormat(ar ? "ar-EG-u-nu-latn" : "en-EG").format(amount / 100n)}.${String(amount % 100n).padStart(2, "0")} ${ar ? "ج.م" : "EGP"}`;

  if (submittedMethod) {
    if(submittedMethod==="wallet")return <p className="payment-note" role="status"><b>{ar?"تم تأكيد الطلب والدفع من المحفظة.":"Order confirmed and paid from your wallet."}</b></p>;
    const cashDescription = submittedMethod === "cash_on_pickup"
      ? (ar ? "سيتم دفع المبلغ نقداً عند نقطة استلام الرحلة بعد تأكيد استلامه." : "Cash is due at the trip pickup point and will be confirmed after it is received.")
      : (ar ? "سيتم دفع المبلغ نقداً عند التوصيل بعد تأكيد استلامه." : "Cash is due on delivery and will be confirmed after it is received.");
    return <p className="payment-note" role="status"><b>{submittedMethod.startsWith("cash_") ? cashDescription : (ar ? "تم إرسال صورة إثبات الدفع للمراجعة." : "Payment proof photo submitted for review.")}</b></p>;
  }

  return <form className="payment-submission" onSubmit={submit}>
    <div className="request-total"><span>{ar ? "المبلغ" : "Amount due"}</span><b>{formatted}</b></div>
    <label>{ar?"المبلغ من المحفظة":"Pay from wallet"}<input inputMode="decimal" value={walletUse} onChange={e=>setWalletUse(e.target.value)}/></label>
    <small>{ar?`الرصيد المتاح ${available} قرش · المتبقي ${remaining>=0n?remaining:"—"} قرش`:`Available ${available} piastres · remaining ${remaining>=0n?remaining:"—"} piastres`}</small>
    {remaining===0n&&walletAmount>0n?<button type="button" className="primary-button" disabled={busy} onClick={()=>void submit({preventDefault:()=>{}} as FormEvent)}>{busy?(ar?"جارٍ الدفع…":"Paying…"):(ar?"الدفع بالكامل من المحفظة":"Pay full amount from wallet")}<span>↗</span></button>:eligibleMethods.length === 0 ? <p className="booking-unavailable">{ar ? "لم تُضف الوكالة تعليمات الدفع بعد." : "The agency has not configured payment instructions yet."}</p> : <>
      <label>{ar ? "طريقة الدفع" : "Payment method"}
        <select required value={method} onChange={event => { setMethod(event.target.value); setProofPath(null); setError(""); }}>
          {eligibleMethods.map(item => <option key={item.method} value={item.method}>{methodLabel(item.method, ar)}</option>)}
        </select>
      </label>
      {eligibleMethods.filter(item => item.method === method).map(item => <div className="payment-instructions" key={item.method}>
        <b>{ar ? item.account_name_ar : item.account_name_en}</b>
        <strong dir="ltr">{item.destination_identifier}</strong>
        <p>{ar ? item.instructions_ar : item.instructions_en}</p>
      </div>)}
      {!isCash && <PaymentProofUpload key={method} ownerId={orderId} kind="store-order" ar={ar} onUploaded={setProofPath} />}
      <button className="primary-button" disabled={busy || (!isCash && !proofPath)}>
        {busy ? (ar ? "جارٍ الإرسال…" : "Submitting…") : isCash
          ? (ar ? "تأكيد الدفع نقداً" : `Confirm ${method === "cash_on_pickup" ? "cash on pickup" : "cash on delivery"}`)
          : (ar ? "إرسال إثبات الدفع" : "Submit payment proof")}
        <span>↗</span>
      </button>
    </>}
    {error && <p className="auth-error" role="alert">{error}</p>}
  </form>;
}
