"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Preferences = { email_updates?: boolean; sms_updates?: boolean };
export function ProfileSettings({ id, name, email, language, preferences, leaderboardOptIn, leaderboardName }: { id: string; name: string; email: string | null; language: "en" | "ar"; preferences: Preferences | null; leaderboardOptIn: boolean; leaderboardName: string | null }) {
  const router = useRouter(); const ar = language === "ar";
  const [fullName, setFullName] = useState(name); const [emailAddress, setEmailAddress] = useState(email ?? "");
  const [locale, setLocale] = useState(language); const [emailUpdates, setEmailUpdates] = useState(preferences?.email_updates ?? false); const [smsUpdates, setSmsUpdates] = useState(preferences?.sms_updates ?? true);
  const [showOnLeaderboard, setShowOnLeaderboard] = useState(leaderboardOptIn); const [leaderboardDisplayName, setLeaderboardDisplayName] = useState(leaderboardName ?? "");
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState(""); const [error, setError] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    if (showOnLeaderboard && leaderboardDisplayName.trim().length < 2) { setError(ar ? "أدخل اسماً عاماً من حرفين على الأقل أو أوقف الظهور في لوحة الصدارة." : "Choose a public name of at least 2 characters or turn off leaderboard visibility."); setBusy(false); return; }
    const { error: saveError } = await createClient().from("profiles").update({ full_name: fullName.trim(), email: emailAddress.trim() || null, preferred_language: locale, contact_preferences: { email_updates: emailUpdates, sms_updates: smsUpdates }, leaderboard_opt_in: showOnLeaderboard, leaderboard_display_name: leaderboardDisplayName.trim() || null }).eq("id", id);
    if (saveError) setError(ar ? "تعذر حفظ التغييرات. تحقق من الاسم والبريد الإلكتروني وحاول مرة أخرى." : "Could not save your changes. Check the name and email address, then retry.");
    else { setMessage(ar ? "تم حفظ تفضيلات حسابك." : "Your account preferences were saved."); router.refresh(); }
    setBusy(false);
  }
  return <form className="profile-settings" onSubmit={save}>
    <label>{ar ? "الاسم الكامل" : "Full name"}<input required minLength={1} maxLength={160} value={fullName} onChange={e => setFullName(e.target.value)} /></label>
    <label>{ar ? "البريد الإلكتروني الاختياري" : "Optional email"}<input type="email" maxLength={254} value={emailAddress} onChange={e => setEmailAddress(e.target.value)} /></label>
    <label>{ar ? "اللغة المفضلة" : "Preferred language"}<select value={locale} onChange={e => setLocale(e.target.value as "en" | "ar")}><option value="en">English</option><option value="ar">العربية</option></select></label>
    <fieldset><legend>{ar ? "قنوات تحديثات الحجوزات المفضلة" : "Preferred booking update channels"}</legend><label className="profile-check"><input type="checkbox" checked={smsUpdates} onChange={e => setSmsUpdates(e.target.checked)} />{ar ? "رسائل الهاتف" : "SMS"}</label><label className="profile-check"><input type="checkbox" checked={emailUpdates} onChange={e => setEmailUpdates(e.target.checked)} />{ar ? "البريد الإلكتروني" : "Email"}</label><small>{ar ? "ستصل تحديثات الحساب بالبريد إلى عنوان بريدك المسجل عند تفعيل البريد الإلكتروني. الرسائل النصية غير متاحة بعد." : "Account updates will be emailed to your saved address when email is enabled. SMS delivery is not available yet."}</small></fieldset>
    <fieldset><legend>{ar ? "لوحة صدارة نقاط الولاء" : "Loyalty leaderboard"}</legend><label className="profile-check"><input type="checkbox" checked={showOnLeaderboard} onChange={e => setShowOnLeaderboard(e.target.checked)} />{ar ? "أظهر اسمي في لوحة الصدارة العامة" : "Show me on the public leaderboard"}</label>{showOnLeaderboard && <label>{ar ? "الاسم العام الذي سيظهر للزوار" : "Public display name shown to visitors"}<input required minLength={2} maxLength={32} value={leaderboardDisplayName} onChange={e => setLeaderboardDisplayName(e.target.value)} placeholder={ar ? "مثال: مستكشف سيناء" : "For example: Sinai Explorer"}/></label>}<small>{ar ? "لن يظهر اسمك أو بريدك الحقيقي. لا تشارك إلا الاسم العام الذي تختاره هنا." : "Your account name and email stay private. Only the public name you choose here is shown."}</small></fieldset>
    <button type="submit" className="primary-button" disabled={busy}>{busy ? (ar ? "جارٍ الحفظ…" : "Saving…") : (ar ? "حفظ التغييرات" : "Save changes")}<span>↗</span></button>
    {error && <p className="auth-error" role="alert">{error}</p>}{message && <p className="admin-status" role="status">{message}</p>}
  </form>;
}
