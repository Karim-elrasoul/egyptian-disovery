"use client";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
export function CustomerSignOut(){const router=useRouter();return <button className="language-switch" onClick={async()=>{const supabase=createClient();await supabase.auth.signOut();router.push("/")}}>Sign out</button>}
