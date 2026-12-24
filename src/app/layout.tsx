import type { Metadata, Viewport } from "next";
import { Cairo, Outfit, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import "./expedition-home.css";
import "./theme.css";
import "leaflet/dist/leaflet.css";
import { ThemeControl } from "@/components/theme-control";

const outfit = Outfit({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-display",
  display: "swap",
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const cairo = Cairo({
  subsets: ["arabic"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-arabic",
  display: "swap",
});

function productionMetadataBase(): URL | undefined {
  const candidate = process.env.NEXT_PUBLIC_SITE_URL;
  if (!candidate) return undefined;
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

export const metadata: Metadata = {
  metadataBase: productionMetadataBase(),
  title: "Egyptian Discovery — Modern Expeditions Across Egypt",
  description:
    "Small-group expeditions, desert camps, mountain trails, and Red Sea escapes across Egypt.",
  applicationName: "Egyptian Discovery",
  icons: { icon: [{ url: "/favicon-v2.png", sizes: "512x512", type: "image/png" }], apple: "/favicon-v2.png" },
  openGraph: {
    title: "Egyptian Discovery",
    description: "A different side of Egypt is closer than you think.",
    type: "website",
  },
};

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: "#faf9f6",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${outfit.variable} ${jakarta.variable} ${cairo.variable}`}
    >
      <head><script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem('ed-theme');document.documentElement.dataset.theme=t==='dark'||t==='light'?t:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}catch(e){}` }}/></head>
      <body>{children}<ThemeControl /></body>
    </html>
  );
}
