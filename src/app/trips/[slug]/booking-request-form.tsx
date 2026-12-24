"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Policy = { slug: string; version: string; title: string; body: string };
type Participant = {
  full_name: string;
  phone: string;
  nationality: string;
  age: string;
  gender: string;
};

function blankParticipant(): Participant {
  return { full_name: "", phone: "", nationality: "", age: "", gender: "" };
}

function formatTotal(minor: bigint, ar: boolean) {
  return `${new Intl.NumberFormat(ar ? "ar-EG-u-nu-latn" : "en-EG").format(minor / BigInt(100))}.${String(minor % BigInt(100)).padStart(2, "0")} ${ar ? "ج.م" : "EGP"}`;
}

export function BookingRequestForm({ tripId, slug, pricePiasters, available, policies, ar }: { tripId: string; slug: string; pricePiasters: string; available: number; policies: Policy[]; ar: boolean }) {
  const router = useRouter();
  const [participants, setParticipants] = useState<Participant[]>([blankParticipant()]);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const count = Math.min(participants.length, 40);
  const total = BigInt(pricePiasters) * BigInt(count);

  function updateParticipant(index: number, update: Partial<Participant>) {
    setParticipants(old => old.map((participant, i) => i === index ? { ...participant, ...update } : participant));
  }

  function resize(nextCount: number) {
    const next = Math.max(1, Math.min(40, available, nextCount));
    setParticipants(old => Array.from({ length: next }, (_, i) => old[i] ?? blankParticipant()));
  }

  const requiredPolicies = ["trip-booking", "terms-and-conditions", "privacy-policy"];
  const currentPolicies = requiredPolicies.map(requiredSlug => policies.find(policy => policy.slug === requiredSlug)).filter((policy): policy is Policy => Boolean(policy));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (currentPolicies.length !== requiredPolicies.length) {
      setError(ar ? "طلبات الحجز متوقفة حتى تنشر الوكالة السياسات المطلوبة باللغتين." : "Requests are unavailable until the agency publishes the required bilingual policies.");
      return;
    }
    if (!accepted) {
      setError(ar ? "يرجى مراجعة الشروط وسياسة الخصوصية والموافقة عليهما." : "Review and accept the terms and privacy policy to continue.");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        router.push(`/account/login?next=${encodeURIComponent(`/trips/${slug}?lang=${ar ? "ar" : "en"}#booking`)}`);
        return;
      }

      const keyName = `booking-request:${tripId}`;
      let key = sessionStorage.getItem(keyName);
      if (!key) {
        key = crypto.randomUUID();
        sessionStorage.setItem(keyName, key);
      }
      const payload = participants.map(participant => ({
          full_name: participant.full_name.trim(),
          phone: participant.phone.trim(),
          nationality: participant.nationality.trim(),
          age: Number(participant.age),
          gender: participant.gender,
        }));

      const versionMap = Object.fromEntries(currentPolicies.map(policy => [policy.slug, policy.version]));
      const { data, error: requestError } = await supabase.rpc("create_booking_request", {
        p_trip_id: tripId,
        p_idempotency_key: key,
        p_terms_version: JSON.stringify(versionMap),
        p_participants: payload,
      });
      if (requestError) throw requestError;
      if (data) {
        sessionStorage.removeItem(keyName);
        router.push(`/account/bookings/${encodeURIComponent(data.reference)}`);
        return;
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      setError(message.includes("booking_deadline_passed")
        ? (ar ? "انتهى موعد الحجز لهذه الرحلة." : "The booking deadline for this trip has passed.")
        : message.includes("current_policies_required")
          ? (ar ? "تم تحديث الشروط. أعد تحميل الصفحة قبل المتابعة." : "The required policies changed. Reload this page before continuing.")
          : message.includes("insufficient_capacity")
            ? (ar ? "لم تعد المقاعد المطلوبة متاحة. حدّث الصفحة لمراجعة المقاعد." : "Those seats are no longer available. Reload to review availability.")
            : (ar ? "تعذر إرسال الطلب أو رفع الصور. تحقق من الصور والاتصال وحاول مرة أخرى." : "We could not submit the request or upload the images. Check the images and your connection, then retry."));
    } finally {
      setBusy(false);
    }
  }

  if (available <= 0) return <div className="booking-unavailable"><b>{ar ? "لا توجد مقاعد متاحة حالياً." : "No seats are currently available."}</b><span>{ar ? "طلبات الانتظار غير متاحة بعد." : "Waitlist requests are not open yet."}</span></div>;
  if (currentPolicies.length !== requiredPolicies.length) return <div className="booking-unavailable"><b>{ar ? "الطلبات عبر الموقع متوقفة حالياً." : "Online requests are not open yet."}</b><span>{ar ? "تنشر الوكالة الشروط وسياسة الخصوصية والحجز قبل تفعيل الطلبات." : "The agency must publish its terms, privacy and booking policies before accepting requests."}</span></div>;

  return <form id="booking" className="booking-request-form" onSubmit={submit}>
    <div className="section-mark">{ar ? "طلب حجز" : "REQUEST TO BOOK"}</div>
    <p className="booking-explainer">{ar ? "إرسال الطلب لا يحجز المقاعد ولا يؤكد الرحلة. يراجع فريق الوكالة السعة أولاً ثم يرسل تعليمات الدفع عند القبول." : "A request does not reserve seats or confirm the trip. The agency reviews capacity first and sends payment instructions if accepted."}</p>
    <label className="participant-count">{ar ? "عدد المشاركين" : "Participants"}<select value={count} onChange={e => resize(Number(e.target.value))}>{Array.from({ length: Math.max(0, Math.min(40, available)) }, (_, i) => i + 1).map(n => <option value={n} key={n}>{n}</option>)}</select></label>
    {participants.map((participant, index) => {
      const update = (field: keyof Participant, value: string) => updateParticipant(index, { [field]: value });
      return <fieldset className="participant-fieldset" key={index}>
        <legend>{ar ? `المشارك ${index + 1}` : `Participant ${index + 1}`}</legend>
        <div className="cms-grid">
          <label>{ar ? "الاسم الكامل" : "Full name"}<input required maxLength={160} autoComplete="name" value={participant.full_name} onChange={e => update("full_name", e.target.value)} /></label>
          <label>{ar ? "رقم الهاتف" : "Phone number"}<input required type="tel" autoComplete="tel" maxLength={40} value={participant.phone} onChange={e => update("phone", e.target.value)} /></label>
          <label>{ar ? "الجنسية" : "Nationality"}<input required maxLength={80} autoComplete="country-name" value={participant.nationality} onChange={e => update("nationality", e.target.value)} /></label>
          <label>{ar ? "العمر" : "Age"}<input required type="number" min={1} max={120} step={1} value={participant.age} onChange={e => update("age", e.target.value)} /></label>
          <label>{ar ? "النوع" : "Gender"}<select required value={participant.gender} onChange={e => update("gender", e.target.value)}><option value="">{ar ? "اختر" : "Select"}</option><option value="female">{ar ? "أنثى" : "Female"}</option><option value="male">{ar ? "ذكر" : "Male"}</option><option value="prefer_not_to_say">{ar ? "أفضل عدم الإفصاح" : "Prefer not to say"}</option></select></label>
        </div>
      </fieldset>;
    })}
    <div className="request-total"><span>{ar ? "المبلغ الكامل المطلوب عند القبول" : "Full amount due if accepted"}</span><b>{formatTotal(total, ar)}</b></div>
    <div className="policy-excerpt"><b>{currentPolicies.find(policy => policy.slug === "trip-booking")?.title}</b><p>{currentPolicies.find(policy => policy.slug === "trip-booking")?.body}</p><div className="policy-links"><Link href={`/policies/terms-and-conditions?lang=${ar ? "ar" : "en"}`}>{currentPolicies.find(policy => policy.slug === "terms-and-conditions")?.title} ↗</Link><Link href={`/policies/privacy-policy?lang=${ar ? "ar" : "en"}`}>{currentPolicies.find(policy => policy.slug === "privacy-policy")?.title} ↗</Link></div><label className="filter-check"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} />{ar ? "قرأت شروط الحجز وسياسة الخصوصية وأوافق عليهما." : "I have read and agree to the terms and privacy policy."}</label></div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    <button className="primary-button" disabled={busy || !accepted}>{busy ? (ar ? "جارٍ رفع الصور وإرسال الطلب…" : "Uploading images and submitting…") : (ar ? "إرسال طلب الحجز" : "Submit booking request")}<span>↗</span></button>
    <small className="sensitive-note">{ar ? "بعد قبول الطلب، سترفع صور الهوية مع إثبات الدفع في حسابك." : "After your request is accepted, upload both ID images with your trip payment in your account."}</small>
  </form>;
}
