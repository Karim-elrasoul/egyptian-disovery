"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Mode = "signin" | "signup";

export default function CustomerLogin() {
  const router = useRouter();
  const [language, setLanguage] = useState<"en" | "ar">("en");
  const rtl = language === "ar";
  const arrow = rtl ? "↖" : "↗";
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = rtl ? "rtl" : "ltr";
  }, [language, rtl]);

  function goToAccount() {
    const next = new URLSearchParams(window.location.search).get("next");
    router.push(
      next && next.startsWith("/") && !next.startsWith("//")
        ? next
        : "/account"
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const supabase = createClient();
      if (mode === "signup") {
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: name.trim() },
            emailRedirectTo: `${window.location.origin}/auth/callback?next=/account`,
          },
        });
        if (authError) throw authError;
        if (data.session) goToAccount();
        else
          setMessage(
            rtl
              ? "تحقق من بريدك الإلكتروني واضغط رابط التأكيد لتفعيل حسابك."
              : "Check your email and open the confirmation link to activate your account."
          );
      } else {
        const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (authError) throw authError;
        if (authData.user) {
          const { data: admin, error: adminError } = await supabase
            .from("admin_identities")
            .select("user_id")
            .eq("user_id", authData.user.id)
            .eq("is_active", true)
            .maybeSingle();
          if (adminError) throw adminError;
          if (admin) {
            router.push("/admin?resume=1");
            return;
          }
        }
        goToAccount();
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : rtl
            ? "تعذر إكمال تسجيل الدخول."
            : "We could not complete sign-in."
      );
    } finally {
      setBusy(false);
    }
  }

  async function sendRecovery() {
    setError("");
    setMessage("");
    if (!email.trim()) {
      setError(
        rtl ? "أدخل بريدك الإلكتروني أولاً." : "Enter your email address first."
      );
      return;
    }
    setBusy(true);
    try {
      const { error: resetError } =
        await createClient().auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/auth/callback?next=/account/password`,
        });
      if (resetError) throw resetError;
      setMessage(
        rtl
          ? "إذا كان الحساب موجوداً، ستصلك رسالة لاستعادة كلمة المرور."
          : "If an account exists, a password recovery email will arrive shortly."
      );
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : rtl
            ? "تعذر إرسال رسالة الاستعادة."
            : "Could not send the recovery email."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page" dir={rtl ? "rtl" : "ltr"} lang={language}>
      <div className="auth-page-top">
        <Link className="auth-back" href={rtl ? "/?lang=ar" : "/"}>
          {rtl ? "العودة إلى Egyptian Discovery →" : "← Egyptian Discovery"}
        </Link>
        <button
          type="button"
          className="language-switch"
          onClick={() => setLanguage(rtl ? "en" : "ar")}
        >
          {rtl ? "English" : "العربية"}
        </button>
      </div>
      <section className="auth-card">
        <div className="section-mark">
          {rtl ? "حساب العميل" : "CUSTOMER ACCOUNT"}
        </div>
        <h1>
          {mode === "signup"
            ? rtl
              ? "ابدأ رحلتك."
              : "Start your journey."
            : rtl
              ? "مرحباً بعودتك."
              : "Welcome back."}
        </h1>
        <p>
          {mode === "signup"
            ? rtl
              ? "أنشئ حساباً باستخدام بريدك الإلكتروني وكلمة مرور."
              : "Create an account with your email and a password."
            : rtl
              ? "سجّل الدخول ببريدك الإلكتروني وكلمة المرور."
              : "Sign in with your email and password."}
        </p>
        {error && (
          <div className="auth-error" role="alert">
            {error}
          </div>
        )}
        {message && (
          <div className="admin-status" role="status">
            {message}
          </div>
        )}
        <form onSubmit={submit} className="auth-form">
          {mode === "signup" && (
            <label>
              {rtl ? "الاسم الكامل" : "Full name"}
              <input
                required
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={160}
              />
            </label>
          )}
          <label>
            {rtl ? "البريد الإلكتروني" : "Email address"}
            <input
              required
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={254}
            />
          </label>
          <label>
            {rtl ? "كلمة المرور" : "Password"}
            <input
              required
              type="password"
              autoComplete={
                mode === "signup" ? "new-password" : "current-password"
              }
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button className="primary-button" disabled={busy}>
            {busy
              ? rtl
                ? "جارٍ العمل…"
                : "Working…"
              : mode === "signup"
                ? rtl
                  ? "إنشاء الحساب"
                  : "Create account"
                : rtl
                  ? "تسجيل الدخول"
                  : "Sign in"}
            <span aria-hidden="true">{arrow}</span>
          </button>
        </form>
        <div className="auth-links-stack">
          {mode === "signin" && (
            <button
              className="auth-link"
              type="button"
              disabled={busy}
              onClick={sendRecovery}
            >
              {rtl
                ? "نسيت كلمة المرور؟ أرسل رابط استعادة"
                : "Forgot your password? Email me a reset link"}
            </button>
          )}
          <button
            className="auth-link"
            type="button"
            disabled={busy}
            onClick={() => {
              setMode(mode === "signup" ? "signin" : "signup");
              setError("");
              setMessage("");
            }}
          >
            {mode === "signup"
              ? rtl
                ? "لديك حساب بالفعل؟ سجّل الدخول"
                : "Already have an account? Sign in"
              : rtl
                ? "مستخدم جديد؟ أنشئ حساباً"
                : "New here? Create an account"}
          </button>
        </div>
        <small>
          {rtl
            ? "تُجمع بيانات المشاركين في الرحلة بشكل منفصل عند الحاجة."
            : "Trip participant details are collected separately when required."}
        </small>
      </section>
    </main>
  );
}
