import type { Metadata } from "next";
import "./globals.css";
import "./expedition-home.css";

function productionMetadataBase(): URL | undefined {
  const candidate=process.env.NEXT_PUBLIC_SITE_URL;
  if(!candidate)return undefined;
  try { const url=new URL(candidate); return url.protocol==="https:"?url:undefined; } catch { return undefined; }
}

export const metadata: Metadata = {
  metadataBase: productionMetadataBase(),
  title: "Egyptian Discovery — Journeys beyond the familiar",
  description: "Small-group adventures and discovery trips across Egypt.",
  applicationName: "Egyptian Discovery",
  icons: { icon: "/brand-mark.png", apple: "/brand-mark.png" },
  openGraph: {
    title: "Egyptian Discovery",
    description: "A different side of Egypt is closer than you think.",
    type: "website",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
