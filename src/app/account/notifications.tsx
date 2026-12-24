"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Notice = {
  id: string;
  category: string;
  title: Record<string, string>;
  body: Record<string, string>;
  href: string;
  created_at: string;
  read_at: string | null;
};

export function NotificationList({ rows, ar, showMarkAll = false }: { rows: Notice[]; ar: boolean; showMarkAll?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function mark(id?: string) {
    setBusy(true);
    setError("");
    const { error: e } = await createClient().rpc(id ? "mark_customer_notification_read" : "mark_all_customer_notifications_read", id ? { p_notification_id: id } : {});
    if (e) setError(ar ? "تعذر تحديث التنبيهات." : "Could not update notifications.");
    else router.refresh();
    setBusy(false);
  }
  return <div className="notification-list">
    {showMarkAll && rows.some(r => !r.read_at) && <button type="button" className="auth-link" disabled={busy} onClick={() => void mark()}>{ar ? "تحديد الكل كمقروء" : "Mark all as read"}</button>}
    {rows.map(n => <article className={`notification-row ${n.read_at ? "" : "unread"}`} key={n.id}>
      <div>
        <small>{n.category.replaceAll("_", " ")} · {new Intl.DateTimeFormat(ar ? "ar-EG-u-nu-latn" : "en-EG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(n.created_at))}</small>
        <b>{n.title[ar ? "ar" : "en"] ?? n.title.en ?? n.title.ar}</b>
        <p>{n.body[ar ? "ar" : "en"] ?? n.body.en ?? n.body.ar}</p>
        <Link className="auth-link" href={`/account/notifications/${n.id}`} onClick={() => { if (!n.read_at) void mark(n.id); }}>{ar ? "عرض التفاصيل" : "View details"} ↗</Link>
      </div>
      {!n.read_at && <button type="button" className="auth-link" disabled={busy} onClick={() => void mark(n.id)}>{ar ? "تحديد كمقروء" : "Mark read"}</button>}
    </article>)}
    {rows.length === 0 && <p className="empty-account">{ar ? "لا توجد تنبيهات بعد." : "No notifications yet."}</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
  </div>;
}
