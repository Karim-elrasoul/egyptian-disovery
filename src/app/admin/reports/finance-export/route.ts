import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

function csvCell(value: unknown) { const text = String(value ?? ""); return `"${text.replaceAll('"', '""')}"`; }
function validDay(value: string | null) { if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null; const parsed=new Date(`${value}T00:00:00.000Z`); return Number.isNaN(parsed.valueOf())||parsed.toISOString().slice(0,10)!==value?null:value; }
function piastresToEgp(value: string | number) { const amount = BigInt(String(value)); return `${amount / 100n}.${String(amount % 100n).padStart(2, "0")}`; }

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { data: admin } = await supabase.from("admin_identities").select("user_id").eq("user_id", auth.user.id).eq("is_active", true).maybeSingle();
  const { data: assurance } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (!admin || assurance?.currentLevel !== "aal2") return NextResponse.json({ error: "Administrator access required" }, { status: 403 });

  const params = new URL(request.url).searchParams;
  const from = validDay(params.get("from"));
  const to = validDay(params.get("to"));
  if (!from || !to || from > to) return NextResponse.json({ error: "Select a valid date range" }, { status: 400 });
  const start = `${from}T00:00:00.000Z`;
  const end = new Date(`${to}T00:00:00.000Z`); end.setUTCDate(end.getUTCDate() + 1);
  const endExclusive = end.toISOString();
  const [tripPayments, tripRefunds, storePayments, storeRefunds, supplierCosts] = await Promise.all([
    supabase.from("payment_submissions").select("booking_id,amount_piasters,payment_method,evidence_path,verified_at").in("status", ["verified", "refund_pending", "partially_refunded", "refunded"]).gte("verified_at", start).lt("verified_at", endExclusive).limit(5000),
    supabase.from("booking_refunds").select("booking_id,amount_piasters,external_reference,refunded_at,note").gte("refunded_at", start).lt("refunded_at", endExclusive).limit(5000),
    supabase.from("store_payments").select("order_id,amount_piasters,payment_method,payment_proof_path,reviewed_at").in("status", ["verified", "partially_refunded", "refunded"]).gte("reviewed_at", start).lt("reviewed_at", endExclusive).limit(5000),
    supabase.from("store_order_refunds").select("order_id,amount_piasters,external_reference,refunded_at,reason").gte("refunded_at", start).lt("refunded_at", endExclusive).limit(5000),
    supabase.from("trip_supplier_costs").select("trip_id,supplier_id,cost_type,amount_piasters,paid_at,external_reference").not("paid_at", "is", null).gte("paid_at", start).lt("paid_at", endExclusive).limit(5000),
  ]);
  const failed = [tripPayments, tripRefunds, storePayments, storeRefunds, supplierCosts].find((result) => result.error);
  if (failed?.error) return NextResponse.json({ error: "Could not load the finance records. Check migrations and administrator access." }, { status: 503 });
  const bookingIds = [...new Set((tripPayments.data ?? []).map((row) => row.booking_id).filter(Boolean))] as string[];
  const tripIds = [...new Set((supplierCosts.data ?? []).map((row) => row.trip_id))];
  const supplierIds = [...new Set((supplierCosts.data ?? []).map((row) => row.supplier_id))];
  const [{ data: bookings }, { data: trips }, { data: suppliers }] = await Promise.all([
    bookingIds.length ? supabase.from("bookings").select("id,reference,trip_snapshot").in("id", bookingIds) : Promise.resolve({ data: [] }),
    tripIds.length ? supabase.from("trips").select("id,name_en,name_ar").in("id", tripIds) : Promise.resolve({ data: [] }),
    supplierIds.length ? supabase.from("trip_suppliers").select("id,name").in("id", supplierIds) : Promise.resolve({ data: [] }),
  ]);
  const bookingMap = new Map((bookings ?? []).map((row) => [row.id, row]));
  const tripMap = new Map((trips ?? []).map((row) => [row.id, row]));
  const supplierMap = new Map((suppliers ?? []).map((row) => [row.id, row]));
  const rows: string[][] = [["date_utc", "record_type", "reference", "description", "method_or_cost_type", "amount_egp", "proof_photo_path"]];
  for (const row of tripPayments.data ?? []) { const booking = row.booking_id ? bookingMap.get(row.booking_id) : undefined; rows.push([row.verified_at ?? "", "trip_payment", booking?.reference ?? row.booking_id ?? "", "Trip customer payment", row.payment_method, piastresToEgp(row.amount_piasters), row.evidence_path ?? ""]); }
  for (const row of tripRefunds.data ?? []) rows.push([row.refunded_at, "trip_refund", row.booking_id ?? "", row.note ?? "Manual trip refund", "manual refund", `-${piastresToEgp(row.amount_piasters)}`, /^[0-9a-f]{8}-[0-9a-f-]{27}\/refund\//i.test(row.external_reference ?? "") ? row.external_reference! : ""]);
  for (const row of storePayments.data ?? []) rows.push([row.reviewed_at ?? "", "store_payment", row.order_id, "Store customer payment", row.payment_method, piastresToEgp(row.amount_piasters), row.payment_proof_path ?? ""]);
  for (const row of storeRefunds.data ?? []) rows.push([row.refunded_at, "store_refund", row.order_id, row.reason, "manual refund", `-${piastresToEgp(row.amount_piasters)}`, /^[0-9a-f]{8}-[0-9a-f-]{27}\/refund\//i.test(row.external_reference ?? "") ? row.external_reference! : ""]);
  for (const row of supplierCosts.data ?? []) { const trip = tripMap.get(row.trip_id); const supplier = supplierMap.get(row.supplier_id); rows.push([row.paid_at ?? "", "supplier_cost", row.trip_id, `${trip?.name_en ?? trip?.name_ar ?? "Trip"} · ${supplier?.name ?? "Supplier"}`, row.cost_type, `-${piastresToEgp(row.amount_piasters)}`, /^[0-9a-f]{8}-[0-9a-f-]{27}\/supplier-cost\//i.test(row.external_reference ?? "") ? row.external_reference! : ""]); }
  const content = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
  return new NextResponse(content, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="egypt-discovery-finance-${from}-to-${to}.csv"`, "Cache-Control": "private, no-store" } });
}
