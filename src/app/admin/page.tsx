"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Step = "password" | "totp" | "enroll";

export default function AdminSignIn() {
  const router=useRouter();
  const [email,setEmail]=useState(""); const [password,setPassword]=useState("");
  const [step,setStep]=useState<Step>("password"); const [code,setCode]=useState("");
  const [factorId,setFactorId]=useState(""); const [challengeId,setChallengeId]=useState("");
  const [qr,setQr]=useState(""); const [secret,setSecret]=useState("");
  const [busy,setBusy]=useState(false); const [error,setError]=useState("");
  const resumeStarted=useRef(false);

  const start = useCallback(async (event?: FormEvent) => {
    event?.preventDefault(); setBusy(true);setError("");
    try {
      const supabase=createClient();
      if (event) {
        const {error:loginError}=await supabase.auth.signInWithPassword({email:email.trim(),password});
        if(loginError) throw new Error("Sign-in failed. Check your details or contact the agency administrator.");
      }
      const {data:userData,error:userError}=await supabase.auth.getUser();
      if(userError||!userData.user) throw new Error("Could not verify the signed-in account.");
      const {data:admin,error:adminError}=await supabase.from("admin_identities").select("user_id").eq("user_id",userData.user.id).eq("is_active",true).maybeSingle();
      if(adminError||!admin){await supabase.auth.signOut();throw new Error("This account does not have active administrator access.");}
      const {data:assurance,error:assuranceError}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if(assuranceError) throw assuranceError;
      if(assurance.currentLevel==="aal2"){router.push("/admin/dashboard");return;}
      const {data:factors,error:factorsError}=await supabase.auth.mfa.listFactors();
      if(factorsError) throw factorsError;
      const verified=factors.totp.find(f=>f.status==="verified");
      if(verified){
        const challenge=await supabase.auth.mfa.challenge({factorId:verified.id});
        if(challenge.error) throw challenge.error;
        setFactorId(verified.id);setChallengeId(challenge.data.id);setStep("totp");
      } else {
        for(const unverified of factors.totp.filter(f=>f.status!=="verified")) await supabase.auth.mfa.unenroll({factorId:unverified.id});
        const enrollment=await supabase.auth.mfa.enroll({factorType:"totp",friendlyName:"Egyptian Discovery administrator"});
        if(enrollment.error) throw enrollment.error;
        setFactorId(enrollment.data.id);setQr(enrollment.data.totp.qr_code);setSecret(enrollment.data.totp.secret);setStep("enroll");
      }
    } catch(e){setError(e instanceof Error?e.message:"Administrator sign-in is unavailable.");}
    finally{setBusy(false);}
  }, [email, password, router]);

  useEffect(() => {
    if (!resumeStarted.current && new URLSearchParams(window.location.search).get("resume") === "1") {
      resumeStarted.current = true;
      void start();
    }
  }, [start]);

  async function verify(event:FormEvent){
    event.preventDefault();setBusy(true);setError("");
    try{
      const supabase=createClient();
      let challenge=challengeId;
      if(step==="enroll"){
        const created=await supabase.auth.mfa.challenge({factorId});if(created.error)throw created.error;challenge=created.data.id;
      }
      const result=await supabase.auth.mfa.verify({factorId,challengeId:challenge,code:code.trim()});
      if(result.error)throw new Error("That authenticator code could not be verified.");
      router.push("/admin/dashboard");
    }catch(e){setError(e instanceof Error?e.message:"Two-factor verification is unavailable.");}
    finally{setBusy(false);}
  }

  return <main className="auth-page admin-auth" dir="ltr">
    <Link className="auth-back" href="/">← Egyptian Discovery</Link>
    <section className="auth-card">
      <div className="section-mark">PRIVATE ADMINISTRATION</div>
      <h1>{step==="password"?"Administrator sign in.":step==="enroll"?"Set up your authenticator.":"Verify your sign in."}</h1>
      {step==="password"?<>
        <p>Use your individual agency admin account. Administrator access requires an authenticator app.</p>
        <form onSubmit={start} className="auth-form">
          <label>Email address<input required type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} /></label>
          <label>Password<input required type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} /></label>
          <button className="primary-button" disabled={busy}>{busy?"Checking…":"Continue securely"}<span>↗</span></button>
        </form>
      </>:<>
        {step==="enroll"?<div className="enroll-box"><p>Scan this QR code with an authenticator app, then enter the current six-digit code. Keep the setup key private.</p>{qr&&<Image className="auth-qr" src={qr} width={190} height={190} unoptimized alt="Authenticator setup QR code" />}<label>Setup key <code>{secret}</code></label></div>:<p>Enter the current code from your authenticator app.</p>}
        <form onSubmit={verify} className="auth-form"><label>Authenticator code<input required inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e=>setCode(e.target.value)} /></label><button className="primary-button" disabled={busy}>{busy?"Verifying…":"Verify and open dashboard"}<span>↗</span></button></form>
      </>}
      {error&&<div className="auth-error" role="alert">{error}</div>}
      <small>Customer accounts cannot access this area. Contact the agency through its verified channel for account recovery.</small>
    </section>
  </main>;
}
