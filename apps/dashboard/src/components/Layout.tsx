import { NavLink, Outlet } from "react-router";
import { BookOpen, History, LayoutDashboard, LogOut, Repeat, Settings } from "lucide-react";
import { cx } from "./ui";

const NAV = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/recordings", label: "Request History", icon: History, end: false },
  { to: "/replays", label: "Replays", icon: Repeat, end: false },
  { to: "/settings", label: "Settings", icon: Settings, end: false },
  { to: "/docs", label: "Documentation", icon: BookOpen, end: false },
];

function Logo() {
  return (
    <div className="flex items-center gap-2 px-2">
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <rect width="32" height="32" rx="7" fill="#27272a" />
        <path
          d="M9 11h14M16 11v12M11 19l-3 3 3 3"
          fill="none"
          stroke="#34d399"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="font-semibold tracking-tight text-zinc-50">TraceBack</span>
    </div>
  );
}

export function Layout({ onSignOut }: { onSignOut: () => void }) {
  return (
    <div className="flex min-h-full flex-col md:flex-row">
      <aside className="border-b border-zinc-800 bg-zinc-950 md:sticky md:top-0 md:flex md:h-screen md:w-60 md:shrink-0 md:flex-col md:border-r md:border-b-0">
        <div className="flex items-center justify-between px-3 py-3 md:py-4">
          <Logo />
        </div>
        <nav
          aria-label="Main"
          className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-1 md:flex-col md:overflow-visible"
        >
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cx(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap transition-colors",
                  isActive
                    ? "bg-zinc-800/80 text-zinc-50"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200",
                )
              }
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="hidden border-t border-zinc-800 p-3 md:block">
          <button
            type="button"
            onClick={onSignOut}
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-zinc-500 hover:bg-zinc-900 hover:text-zinc-300"
          >
            <LogOut className="size-4" aria-hidden />
            Sign out
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto max-w-6xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
