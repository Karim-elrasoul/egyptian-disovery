"use client";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
export function CustomerSignOut({ar=false}:{ar?:boolean}){const router=useRouter();return <button className="account-sign-out" onClick={async()=>{const supabase=createClient();await supabase.auth.signOut();router.push("/")}}>{ar?"تسجيل الخروج":"Sign out"}</button>}
