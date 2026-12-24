"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Locale } from "@/components/site-shell";

type Notice = {
  id: string;
  category: string;
  title: Record<string, string>;
  body: Record<string, string>;
  href: string;
  created_at: string;
  read_at: string | null;
};

type Tab = "all" | "announcements";

function NotificationPopoverPortal({ mobile, children }: { mobile: boolean; children: ReactNode }) {
  return mobile && typeof document !== "undefined" ? createPortal(children, document.body) : children;
}

function decodeApplicationKey(value: string) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const raw = window.atob(padded);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

export function NotificationBell({ language }: { language: Locale }) {
  const ar = language === "ar";
  const router = useRouter();
  const pathname = usePathname();
  const [userId, setUserId] = useState<string | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [devicePermission, setDevicePermission] = useState<NotificationPermission | "unsupported">("default");
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState("");
  const [mobileViewport, setMobileViewport] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 560px)");
    const update = () => setMobileViewport(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      setDevicePermission(typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported");
    });
  }, []);

  async function refreshNotices() {
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    setUserId(auth.user?.id ?? null);
    if (!auth.user) {
      setNotices([]);
      return;
    }
    const { data, error: queryError } = await supabase
      .from("customer_notifications")
      .select("id,category,title,body,href,created_at,read_at")
      .order("created_at", { ascending: false })
      .limit(20);
    if (queryError) {
      setError(ar ? "تعذر تحميل التنبيهات الآن." : "Notifications could not be loaded right now.");
      return;
    }
    setNotices((data ?? []) as Notice[]);
    setError("");
  }

  useEffect(() => {
    let active = true;
    const supabase = createClient();
    const load = async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!active) return;
      setUserId(auth.user?.id ?? null);
      if (!auth.user) {
        setNotices([]);
        return;
      }
      const { data, error: queryError } = await supabase
        .from("customer_notifications")
        .select("id,category,title,body,href,created_at,read_at")
        .order("created_at", { ascending: false })
        .limit(20);
      if (!active) return;
      if (queryError) setError(ar ? "تعذر تحميل التنبيهات الآن." : "Notifications could not be loaded right now.");
      else setNotices((data ?? []) as Notice[]);
    };
    void load();
    const { data } = supabase.auth.onAuthStateChange(() => {
      window.setTimeout(() => { if (active) void load(); }, 0);
    });
    const timer = window.setInterval(() => { if (active && userId) void refreshNotices(); }, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
      data.subscription.unsubscribe();
    };
    // Auth subscription handles identity changes; the timer refreshes the live feed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ar, userId]);

  useEffect(() => {
    if (!userId) return;
    if ("serviceWorker" in navigator && "PushManager" in window) {
      void navigator.serviceWorker.ready.then((registration) => registration.pushManager.getSubscription()).then((subscription) => {
        setPushEnabled(Boolean(subscription));
      }).catch(() => setPushEnabled(false));
    }
    const supabase = createClient();
    const channel = supabase.channel(`customer-device-notifications:${userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "customer_notifications", filter: `customer_id=eq.${userId}` }, (payload) => {
        const notice = payload.new as Notice;
        setNotices((current) => [notice, ...current.filter((item) => item.id !== notice.id)].slice(0, 20));
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [userId, language, ar, router]);

  const enableDeviceNotifications = useCallback(async () => {
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setDevicePermission("unsupported");
      setPushMessage(ar ? "هذا المتصفح لا يدعم الإشعارات الفورية." : "This browser does not support web push notifications.");
      return;
    }
    setPushBusy(true);
    setPushMessage("");
    try {
      let permission = Notification.permission;
      if (permission === "default") permission = await Notification.requestPermission();
      setDevicePermission(permission);
      if (permission !== "granted") {
        setPushMessage(ar ? "اسمح بالإشعارات من إعدادات المتصفح لتفعيلها." : "Allow notifications in your browser settings to turn them on.");
        return;
      }
      await navigator.serviceWorker.register("/push-sw.js");
      const readyRegistration = await navigator.serviceWorker.ready;
      const existing = await readyRegistration.pushManager.getSubscription();
      if (existing && pushEnabled) {
        const removed = await fetch("/api/push/subscription", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: existing.endpoint }) });
        if (!removed.ok) throw new Error("subscription_remove_failed");
        await existing.unsubscribe();
        setPushEnabled(false);
        setPushMessage(ar ? "تم إيقاف إشعارات هذا الجهاز." : "Push notifications are off for this device.");
        return;
      }
      const publicKey = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY;
      if (!publicKey) throw new Error("push_not_configured");
      const subscription = existing ?? await readyRegistration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeApplicationKey(publicKey) });
      const saved = await fetch("/api/push/subscription", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(subscription) });
      if (!saved.ok) throw new Error("subscription_save_failed");
      setPushEnabled(true);
      setPushMessage(ar ? "ستصلك التنبيهات على هذا الجهاز." : "Push notifications are on for this device.");
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      setPushMessage(code === "push_not_configured" ? (ar ? "إعداد الإشعارات غير مكتمل بعد." : "Web push is not configured yet.") : (ar ? "تعذر تفعيل الإشعارات على هذا الجهاز." : "Could not enable notifications on this device."));
    } finally { setPushBusy(false); }
  }, [ar, pushEnabled]);

  useEffect(() => {
    if (!userId || devicePermission !== "default" || !process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY) return;
    const requestOnFirstGesture = () => {
      const key = "ed-browser-notification-permission-requested";
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, "1");
      void enableDeviceNotifications();
    };
    document.addEventListener("pointerdown", requestOnFirstGesture, { capture: true });
    document.addEventListener("keydown", requestOnFirstGesture, { capture: true });
    return () => {
      document.removeEventListener("pointerdown", requestOnFirstGesture, { capture: true });
      document.removeEventListener("keydown", requestOnFirstGesture, { capture: true });
    };
  }, [devicePermission, enableDeviceNotifications, userId]);

  const unreadCount = notices.filter((notice) => !notice.read_at).length;
  const visibleNotices = useMemo(
    () => tab === "announcements" ? notices.filter((notice) => notice.category === "system") : notices,
    [notices, tab],
  );

  async function markRead(id?: string) {
    if (!userId || busy) return;
    setBusy(true);
    const { error: markError } = await createClient().rpc(
      id ? "mark_customer_notification_read" : "mark_all_customer_notifications_read",
      id ? { p_notification_id: id } : {},
    );
    if (markError) setError(ar ? "تعذر تحديث التنبيه." : "Could not update the notification.");
    else {
      const now = new Date().toISOString();
      setNotices((current) => current.map((notice) =>
        (!id || notice.id === id) ? { ...notice, read_at: notice.read_at ?? now } : notice,
      ));
    }
    setBusy(false);
  }

  async function openNotice(notice: Notice) {
    if (!notice.read_at) await markRead(notice.id);
    setOpen(false);
    router.push(`/account/notifications/${notice.id}`);
  }

  function openLogin() {
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    window.sessionStorage.setItem("ed-return-after-auth", current);
    router.push(`/account/login?next=${encodeURIComponent(current)}`);
    setOpen(false);
  }

  return (
    <div className="notification-bell-wrap">
      {pathname !== "/account/notifications" && <button
        type="button"
        className="notification-bell-button"
        aria-label={ar ? `التنبيهات${unreadCount ? `، ${unreadCount} غير مقروء` : ""}` : `Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => { setOpen((value) => !value); if (!open && userId) void refreshNotices(); }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
        {unreadCount > 0 && <span className="notification-bell-count">{unreadCount > 9 ? "9+" : unreadCount}</span>}
      </button>}

      {open && (
        <NotificationPopoverPortal mobile={mobileViewport}>
        <section className={`notification-popover${mobileViewport ? " notification-popover-mobile" : ""}`} role="dialog" aria-label={ar ? "التنبيهات والإعلانات" : "Notifications and announcements"}>
          <header className="notification-popover-head">
            <div>
              <strong>{ar ? "التنبيهات" : "Notifications"}</strong>
              <span>{ar ? "تحديثات حسابك وإعلانات الموقع" : "Account updates and site announcements"}</span>
            </div>
            <button type="button" aria-label={ar ? "إغلاق" : "Close"} onClick={() => setOpen(false)}>×</button>
          </header>
          <div className="notification-popover-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "all"} onClick={() => setTab("all")}>{ar ? "الكل" : "All"}</button>
            <button type="button" role="tab" aria-selected={tab === "announcements"} onClick={() => setTab("announcements")}>{ar ? "الإعلانات" : "Announcements"}</button>
            {!!unreadCount && userId && <button className="notification-mark-all" type="button" disabled={busy} onClick={() => void markRead()}>{ar ? "تحديد الكل كمقروء" : "Mark all read"}</button>}
          </div>
          {userId && (
            <div className="notification-device-option">
              <span>{pushMessage || (devicePermission === "unsupported" ? (ar ? "هذا المتصفح لا يدعم الإشعارات الفورية." : "This browser does not support web push notifications.") : devicePermission === "denied" ? (ar ? "تم حظر الإشعارات. غيّر الإذن من إعدادات المتصفح." : "Notifications are blocked. Change permission in browser settings.") : pushEnabled ? (ar ? "إشعارات هذا الجهاز مفعّلة." : "Push notifications are on for this device.") : (ar ? "استقبل التنبيهات حتى عند إغلاق الموقع." : "Receive alerts even when the site is closed."))}</span>
              {devicePermission !== "unsupported" && devicePermission !== "denied" && <button type="button" disabled={pushBusy} onClick={() => void enableDeviceNotifications()}>{pushBusy ? (ar ? "جارٍ التحديث…" : "Updating…") : pushEnabled ? (ar ? "إيقاف" : "Turn off") : (ar ? "تفعيل إشعارات الجهاز" : "Enable web push")}</button>}
            </div>
          )}
          {!userId ? (
            <div className="notification-empty">
              <p>{ar ? "سجّل الدخول لمشاهدة تنبيهات حسابك وإعلانات الموقع." : "Sign in to view your account notifications and announcements."}</p>
              <button type="button" onClick={openLogin}>{ar ? "تسجيل الدخول" : "Sign in"} ↗</button>
            </div>
          ) : error ? (
            <p className="notification-empty" role="alert">{error}</p>
          ) : visibleNotices.length ? (
            <div className="notification-popover-list">
              {visibleNotices.map((notice) => (
                <button type="button" className={`notification-popover-item ${notice.read_at ? "" : "unread"}`} key={notice.id} onClick={() => void openNotice(notice)}>
                  <span className="notification-item-topline">
                    <b>{notice.title[language] ?? notice.title.en ?? (ar ? "تنبيه" : "Notification")}</b>
                    {notice.category === "system" && <i>{ar ? "إعلان" : "Announcement"}</i>}
                  </span>
                  <span>{notice.body[language] ?? notice.body.en}</span>
                  <small>{new Intl.DateTimeFormat(ar ? "ar-EG-u-nu-latn" : "en-EG", { dateStyle: "medium", timeZone: "Africa/Cairo" }).format(new Date(notice.created_at))}</small>
                </button>
              ))}
            </div>
          ) : (
            <p className="notification-empty">{tab === "announcements" ? (ar ? "لا توجد إعلانات جديدة." : "No announcements yet.") : (ar ? "لا توجد تنبيهات بعد." : "You’re all caught up.")}</p>
          )}
          {userId && <Link className="notification-view-all" href="/account/notifications" onClick={() => setOpen(false)}>{ar ? "عرض كل التنبيهات" : "View all notifications"} ↗</Link>}
        </section>
        </NotificationPopoverPortal>
      )}
    </div>
  );
}
