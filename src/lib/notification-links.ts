export function notificationDestination(href: string | null | undefined): string | null {
  if (!href || !href.startsWith("/") || href.startsWith("//") || href.includes("\\")) return null;
  if (href.startsWith("/account#booking-")) return href.replace("/account#", "/account?tab=trips#");
  if (href.startsWith("/account#store-order-")) return href.replace("/account#", "/account?tab=store#");
  if (href === "/account") return "/account?tab=overview";
  return href;
}
