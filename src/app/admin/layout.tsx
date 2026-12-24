import { AdminNavigation } from "./navigation";
import { createClient } from "@/lib/supabase/server";
import { Suspense } from "react";
import "./workspace.css";

async function WorkspaceNavigation() {
  const s = await createClient();
  const { data: { user } } = await s.auth.getUser();
  const { data: admin } = user ? await s.from("admin_identities").select("display_name").eq("user_id", user.id).eq("is_active", true).maybeSingle() : { data: null };
  return <AdminNavigation displayName={admin?.display_name ?? "Administrator"} />;
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <div className="agency-admin-workspace"><Suspense fallback={null}><WorkspaceNavigation /></Suspense>{children}</div>;
}
