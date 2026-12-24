"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { PaymentProofUpload } from "@/components/payment-proof-upload";

type Line = { variantId: string; label: string; sku: string; name: string; price: string | number; quantity: number };
type Policy = { slug: string; title_en: string; title_ar: string; body_en: string; body_ar: string; version: string };
type Method = { method: string; account_name_en: string; account_name_ar: string; destination_identifier: string; instructions_en: string; instructions_ar: string };
type Zone = { id: string; name_en: string; name_ar: string; fee_piasters: string | number };
type PickupTrip = { id: string; name_en: string; name_ar: string };

const CART = "egypt-discovery-store-cart-v1";
const ORDER = "egypt-discovery-order-key-v1";
const CHECKOUT = "egypt-discovery-store-checkout-id-v1";
const PAYMENT = "egypt-discovery-store-payment-key-v1";
const labels: Record<string, [string, string]> = {
  instapay: ["InstaPay", "إنستاباي"],
  vodafone_cash: ["Vodafone Cash", "فودافون كاش"],
  cash_on_pickup: ["Cash on trip pickup", "الدفع نقداً عند الاستلام من نقطة الرحلة"],
  cash_on_delivery: ["Cash on delivery", "الدفع نقداً عند التوصيل"],
};

function money(value: bigint, ar: boolean) {
  return `${new Intl.NumberFormat(ar ? "ar-EG-u-nu-latn" : "en-EG").format(value / 100n)}.${String(value % 100n).padStart(2, "0")} ${ar ? "ج.م" : "EGP"}`;
}

