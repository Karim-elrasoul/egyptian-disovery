"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Preferences = { email_updates?: boolean; sms_updates?: boolean };
export function ProfileSettings({ id, name, email, language, preferences }: { id: string; name: string; email: string | null; language: "en" | "ar"; preferences: Preferences | null }) {
  const router = useRouter(); const ar = language === "ar";
  const [fullName, setFullName] = useState(name); const [emailAddress, setEmailAddress] = useState(email ?? "");
  const [locale, setLocale] = useState(language); const [emailUpdates, setEmailUpdates] = useState(preferences?.email_updates ?? false); const [smsUpdates, setSmsUpdates] = useState(preferences?.sms_updates ?? true);
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState(""); const [error, setError] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    const { error: saveError } = await createClient().from("profiles").update({ full_name: fullName.trim(), email: emailAddress.trim() || null, preferred_language: locale, contact_preferences: { email_updates: emailUpdates, sms_updates: smsUpdates } }).eq("id", id);
    if (saveError) setError(ar ? "تعذر حفظ التغييرات. تحقق من الاسم والبريد الإلكتروني وحاول مرة أخرى." : "Could not save your changes. Check the name and email address, then retry.");
    else { setMessage(ar ? "تم حفظ تفضيلات حسابك." : "Your account preferences were saved."); router.refresh(); }
    setBusy(false);
  }
  return <form className="profile-settings" onSubmit={save}>
    <label>{ar ? "الاسم الكامل" : "Full name"}<input required minLength={1} maxLength={160} value={fullName} onChange={e => setFullName(e.target.value)} /></label>
    <label>{ar ? "البريد الإلكتروني الاختياري" : "Optional email"}<input type="email" maxLength={254} value={emailAddress} onChange={e => setEmailAddress(e.target.value)} /></label>
    <label>{ar ? "اللغة المفضلة" : "Preferred language"}<select value={locale} onChange={e => setLocale(e.target.value as "en" | "ar")}><option value="en">English</option><option value="ar">العربية</option></select></label>
    <fieldset><legend>{ar ? "قنوات تحديثات الحجوزات المفضلة" : "Preferred booking update channels"}</legend><label className="profile-check"><input type="checkbox" checked={smsUpdates} onChange={e => setSmsUpdates(e.target.checked)} />{ar ? "رسائل الهاتف" : "SMS"}</label><label className="profile-check"><input type="checkbox" checked={emailUpdates} onChange={e => setEmailUpdates(e.target.checked)} />{ar ? "البريد الإلكتروني" : "Email"}</label><small>{ar ? "التنبيهات غير متصلة بعد؛ سيتم حفظ اختيارك فقط." : "Notifications are not connected yet; this only saves your preference."}</small></fieldset>
    <button type="submit" className="primary-button" disabled={busy}>{busy ? (ar ? "جارٍ الحفظ…" : "Saving…") : (ar ? "حفظ التغييرات" : "Save changes")}<span>↗</span></button>
    {error && <p className="auth-error" role="alert">{error}</p>}{message && <p className="admin-status" role="status">{message}</p>}
  </form>;
}
