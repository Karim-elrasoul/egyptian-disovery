import { AdminNavigation } from "./navigation";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <><AdminNavigation />{children}</>;
}
