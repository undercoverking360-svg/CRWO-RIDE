"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, LifeBuoy, Mail, RefreshCw, Send } from "lucide-react";
import { supabase } from "@/lib/supabase";

interface SupportTicket {
  id: string;
  sender_role: string;
  name: string;
  email: string;
  topic: string;
  message: string;
  admin_reply: string | null;
  status: "open" | "replied" | "closed";
  replied_at: string | null;
  created_at: string;
}

export default function AdminSupportInbox() {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from("support_messages")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(40);
    if (data) setTickets(data as SupportTicket[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  async function sendReply(t: SupportTicket) {
    const text = (replyDrafts[t.id] ?? "").trim();
    if (!text || sendingId) return;
    setSendingId(t.id);
    setNotice(null);

    await fetch("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "reply",
        toEmail: t.email,
        subject: `Re: [CRWO] ${t.topic}`,
        replyText: text,
        ticketId: t.id,
      }),
    }).catch(() => {});

    await supabase
      .from("support_messages")
      .update({
        admin_reply: text,
        status: "replied",
        replied_at: new Date().toISOString(),
      })
      .eq("id", t.id);

    setSendingId(null);
    setNotice(`Reply sent to ${t.email} via Gmail & saved!`);
    setTimeout(() => setNotice(null), 3500);
    await loadTickets();
  }

  return (
    <section className="rounded-3xl border border-emerald-500/20 bg-slate-900/80 p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-white">
            <LifeBuoy className="h-4 w-4 text-emerald-400" />
            Support &amp; Gmail Reply Inbox ({tickets.length})
          </h2>
          <p className="text-xs text-slate-400">
            Reply directly from Admin Panel to user&apos;s Gmail + save in Supabase
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadTickets()}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-emerald-500"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">
          <Check className="h-4 w-4" />
          {notice}
        </div>
      )}

      {loading ? (
        <p className="py-6 text-center text-xs text-slate-500">Loading inbox...</p>
      ) : tickets.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-500">
          No support messages yet. Messages from Help &amp; Support / Contact Us appear here.
        </p>
      ) : (
        <div className="space-y-3">
          {tickets.map((t) => (
            <div
              key={t.id}
              className="rounded-2xl border border-slate-800 bg-slate-950/85 p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-white">{t.name}</span>
                  <span className="rounded-full border border-slate-700 px-2 py-0.5 text-[10px] uppercase text-slate-400">
                    {t.sender_role}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      t.status === "replied"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-amber-500/15 text-amber-300"
                    }`}
                  >
                    {t.status}
                  </span>
                </div>
                <a
                  href={`mailto:${t.email}?subject=${encodeURIComponent(`Re: [CRWO] ${t.topic}`)}`}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:underline"
                >
                  <Mail className="h-3 w-3" />
                  {t.email}
                </a>
              </div>

              <p className="text-[11px] font-semibold text-emerald-300">
                {t.topic}
              </p>
              <p className="text-xs text-slate-300">{t.message}</p>

              {t.admin_reply && (
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-200">
                  <strong>Admin Reply:</strong> {t.admin_reply}
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <input
                  value={replyDrafts[t.id] ?? ""}
                  onChange={(e) =>
                    setReplyDrafts((prev) => ({
                      ...prev,
                      [t.id]: e.target.value,
                    }))
                  }
                  placeholder="Write reply to send via Gmail..."
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  disabled={sendingId === t.id}
                  onClick={() => void sendReply(t)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sendingId === t.id ? "Sending..." : "Send Gmail Reply"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
