const paths: Record<string, React.ReactNode> = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></>,
  mountain: <><path d="m2 19 7-12 4 7 3-5 6 10Z"/><path d="m6 12 3 2 2-3"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18"/></>,
  users: <><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m2-15a3 3 0 0 1 0 6m4 9v-2a6 6 0 0 0-4-5"/></>,
  pin: <><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></>,
  box: <><path d="m3 7 9-4 9 4v10l-9 4-9-4Zm0 0 9 5 9-5m-9 5v9"/></>,
  chart: <><path d="M3 20h18M6 16v-5m6 5V5m6 11V8"/></>,
  settings: <><circle cx="12" cy="12" r="4"/><path d="m9 3-1 3-3 1-2 4 2 3 1 4 4 3 3-2 4-1 3-4-1-4-3-3-3-4Z"/></>,
  search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>,
  menu: <><path d="M3 6h18M3 12h18M3 18h18"/></>,
  clipboard: <><rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 5V3h6v2m-7 7h8m-8 4h6"/></>,
  wallet: <><rect x="3" y="5" width="18" height="15" rx="3"/><path d="M21 11h-6v5h6M6 5V3h12"/></>,
  support: <><path d="M3 12a9 9 0 0 1 18 0v5a3 3 0 0 1-3 3h-4"/><path d="M3 12h4v6H3Zm18 0h-4v6h4Z"/></>,
};
export function AdminIcon({ name }: { name: string }) {
  return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name] ?? paths.clipboard}</svg>;
}
