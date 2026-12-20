"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, Zap } from "lucide-react";
import { useLanguage } from "./LanguageProvider";
import LanguageSwitcher from "./LanguageSwitcher";
import ThemeToggle from "./ThemeToggle";
import AnnouncementBar from "./AnnouncementBar";

interface AppHeaderProps {
  userName?: string | null;
  onSignOut?: () => void;
}

export default function AppHeader({ userName, onSignOut }: AppHeaderProps) {
  const pathname = usePathname();
  const { t } = useLanguage();

  const navLinks = [
    { href: "/ride", label: t.navRide },
    { href: "/captain", label: t.navCaptain },
    { href: "/admin", label: t.navAdmin },
  ];

  return (
    <header className="sticky top-0 z-50 border-b border-emerald-500/15 bg-slate-950/90 backdrop-blur-lg">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-1.5 px-2 sm:gap-2 sm:px-4">
        <Link href="/" className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/25 sm:h-8 sm:w-8">
            <Zap className="h-3.5 w-3.5 fill-current sm:h-4 sm:w-4" />
          </span>
          <div className="hidden leading-tight sm:block">
            <span className="block text-sm font-extrabold tracking-tight text-white">
              CRWO
            </span>
            <span className="block text-[10px] font-medium text-emerald-400">
              {t.brandTagline}
            </span>
          </div>
        </Link>

        <nav className="flex items-center gap-0.5 rounded-xl border border-slate-800 bg-slate-900/90 p-0.5 sm:p-1">
          {navLinks.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-semibold transition sm:px-3 sm:text-xs ${
                  active
                    ? "bg-emerald-500 text-slate-950"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <ThemeToggle />
          <LanguageSwitcher />
          {userName && (
            <span className="hidden max-w-[100px] truncate text-xs text-slate-300 md:inline">
              {userName}
            </span>
          )}
          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              title={t.signOut}
              aria-label={t.signOut}
              className="inline-flex h-7 w-7 items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-400 transition hover:border-red-500/40 hover:text-red-400 sm:h-8 sm:w-8"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
      <AnnouncementBar />
    </header>
  );
}
