"use client";

import { useEffect, useRef, useState, FormEvent } from "react";
import { MessageSquare, Send, Shield } from "lucide-react";
import { supabase, type RideMessage } from "@/lib/supabase";
import { useLanguage } from "./LanguageProvider";

interface RideChatProps {
  rideId: string;
  currentUserId: string;
  peerName?: string;
}

export default function RideChat({
  rideId,
  currentUserId,
  peerName = "Partner",
}: RideChatProps) {
  const { t } = useLanguage();
  const [messages, setMessages] = useState<RideMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;

    async function loadMessages() {
      const { data } = await supabase
        .from("ride_messages")
        .select("*")
        .eq("ride_id", rideId)
        .order("created_at", { ascending: true });

      if (active && data) {
        setMessages(data as RideMessage[]);
      }
    }

    loadMessages();

    const channel = supabase
      .channel(`ride-chat-${rideId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "ride_messages",
          filter: `ride_id=eq.${rideId}`,
        },
        (payload) => {
          const incoming = payload.new as RideMessage;
          setMessages((prev) =>
            prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
          );
        }
      )
      .subscribe();

    const pollChat = setInterval(() => {
      if (active) void loadMessages();
    }, 25000);

    return () => {
      active = false;
      clearInterval(pollChat);
      supabase.removeChannel(channel);
    };
  }, [rideId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;

    setSending(true);
    setDraft("");

    const { data, error } = await supabase
      .from("ride_messages")
      .insert({
        ride_id: rideId,
        sender_id: currentUserId,
        message: text,
      })
      .select("*")
      .single();

    if (!error && data) {
      const inserted = data as RideMessage;
      setMessages((prev) =>
        prev.some((m) => m.id === inserted.id) ? prev : [...prev, inserted]
      );
    } else {
      setDraft(text);
    }
    setSending(false);
  }

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3.5">
      <div className="mb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
          <MessageSquare className="h-4 w-4" />
          <span>
            {t.chatTitle} ({peerName})
          </span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
          <Shield className="h-3 w-3" /> {t.free}
        </span>
      </div>

      <div className="mb-2.5 max-h-44 space-y-2 overflow-y-auto rounded-xl bg-slate-900/80 p-2.5">
        {messages.filter((m) => !m.message.startsWith("__CRWO_RATING__:")).length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">
            {t.chatEmpty}
          </p>
        ) : (
          messages
            .filter((m) => !m.message.startsWith("__CRWO_RATING__:"))
            .map((msg) => {
            const mine = msg.sender_id === currentUserId;
            return (
              <div
                key={msg.id}
                className={`flex ${mine ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[82%] rounded-2xl px-3 py-1.5 text-xs ${
                    mine
                      ? "bg-emerald-500 font-medium text-slate-950"
                      : "bg-slate-800 text-slate-100"
                  }`}
                >
                  <p>{msg.message}</p>
                  <p
                    className={`mt-0.5 text-[9px] ${
                      mine ? "text-slate-900/70" : "text-slate-400"
                    }`}
                  >
                    {new Date(msg.created_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={handleSend} className="flex gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t.chatPlaceholder}
          className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!draft.trim() || sending}
          className="inline-flex items-center justify-center rounded-xl bg-emerald-500 px-3.5 py-2 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          aria-label="Send message"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
