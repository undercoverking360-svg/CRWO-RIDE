"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Globe } from "lucide-react";
import { LANGUAGES } from "@/lib/i18n";
import { useLanguage } from "./LanguageProvider";

export default function LanguageSwitcher() {
  const { lang, setLang, t } = useLanguage();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const current = LANGUAGES.find((l) => l.code === lang) ?? LANGUAGES[0];

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={t.selectLanguage}
        aria-expanded={open}
        className="inline-flex h-7 items-center gap-1 rounded-xl border border-emerald-500/30 bg-slate-900 px-2 text-[11px] font-semibold text-emerald-300 transition hover:border-emerald-400 hover:bg-emerald-500/10 sm:h-8 sm:gap-1.5 sm:px-2.5 sm:text-xs"
      >
        <Globe className="h-3 w-3 shrink-0 sm:h-3.5 sm:w-3.5" />
        <span className="max-w-[54px] truncate sm:max-w-[80px]">{current.nativeLabel}</span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 transition ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-10 z-[100] w-44 overflow-hidden rounded-2xl border border-emerald-500/25 bg-slate-950/95 p-1.5 shadow-2xl shadow-black/70 backdrop-blur-lg"
        >
          {LANGUAGES.map((item) => {
            const active = item.code === lang;
            return (
              <button
                key={item.code}
                type="button"
                role="menuitem"
                onClick={() => {
                  setLang(item.code);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition ${
                  active
                    ? "bg-emerald-500 font-bold text-slate-950"
                    : "text-slate-200 hover:bg-slate-800/90"
                }`}
              >
                <span className="flex flex-col leading-tight">
                  <span className="text-[13px] font-semibold">
                    {item.nativeLabel}
                  </span>
                  <span
                    className={`text-[9px] ${
                      active ? "text-slate-900/75" : "text-slate-500"
                    }`}
                  >
                    {item.englishName}
                  </span>
                </span>
                {active && <Check className="h-3.5 w-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
