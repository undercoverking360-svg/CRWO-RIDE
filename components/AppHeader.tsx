"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Download, Heart, LogOut, Smartphone, X, Zap } from "lucide-react";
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
  const [showAppsModal, setShowAppsModal] = useState(false);

  const navLinks = [
    { href: "/ride", label: t.navRide },
    { href: "/captain", label: t.navCaptain },
    { href: "/merchant", label: "Merchant" },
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
          <Link
            href="/donate"
            title="Support / Donate CRWO"
            aria-label="Support / Donate CRWO"
            className="crwo-donate-glow inline-flex h-7 items-center gap-1 rounded-xl border border-amber-400/50 bg-amber-500/15 px-2 text-[11px] font-bold text-amber-300 transition hover:bg-amber-400 hover:text-slate-950 sm:h-8 sm:px-2.5 sm:text-xs"
          >
            <Heart className="h-3.5 w-3.5 fill-current text-rose-400" />
            <span className="hidden sm:inline">Donate</span>
          </Link>
          <button
            type="button"
            onClick={() => setShowAppsModal(true)}
            title="Download CRWO Android APKs"
            aria-label="Download CRWO Android APKs"
            className="inline-flex h-7 items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2 text-[11px] font-bold text-emerald-300 transition hover:bg-emerald-500 hover:text-slate-950 sm:h-8 sm:px-2.5 sm:text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Apps</span>
          </button>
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
      {showAppsModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-emerald-500/30 bg-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                  <Smartphone className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-black text-white">Download CRWO Android Apps</h3>
                  <p className="text-[11px] text-emerald-400">Direct GitHub APK • 0% Commission</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAppsModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-black text-white">CRWO User (Customer App)</p>
                    <p className="text-[11px] text-slate-400">0% Commission Ride App • 5.09 MB</p>
                  </div>
                </div>
                <a
                  href="https://github.com/undercoverking360-svg/CRWO-RIDE/releases/download/v1.0-customer/CRWO-Customer.apk"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2.5 text-xs font-black text-slate-950 transition hover:bg-emerald-400"
                >
                  <Download className="h-4 w-4" />
                  Download CRWO-Customer.apk
                </a>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-black text-white">CRWO Rider (Captain App)</p>
                    <p className="text-[11px] text-slate-400">0% Commission Rider App • 4.74 MB</p>
                  </div>
                </div>
                <a
                  href="https://github.com/undercoverking360-svg/CRWO-RIDE/releases/download/v1.0-rider/CRWO-Rider.apk"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-400/50 bg-amber-400 py-2.5 text-xs font-black text-slate-950 transition hover:bg-amber-300"
                >
                  <Download className="h-4 w-4" />
                  Download CRWO-Rider.apk
                </a>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-black text-white">CRWO Merchant (Vendor App)</p>
                    <p className="text-[11px] text-slate-400">Food &amp; Grocery Shop Radar • 0% Commission</p>
                  </div>
                </div>
                <a
                  href="https://github.com/undercoverking360-svg/CRWO-RIDE/releases/download/v1.0-merchant/CRWO-Merchant.apk"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-400/50 bg-sky-400 py-2.5 text-xs font-black text-slate-950 transition hover:bg-sky-300"
                >
                  <Download className="h-4 w-4" />
                  Download CRWO-Merchant.apk
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
