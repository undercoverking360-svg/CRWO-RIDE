"use client";

import { useState } from "react";
import { Check, LifeBuoy, Send, X } from "lucide-react";
import { supabase, type Profile } from "@/lib/supabase";

interface HelpSupportBoxProps {
  profile: Profile;
  rideId?: string | null;
  rideSummary?: string | null;
  compact?: boolean;
  onClose?: () => void;
}

export default function HelpSupportBox({
  profile,
  rideId,
  rideSummary,
  compact = false,
  onClose,
}: HelpSupportBoxProps) {
  const [open, setOpen] = useState(!compact);
  const [email, setEmail] = useState("");
  const [topic, setTopic] = useState(
    rideId ? `Ride Help (${rideId.slice(0, 8)})` : "General Support"
  );
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!message.trim() || sending) return;
    setSending(true);
    setSent(false);
    const senderEmail = email.trim() || `${profile.phone}@crwo.in`;

    try {
      await supabase.from("support_messages").insert({
        user_id: profile.id,
        ride_id: rideId ?? null,
        sender_role: profile.role,
        name: profile.full_name,
        email: senderEmail,
        topic,
        message: message.trim(),
        status: "open",
      });
    } catch {
      // Table may not be migrated yet; still forward to Gmail webhook
    }

    await fetch("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: `${profile.full_name} (${profile.role})`,
        email: senderEmail,
        topic,
        message: message.trim(),
      }),
    }).catch(() => {});

    setSending(false);
    setSent(true);
    setMessage("");
    setTimeout(() => setSent(false), 3500);
  }

  if (compact && !open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-500/30 bg-slate-900/80 py-2.5 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/10"
      >
        <LifeBuoy className="h-4 w-4" />
        Help &amp; Support (crwosupport@gmail.com)
      </button>
    );
  }

  return (
    <div className="rounded-3xl border border-emerald-500/25 bg-slate-900/85 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <LifeBuoy className="h-4 w-4 text-emerald-400" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-white">
            Help &amp; Support
          </h3>
        </div>
        {(compact || onClose) && (
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onClose?.();
            }}
            className="rounded-lg p-1 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {rideSummary && (
        <p className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-[11px] text-slate-300">
          {rideSummary}
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-2.5">
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Your Gmail (for Admin reply)"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
          />
          <select
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
          >
            {rideId && (
              <option value={`Ride Help (${rideId.slice(0, 8)})`}>
                Ride Issue ({rideId.slice(0, 8)})
              </option>
            )}
            <option value="General Support">General Support</option>
            <option value="Payment / UPI Issue">Payment / UPI Issue</option>
            <option value="Safety / Emergency Report">Safety Report</option>
            <option value="KYC / Account Help">KYC / Account Help</option>
          </select>
        </div>

        <textarea
          required
          rows={2}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Describe your issue — Admin will reply directly to your Gmail..."
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
        />

        <div className="flex items-center justify-between gap-2">
          {sent ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
              <Check className="h-3.5 w-3.5" /> Sent to CRWO Support!
            </span>
          ) : (
            <span className="text-[11px] text-slate-500">
              crwosupport@gmail.com
            </span>
          )}
          <button
            type="submit"
            disabled={sending}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
          >
            <Send className="h-3.5 w-3.5" />
            {sending ? "Sending..." : "Send"}
          </button>
        </div>
      </form>
    </div>
  );
}
