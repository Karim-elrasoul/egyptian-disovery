import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
export const instant = false;

function day(value: string | undefined, fallback: string) { if(!value||!/^\d{4}-\d{2}-\d{2}$/.test(value))return fallback;const parsed=new Date(`${value}T00:00:00.000Z`);return Number.isNaN(parsed.valueOf())||parsed.toISOString().slice(0,10)!==value?fallback:value; }
function sum(values: ({ amount_piasters: string | number })[] | null) { return (values ?? []).reduce((total, row) => total + BigInt(String(row.amount_piasters)), 0n); }
function money(value: bigint) { return `${value / 100n}.${String(value % 100n).padStart(2, "0")} EGP`; }

export default async function FinanceReport({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const params = await searchParams;
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  const from = day(params.from, startOfMonth);
  const to = day(params.to, today);
  const s = await createClient();
  const { data: user } = await s.auth.getUser();
  if (!user.user) redirect("/admin");
  const { data: role } = await s.from("admin_identities").select("user_id").eq("user_id", user.user.id).eq("is_active", true).maybeSingle();
  const { data: assurance } = await s.auth.mfa.getAuthenticatorAssuranceLevel();
  if (!role || assurance?.currentLevel !== "aal2") redirect("/admin");
  const start = `${from}T00:00:00.000Z`;
  const endDate = new Date(`${to}T00:00:00.000Z`); endDate.setUTCDate(endDate.getUTCDate() + 1);
  const end = endDate.toISOString();
  const [tripIn, tripOut, storeIn, storeOut, supplierOut] = await Promise.all([
    s.from("payment_submissions").select("id,booking_id,amount_piasters,payment_method,evidence_path,verified_at").in("status", ["verified", "refund_pending", "partially_refunded", "refunded"]).gte("verified_at", start).lt("verified_at", end).limit(5000),
    s.from("booking_refunds").select("id,booking_id,amount_piasters,external_reference,refunded_at,note").gte("refunded_at", start).lt("refunded_at", end).limit(5000),
    s.from("store_payments").select("id,order_id,amount_piasters,payment_method,payment_proof_path,reviewed_at").in("status", ["verified", "partially_refunded", "refunded"]).gte("reviewed_at", start).lt("reviewed_at", end).limit(5000),
    s.from("store_order_refunds").select("id,order_id,amount_piasters,external_reference,refunded_at,reason").gte("refunded_at", start).lt("refunded_at", end).limit(5000),
    s.from("trip_supplier_costs").select("id,trip_id,supplier_id,cost_type,amount_piasters,paid_at,external_reference").not("paid_at", "is", null).gte("paid_at", start).lt("paid_at", end).limit(5000),
  ]);
  const failed = [tripIn.error, tripOut.error, storeIn.error, storeOut.error, supplierOut.error].some(Boolean);
  const tripReceived = sum(tripIn.data); const tripRefunded = sum(tripOut.data);
  const storeReceived = sum(storeIn.data); const storeRefunded = sum(storeOut.data);
  const supplierPaid = sum(supplierOut.data);
  const received = tripReceived + storeReceived;
  const refunded = tripRefunded + storeRefunded;
  const netCash = received - refunded - supplierPaid;
  return <main className="admin-content standalone-admin">
    <Link className="auth-back" href="/admin/dashboard">← Dashboard</Link>
    <div className="section-mark">FINANCE OPERATIONS</div><h1>Cash summary</h1>
    <p>Verified customer receipts, recorded refunds, and supplier payments are kept as separate entries. This operational summary is not statutory accounting or a profit statement.</p>
    <section className="admin-panel"><form className="report-filter" method="get"><label>From<input name="from" type="date" required defaultValue={from}/></label><label>To<input name="to" type="date" required defaultValue={to}/></label><button className="primary-button" style={{marginTop:0}}>Apply dates</button></form><a className="auth-link report-export" href={`/admin/reports/finance-export?from=${from}&to=${to}`}>Download filtered CSV ↗</a></section>
    {failed?<p className="auth-error" role="alert">Finance data could not be loaded. Apply migrations 012–013 and verify database access.</p>:<>
      <div className="admin-grid">
        {[{name:"Trip payments received",value:money(tripReceived),note:`${tripIn.data?.length??0} verified ${(tripIn.data?.length??0)===1?"payment":"payments"}`},{name:"Store payments received",value:money(storeReceived),note:`${storeIn.data?.length??0} verified ${(storeIn.data?.length??0)===1?"payment":"payments"}`},{name:"Refunds recorded",value:money(refunded),note:"Manual refunds entered by admin"},{name:"Supplier costs paid",value:money(supplierPaid),note:"Costs with a recorded paid date"},{name:"Net recorded cash",value:money(netCash),note:"Receipts minus refunds and paid supplier costs"}].map(item=><article className="admin-metric" key={item.name}><span>{item.name}</span><b>{item.value}</b><small>{item.note}</small></article>)}
      </div>
      <section className="admin-panel"><h2>Period coverage</h2><p>UTC dates: {from} through {to}. Lists are capped at 5,000 records per type; use shorter date ranges if a result reaches that limit. Supplier commitments not yet marked paid are not included in cash outflow.</p><p>Trip refund entries: {tripOut.data?.length??0} · Store refund entries: {storeOut.data?.length??0} · Supplier payments: {supplierOut.data?.length??0}</p><div className="admin-quick-links"><Link href="/admin/operations">Review trip supplier costs ↗</Link><Link href="/admin/store/orders">Review store orders and payment status ↗</Link><Link href="/admin/bookings">Review trip bookings and payments ↗</Link></div></section>
    </>}
  </main>;
}
