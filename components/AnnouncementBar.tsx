"use client";

import { useEffect, useState } from "react";
import { Megaphone, Sparkles } from "lucide-react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import {
  resolveTickerMessage,
  type SiteAnnouncement,
} from "@/lib/announcement";
import { useLanguage } from "./LanguageProvider";

export default function AnnouncementBar() {
  const { lang } = useLanguage();
  const [setting, setSetting] = useState<SiteAnnouncement | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;

    async function load() {
      const { data, error } = await supabase
        .from("site_settings")
        .select("*")
        .eq("id", "announcement")
        .maybeSingle();

      if (active && !error) {
        setSetting((data as SiteAnnouncement) ?? null);
      }
    }

    void load();

    const channel = supabase
      .channel("live-site-announcement")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "site_settings",
          filter: "id=eq.announcement",
        },
        (payload) => {
          if (payload.eventType === "DELETE") {
            setSetting(null);
          } else {
            setSetting((payload.new as SiteAnnouncement) ?? null);
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, []);

  const { text, isCustom } = resolveTickerMessage(lang, setting);

  return (
    <div
      className="crwo-ticker-bar relative overflow-hidden border-b border-emerald-500/30 bg-gradient-to-r from-emerald-950/90 via-emerald-900/80 to-emerald-950/90 py-2"
      role="region"
      aria-label="Latest announcement"
    >
      <div className="crwo-ticker-track flex w-max items-center gap-12 whitespace-nowrap">
        {[0, 1].map((dup) => (
          <span
            key={dup}
            className="inline-flex items-center gap-2 px-4 text-xs font-semibold tracking-wide text-emerald-100"
          >
            {isCustom ? (
              <Megaphone className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
            )}
            <span>{text}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
