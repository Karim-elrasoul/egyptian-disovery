"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function SetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const { error: updateError } = await createClient().auth.updateUser({ password });
    if (updateError) { setError("This recovery link is invalid or expired. Request another link and try again."); setBusy(false); return; }
    router.push("/account"); router.refresh();
  }
  return <main className="auth-page"><Link className="auth-back" href="/">← Egyptian Discovery</Link><section className="auth-card"><div className="section-mark">CUSTOMER ACCOUNT</div><h1>Choose a new password.</h1><p>Use at least 8 characters.</p>{error && <div className="auth-error" role="alert">{error}</div>}<form onSubmit={submit} className="auth-form"><label>New password<input required type="password" autoComplete="new-password" minLength={8} value={password} onChange={e => setPassword(e.target.value)} /></label><button className="primary-button" disabled={busy}>{busy ? "Saving…" : "Save password"}<span>↗</span></button></form></section></main>;
}
