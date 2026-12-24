"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function LiveReservationsRefresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = window.setInterval(() => router.refresh(), 20_000);
    return () => window.clearInterval(timer);
  }, [router]);
  return <span className="admin-status" role="status">Live · refreshes every 20 seconds</span>;
}
