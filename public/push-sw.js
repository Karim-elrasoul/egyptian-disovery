self.addEventListener("push", (event) => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch { message = {}; }
  const title = message.title || "Egyptian Discovery";
  const options = {
    body: message.body || "You have a new account update.",
    icon: "/favicon.png",
    badge: "/favicon.png",
    tag: message.tag || "egyptian-discovery-notice",
    data: { href: message.href || "/account" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = event.notification.data && event.notification.data.href;
  const target = href && href.startsWith("/") && !href.startsWith("//") ? href : "/account";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
    for (const client of clients) {
      if ("focus" in client) {
        return client.navigate(target).then(() => client.focus());
      }
    }
    return self.clients.openWindow(target);
  }));
});
