import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DeletePaymentMethodButton } from "./delete-method-button";

export const instant = false;

export default async function AdminPaymentMethods() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/admin");
  const [{ data: admin }, { data: assurance }] = await Promise.all([
    supabase.from("admin_identities").select("user_id").eq("user_id", auth.user.id).eq("is_active", true).maybeSingle(),
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  if (!admin || assurance?.currentLevel !== "aal2") redirect("/admin");

  const { data: methods, error } = await supabase.from("payment_method_settings")
    .select("scope,method,account_name_en,destination_identifier,is_enabled,updated_at")
    .order("scope").order("method");
  const tripMethods = (methods ?? []).filter(method => method.scope === "trips" && ["instapay", "bank_transfer", "vodafone_cash"].includes(method.method));
  const storeMethods = (methods ?? []).filter(method => method.scope === "store" && ["instapay", "vodafone_cash", "cash_on_pickup", "cash_on_delivery"].includes(method.method));
  const section = (title: string, scope: "trips" | "store", rows: typeof methods) => <section className="admin-panel" key={scope}>
    <header className="admin-top"><div><div className="section-mark">{scope === "trips" ? "TRIP BOOKINGS" : "STORE ORDERS"}</div><h2>{title}</h2></div>
      <Link className="primary-button" href={`/admin/payment-methods/new?scope=${scope}`}>Add {scope === "trips" ? "trip" : "store"} method <span>↗</span></Link>
    </header>
    <div className="admin-list">{rows?.map(method => <article className="admin-list-row" key={`${scope}-${method.method}`}>
      <div><b>{method.account_name_en}</b><span>{method.method.replaceAll("_", " ")} · {method.destination_identifier}</span></div>
      <div className="admin-row-actions"><small>{method.is_enabled ? "Enabled" : "Disabled"}</small><Link href={`/admin/payment-methods/${method.method}?scope=${scope}`}>Edit</Link><DeletePaymentMethodButton scope={scope} method={method.method} /></div>
    </article>)}{rows?.length === 0 && <p className="empty-account">No {scope === "trips" ? "trip" : "store"} payment instructions configured.</p>}</div>
  </section>;

  return <main className="admin-content standalone-admin">
    <header className="admin-top"><div><Link className="auth-back" href="/admin/dashboard">← Dashboard</Link><div className="section-mark">MANUAL EGP COLLECTION</div><h1>Payment instructions</h1></div></header>
    <p className="admin-form-intro">Trip bookings and store orders use separate payment methods and receiving instructions.</p>
    {error && <p className="auth-error">Could not read payment settings. Apply the latest migration first.</p>}
    {section("Trip payment instructions", "trips", tripMethods)}
    {section("Store payment instructions", "store", storeMethods)}
  </main>;
}
