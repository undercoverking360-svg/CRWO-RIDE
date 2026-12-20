"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "./ThemeProvider";

export default function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const isLight = theme === "light";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={isLight ? "Dark Mode" : "Light Mode"}
      aria-label={isLight ? "Switch to dark mode" : "Switch to light mode"}
      className="theme-toggle-btn inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-slate-900 text-emerald-300 transition hover:border-emerald-400 hover:bg-emerald-500/15 sm:h-8 sm:w-8"
    >
      {isLight ? (
        <Moon className="h-3.5 w-3.5" />
      ) : (
        <Sun className="h-3.5 w-3.5" />
      )}
    </button>
  );
}
