import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

type PushSubscriptionBody = {
  endpoint?: unknown;
  keys?: { p256dh?: unknown; auth?: unknown };
};

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });

  let subscription: PushSubscriptionBody;
  try { subscription = await request.json() as PushSubscriptionBody; }
  catch { return NextResponse.json({ error: "Invalid subscription" }, { status: 400 }); }
  if (typeof subscription.endpoint !== "string" || !subscription.endpoint.startsWith("https://") ||
      typeof subscription.keys?.p256dh !== "string" || typeof subscription.keys?.auth !== "string") {
    return NextResponse.json({ error: "Invalid push subscription" }, { status: 400 });
  }

  const { error } = await supabase.from("push_subscriptions").upsert({
    endpoint: subscription.endpoint,
    customer_id: auth.user.id,
    subscription,
    updated_at: new Date().toISOString(),
  }, { onConflict: "endpoint" });
  if (error) return NextResponse.json({ error: "Could not save this device" }, { status: 503 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  let endpoint: unknown;
  try { endpoint = (await request.json() as { endpoint?: unknown }).endpoint; }
  catch { return NextResponse.json({ error: "Invalid subscription" }, { status: 400 }); }
  if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) return NextResponse.json({ error: "Invalid subscription" }, { status: 400 });
  const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint).eq("customer_id", auth.user.id);
  if (error) return NextResponse.json({ error: "Could not remove this device" }, { status: 503 });
  return NextResponse.json({ ok: true });
}
