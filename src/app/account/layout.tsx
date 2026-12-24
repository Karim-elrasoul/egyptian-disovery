import { SiteFooter, SiteHeader } from "@/components/site-shell";

export default function CustomerAreaLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <SiteHeader language="en" showCart />
      {children}
      <SiteFooter language="en" />
    </>
  );
}
