import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { sendNotification, setVapidDetails, type PushSubscription } from "web-push";

type NotificationRow = {
  id: string;
  title: Record<string, string>;
  body: Record<string, string>;
  href: string;
};
type SubscriptionRow = { endpoint: string; subscription: PushSubscription };
type DeliveryPayload = {
  notification?: NotificationRow;
  recipientEmail?: string | null;
  emailEnabled?: boolean;
  language?: string;
  subscriptions?: SubscriptionRow[];
};

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function safeHref(href: string) {
  return href.startsWith("/") && !href.startsWith("//") ? href : "/account";
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
}

export async function POST(request: Request) {
  const expectedSecret = process.env.NOTIFICATION_WEBHOOK_SECRET;
  const suppliedSecret = request.headers.get("x-notification-webhook-secret") ?? "";
  if (!expectedSecret || !safeEqual(suppliedSecret, expectedSecret)) return NextResponse.json({ error: "Not authorized" }, { status: 401 });

  let payload: DeliveryPayload;
  try { payload = await request.json() as DeliveryPayload; }
  catch { return NextResponse.json({ error: "Invalid delivery event" }, { status: 400 }); }
  const notice = payload.notification;
  if (!notice?.id || !notice.title || !notice.body) return NextResponse.json({ error: "Missing notification" }, { status: 400 });
  const locale = payload.language === "ar" ? "ar" : "en";
  const title = notice.title[locale] ?? notice.title.en ?? "Egyptian Discovery";
  const body = notice.body[locale] ?? notice.body.en ?? "You have a new account update.";
  const href = safeHref(notice.href ?? "/account");
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://egyptian-discovery.vercel.app").replace(/\/$/, "");

  const vapidPublicKey = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY;
  const vapidPrivateKey = process.env.WEB_PUSH_PRIVATE_KEY;
  const vapidSubject = process.env.WEB_PUSH_SUBJECT ?? siteUrl;
  const canPush = Boolean(vapidPublicKey && vapidPrivateKey && payload.subscriptions?.length);
  if (canPush) setVapidDetails(vapidSubject, vapidPublicKey!, vapidPrivateKey!);

  const pushResults = await Promise.allSettled((canPush ? payload.subscriptions! : []).map(({ subscription }) =>
    sendNotification(subscription, JSON.stringify({ title, body, href, tag: notice.id }), { TTL: 60 * 60 }),
  ));

  let emailStatus: "sent" | "not_configured" | "not_opted_in" | "failed" = "not_opted_in";
  if (payload.emailEnabled && payload.recipientEmail) {
    const apiKey = process.env.RESEND_API_KEY;
    const sender = process.env.RESEND_FROM_EMAIL;
    if (!apiKey || !sender) emailStatus = "not_configured";
    else {
      try {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `customer-notification/${notice.id}` },
          body: JSON.stringify({
            from: sender,
            to: [payload.recipientEmail],
            subject: title,
            text: `${body}\n\n${siteUrl}${href}`,
            html: `<main dir="${locale === "ar" ? "rtl" : "ltr"}" style="font-family:Arial,sans-serif;max-width:600px;margin:32px auto;color:#231f1a"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(body)}</p><p><a href="${escapeHtml(`${siteUrl}${href}`)}" style="color:#d95032">${locale === "ar" ? "عرض التحديث" : "View this update"}</a></p><p style="color:#777;font-size:12px">Egyptian Discovery</p></main>`,
          }),
        });
        emailStatus = response.ok ? "sent" : "failed";
        if (!response.ok) console.error("Resend delivery failed with status", response.status);
      } catch (error) {
        emailStatus = "failed";
        console.error("Resend delivery failed", error instanceof Error ? error.message : "unknown error");
      }
    }
  }
  return NextResponse.json({ ok: true, emailStatus, pushSent: pushResults.filter((result) => result.status === "fulfilled").length, pushFailed: pushResults.filter((result) => result.status === "rejected").length });
}