export function CartCheckout({
  ar, policies, pickupEnabled, deliveryEnabled, deliveryFee, methods, zones, pickupTrips, walletBalance,
}: {
  ar: boolean; policies: Policy[]; pickupEnabled: boolean; deliveryEnabled: boolean;
  deliveryFee: string | number; methods: Method[]; zones: Zone[]; pickupTrips: PickupTrip[]; walletBalance: string;
}) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [orderRef, setOrderRef] = useState("");
  const [step, setStep] = useState<"delivery" | "payment">("delivery");
  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery">(
    deliveryEnabled && zones.length ? "delivery" : pickupEnabled && pickupTrips.length ? "pickup" : "delivery",
  );
  const [pickupTrip, setPickupTrip] = useState(pickupTrips[0]?.id ?? "");
  const [zoneId, setZoneId] = useState(zones[0]?.id ?? "");
  const [walletUse, setWalletUse] = useState("0");
  const [recipient, setRecipient] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [checkoutId, setCheckoutId] = useState("");
  const [method, setMethod] = useState("");
  const [proof, setProof] = useState<string | null>(null);

  const cashMethod = fulfillment === "pickup" ? "cash_on_pickup" : "cash_on_delivery";
  const eligible = useMemo(() => methods.filter((item) => ["instapay", "vodafone_cash", cashMethod].includes(item.method)), [methods, cashMethod]);
  const subtotal = useMemo(() => lines.reduce((sum, line) => sum + BigInt(String(line.price)) * BigInt(line.quantity), 0n), [lines]);
  const selectedZone = zones.find((zone) => zone.id === zoneId);
  const fee = fulfillment === "delivery" ? BigInt(String(selectedZone?.fee_piasters ?? deliveryFee)) : 0n;
  const total = subtotal + fee;
  const effectiveMethod = eligible.some((item) => item.method === method)
    ? method
    : (eligible[0]?.method ?? "");
  const isCash = effectiveMethod.startsWith("cash_");
  const walletAmount = /^\d+(?:\.\d{1,2})?$/.test(walletUse)
    ? (() => { const [pounds, fraction = ""] = walletUse.split("."); return BigInt(pounds) * 100n + BigInt(fraction.padEnd(2, "0")); })()
    : 0n;
  const remaining = total - walletAmount;

  useEffect(() => {
    let live = true;
    async function load() {
      try {
        const saved = JSON.parse(localStorage.getItem(CART) ?? "[]") as { variantId: string; quantity: number }[];
        if (!saved.length) { if (live) setLines([]); return; }
        const client = createClient();
        const { data: variants, error: variantError } = await client.from("store_variants")
          .select("id,product_id,label_en,label_ar,sku,price_piasters").in("id", saved.map((item) => item.variantId)).eq("is_active", true);
        if (variantError) throw variantError;
        const productIds = [...new Set((variants ?? []).map((variant) => variant.product_id))];
        const { data: products, error: productError } = productIds.length
          ? await client.from("store_products").select("id,name_en,name_ar").in("id", productIds).eq("status", "published")
          : { data: [], error: null };
        if (productError) throw productError;
        const productMap = new Map((products ?? []).map((product) => [product.id, product]));
        const rows = (variants ?? []).flatMap((variant) => {
          const product = productMap.get(variant.product_id);
          const quantity = saved.find((item) => item.variantId === variant.id)?.quantity ?? 0;
          return product ? [{ variantId: variant.id, label: ar ? variant.label_ar : variant.label_en, sku: variant.sku, name: ar ? product.name_ar : product.name_en, price: String(variant.price_piasters), quantity }] : [];
        });
        if (live) setLines(rows);
      } catch {
        if (live) setError(ar ? "تعذر تحميل السلة." : "Could not load your cart.");
      } finally { if (live) setLoading(false); }
    }
    void load();
    return () => { live = false; };
  }, [ar]);



  function updateQuantity(id: string, quantity: number) {
    const next = lines.map((line) => line.variantId === id ? { ...line, quantity } : line).filter((line) => line.quantity > 0);
    setLines(next);
    localStorage.setItem(CART, JSON.stringify(next.map(({ variantId, quantity: count }) => ({ variantId, quantity: count }))));
  }

  async function continueToPayment() {
    setError("");
    if (!lines.length) return setError(ar ? "السلة فارغة." : "Your cart is empty.");
    if (!accepted) return setError(ar ? "وافق على شروط المتجر وسياسة الإرجاع." : "Accept the store terms and return policy.");
    if (policies.length !== 2) return setError(ar ? "شروط المتجر غير منشورة." : "Store terms are not published.");
    if (fulfillment === "pickup" && (!pickupEnabled || !pickupTrip)) return setError(ar ? "الاستلام من الرحلة يتطلب حجزاً قادماً مؤكداً." : "Trip pickup requires an upcoming confirmed trip.");
    if (fulfillment === "delivery" && (!deliveryEnabled || !zoneId || !recipient.trim() || phone.trim().length < 5 || address.trim().length < 5)) {
      return setError(ar ? "أكمل منطقة التوصيل والعنوان ورقم الهاتف." : "Complete your delivery area, address, and phone number.");
    }
    const { data } = await createClient().auth.getUser();
    if (!data.user) { router.push(`/account/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`); return; }
    let id = localStorage.getItem(CHECKOUT);
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(CHECKOUT, id); }
    setCheckoutId(id);
    setStep("payment");
  }

  async function placeOrder() {
    setError("");
    if (!/^\d+(?:\.\d{1,2})?$/.test(walletUse)) return setError(ar ? "أدخل قيمة صحيحة للمحفظة." : "Enter a valid wallet amount.");
    if (remaining > 0n && !eligible.some((item) => item.method === effectiveMethod)) return setError(ar ? "اختر طريقة دفع متاحة." : "Choose an available payment method.");
    if (remaining > 0n && !isCash && !proof) return setError(ar ? "ارفع صورة إثبات الدفع." : "Upload payment proof.");
    if (walletAmount < 0n || walletAmount > BigInt(walletBalance) || walletAmount > total) return setError(ar ? "قيمة المحفظة تتجاوز الرصيد أو المبلغ المستحق." : "Wallet amount exceeds your balance or the amount due.");
    setBusy(true);
    try {
      const client = createClient();
      const { data: auth } = await client.auth.getUser();
      if (!auth.user) throw Error("authentication_required");
      let orderKey = localStorage.getItem(ORDER);
      if (!orderKey) { orderKey = crypto.randomUUID(); localStorage.setItem(ORDER, orderKey); }
      let paymentKey = localStorage.getItem(PAYMENT);
      if (!paymentKey) { paymentKey = crypto.randomUUID(); localStorage.setItem(PAYMENT, paymentKey); }
      const policyVersions = {
        ...Object.fromEntries(policies.map((policy) => [policy.slug, policy.version])),
        ...(fulfillment === "pickup" ? { pickup_trip_id: pickupTrip } : {}),
      };
      const { data, error: rpcError } = await client.rpc("place_store_order_with_wallet", {
        p_items: lines.map((line) => ({ variant_id: line.variantId, quantity: line.quantity })),
        p_fulfillment_method: fulfillment,
        p_delivery_address: fulfillment === "delivery" ? { recipient_name: recipient.trim(), phone: phone.trim(), address: address.trim(), zone_id: zoneId } : null,
        p_policy_versions: policyVersions,
        p_order_idempotency_key: orderKey,
        p_checkout_id: checkoutId,
        p_payment_method: effectiveMethod || "instapay",
        p_payment_proof_path: isCash ? null : proof,
        p_payment_idempotency_key: paymentKey,
        p_wallet_amount_piasters: walletAmount.toString(),
      });
      if (rpcError) throw rpcError;
      setOrderRef(data.reference);
      localStorage.removeItem(CART); localStorage.removeItem(ORDER); localStorage.removeItem(CHECKOUT); localStorage.removeItem(PAYMENT);
      setLines([]);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message.toLowerCase() : "";
      setError(message.includes("insufficient_stock") ? (ar ? "تغيّرت الكمية المتاحة. حدّث السلة." : "Stock changed. Refresh your cart.")
        : message.includes("payment_method_unavailable") ? (ar ? "طريقة الدفع لم تعد متاحة." : "Payment method is no longer available.")
          : ar ? "تعذر إتمام الطلب. تحقق من التفاصيل وحاول مرة أخرى." : "The order could not be placed. Check the details and retry.");
    } finally { setBusy(false); }
  }

  if (loading) return <div className="trip-feed-state">{ar ? "جارٍ تحميل السلة…" : "Loading your cart…"}</div>;
  if (orderRef) return <section className="booking-success"><h2>{ar ? "تم استلام طلبك" : "Order received"}</h2><p>{ar ? "رقم الطلب" : "Order number"}: <b>{orderRef}</b></p><p>{ar ? "أرسلنا إشعاراً بتأكيد استلام الطلب. تابع حالته في حسابك." : "We sent an order confirmation notification. Follow its status in your account."}</p><Link className="primary-button" href="/account">{ar ? "الذهاب إلى الحساب" : "Go to your account"}<span>↗</span></Link></section>;
  if (!lines.length) return <div className="trip-feed-state">{ar ? "السلة فارغة." : "Your cart is empty."} <Link href={`/store?lang=${ar ? "ar" : "en"}`}>{ar ? "استكشف المتجر" : "Browse the store"}</Link></div>;

  return (
    <div className="store-checkout">
      {error && <p className="auth-error" role="alert">{error}</p>}
      <div className="store-checkout-steps">
        <button type="button" className={step === "delivery" ? "active" : "complete"} onClick={() => setStep("delivery")}>{ar ? "١. الاستلام" : "1. Delivery"}</button>
        <span aria-hidden="true">→</span>
        <button type="button" className={step === "payment" ? "active" : ""} disabled={step !== "payment"}>{ar ? "٢. الدفع" : "2. Payment"}</button>
      </div>

      <div className="store-cart-lines">
        {lines.map((line) => <article className="store-cart-line" key={line.variantId}>
          <div><b>{line.name}</b><span>{line.label} · SKU {line.sku}</span><strong>{money(BigInt(String(line.price)), ar)}</strong></div>
          <label>{ar ? "الكمية" : "Quantity"}<input type="number" min="0" max="99" disabled={step === "payment"} value={line.quantity} onChange={(event) => updateQuantity(line.variantId, Number(event.target.value))} /></label>
          <b>{money(BigInt(String(line.price)) * BigInt(line.quantity), ar)}</b>
        </article>)}
      </div>

      <section className="store-checkout-panel">
        {step === "delivery" ? <>
          <div className="section-mark">{ar ? "طريقة الاستلام" : "DELIVERY METHOD"}</div>
          {pickupEnabled && pickupTrips.length > 0 && <>
            <label className="profile-check"><input type="radio" name="fulfillment" checked={fulfillment === "pickup"} onChange={() => setFulfillment("pickup")} />{ar ? "استلام من نقطة الرحلة" : "Trip pickup"}</label>
            {fulfillment === "pickup" && <label>{ar ? "الرحلة القادمة" : "Upcoming trip"}<select value={pickupTrip} onChange={(event) => setPickupTrip(event.target.value)}>{pickupTrips.map((trip) => <option key={trip.id} value={trip.id}>{ar ? trip.name_ar : trip.name_en}</option>)}</select></label>}
          </>}
          <label className="profile-check"><input type="radio" name="fulfillment" checked={fulfillment === "delivery"} disabled={!deliveryEnabled || zones.length === 0} onChange={() => setFulfillment("delivery")} />{ar ? "توصيل" : "Delivery"}{deliveryEnabled && zones.length > 0 ? ` · ${money(BigInt(String(deliveryFee)), ar)}` : ar ? " · غير متاح حالياً" : " · Not available yet"}</label>
          {!deliveryEnabled && <p className="booking-unavailable">{ar ? "التوصيل غير متاح حالياً. ستظهر المناطق والرسوم بعد تفعيل التوصيل من لوحة المتجر." : "Delivery is currently unavailable. Delivery areas and fees will appear once delivery is enabled in store settings."}</p>}
          {deliveryEnabled && zones.length === 0 && <p className="booking-unavailable">{ar ? "التوصيل مفعّل، لكن لم تُضف مناطق ورسوم التوصيل بعد." : "Delivery is enabled, but delivery areas and fees have not been configured yet."}</p>}
          {fulfillment === "delivery" && deliveryEnabled && zones.length > 0 && <div className="store-address">
            <label>{ar ? "منطقة التوصيل والرسوم" : "Delivery area and fee"}<select value={zoneId} onChange={(event) => setZoneId(event.target.value)}>{zones.map((zone) => <option key={zone.id} value={zone.id}>{ar ? zone.name_ar : zone.name_en} · {money(BigInt(String(zone.fee_piasters)), ar)}</option>)}</select></label>
            <label>{ar ? "اسم المستلم" : "Recipient name"}<input autoComplete="name" value={recipient} onChange={(event) => setRecipient(event.target.value)} maxLength={160} required /></label>
            <label>{ar ? "رقم الهاتف" : "Phone number"}<input autoComplete="tel" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={40} required /></label>
            <label>{ar ? "عنوان التوصيل بالتفصيل" : "Full delivery address"}<textarea autoComplete="street-address" value={address} onChange={(event) => setAddress(event.target.value)} maxLength={1000} required /></label>
          </div>}
          {fulfillment === "delivery" && zones.length > 0 && selectedZone && <p className="store-delivery-fee">{ar ? "رسوم التوصيل حسب المنطقة" : "Delivery fee for this area"}<b>{money(BigInt(String(selectedZone.fee_piasters)), ar)}</b></p>}
          {policies.map((policy) => <details key={policy.slug}><summary>{ar ? policy.title_ar : policy.title_en}</summary><p>{ar ? policy.body_ar : policy.body_en}</p></details>)}
          <label className="profile-check"><input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />{ar ? "أوافق على شروط المتجر وسياسة الإرجاع." : "I accept the store terms and returns policy."}</label>
          <button type="button" className="primary-button" onClick={() => void continueToPayment()}>{ar ? "المتابعة إلى الدفع" : "Continue to payment"}<span>↗</span></button>
        </> : <>
          <div className="section-mark">{ar ? "الدفع" : "PAYMENT"}</div>
          <div className="store-totals"><span>{ar ? "المنتجات" : "Items"}</span><b>{money(subtotal, ar)}</b><span>{ar ? "التوصيل" : "Delivery"}</span><b>{money(fee, ar)}</b><strong>{ar ? "الإجمالي" : "Total"}</strong><strong>{money(total, ar)}</strong></div>
          <label>{ar ? "المبلغ من المحفظة" : "Pay from wallet"}<input inputMode="decimal" value={walletUse} onChange={(event) => setWalletUse(event.target.value)} /><small>{ar ? `الرصيد المتاح ${money(BigInt(walletBalance), ar)} · المتبقي ${remaining >= 0n ? money(remaining, ar) : "—"}` : `Available ${money(BigInt(walletBalance), ar)} · remaining ${remaining >= 0n ? money(remaining, ar) : "—"}`}</small></label>
          {remaining === 0n && walletAmount > 0n ? <button type="button" className="primary-button" disabled={busy} onClick={() => void placeOrder()}>{busy ? (ar ? "جارٍ تأكيد الطلب…" : "Placing order…") : (ar ? "الدفع بالكامل من المحفظة" : "Pay full amount from wallet")}<span>↗</span></button> : eligible.length === 0 ? <p className="booking-unavailable">{ar ? "طرق الدفع غير مهيأة لهذا الخيار." : "No payment methods are configured for this option."}</p> : <>
            <label>{ar ? "طريقة الدفع" : "Payment method"}<select value={effectiveMethod} onChange={(event) => { setMethod(event.target.value); setProof(null); }}>{eligible.map((item) => <option key={item.method} value={item.method}>{labels[item.method]?.[ar ? 1 : 0] ?? item.method.replaceAll("_", " ")}</option>)}</select></label>
            {eligible.filter((item) => item.method === effectiveMethod).map((item) => <div className="payment-instructions" key={item.method}><b>{ar ? item.account_name_ar : item.account_name_en}</b><strong dir="ltr">{item.destination_identifier}</strong><p>{ar ? item.instructions_ar : item.instructions_en}</p></div>)}
            {!isCash && checkoutId && <PaymentProofUpload ownerId={checkoutId} kind="store-order" ar={ar} onUploaded={setProof} />}
            {isCash && <p className="payment-note">{ar ? "سيتم الدفع نقداً عند استلام الطلب." : "Cash is due when you receive the order."}</p>}
            <button type="button" className="primary-button" disabled={busy || (!isCash && !proof)} onClick={() => void placeOrder()}>{busy ? (ar ? "جارٍ تأكيد الطلب…" : "Placing order…") : (ar ? "تأكيد الطلب" : "Place order")}<span>↗</span></button>
          </>}
          <button type="button" className="secondary-button" onClick={() => setStep("delivery")}>{ar ? "العودة إلى الاستلام" : "Back to delivery"}</button>
        </>}
      </section>
    </div>
  );
}
