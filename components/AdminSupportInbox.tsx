"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, LifeBuoy, Mail, RefreshCw, Send } from "lucide-react";
import { supabase } from "@/lib/supabase";

interface SupportTicket {
  id: string;
  ride_id: string | null;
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

interface RidePartyInfo {
  ride: {
    id: string;
    pickup_address: string;
    drop_address: string;
    fare_amount: number;
    distance_km: number;
    status: string;
    vehicle_type: string;
  };
  customer?: { full_name: string; phone: string } | null;
  rider?: {
    full_name: string;
    phone: string;
    vehicle_type: string | null;
    vehicle_number: string | null;
  } | null;
}

export default function AdminSupportInbox() {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [rideDetails, setRideDetails] = useState<Record<string, RidePartyInfo>>({});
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
    if (data) {
      const list = data as SupportTicket[];
      setTickets(list);
      const rideIds = Array.from(
        new Set(list.map((x) => x.ride_id).filter(Boolean) as string[])
      );
      if (rideIds.length > 0) {
        const { data: ridesData } = await supabase
          .from("rides")
          .select(
            "id, customer_id, rider_id, pickup_address, drop_address, fare_amount, distance_km, status, vehicle_type"
          )
          .in("id", rideIds);
        if (ridesData && ridesData.length > 0) {
          const userIds = Array.from(
            new Set(
              ridesData
                .flatMap((r) => [r.customer_id, r.rider_id])
                .filter(Boolean) as string[]
            )
          );
          const profMap: Record<
            string,
            {
              full_name: string;
              phone: string;
              vehicle_type: string | null;
              vehicle_number: string | null;
            }
          > = {};
          if (userIds.length > 0) {
            const { data: profs } = await supabase
              .from("profiles")
              .select("id, full_name, phone, vehicle_type, vehicle_number")
              .in("id", userIds);
            if (profs) {
              for (const p of profs) {
                profMap[p.id] = p;
              }
            }
          }
          const nextMap: Record<string, RidePartyInfo> = {};
          for (const r of ridesData) {
            nextMap[r.id] = {
              ride: r,
              customer: r.customer_id ? profMap[r.customer_id] ?? null : null,
              rider: r.rider_id ? profMap[r.rider_id] ?? null : null,
            };
          }
          setRideDetails(nextMap);
        }
      }
    }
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

              {t.ride_id && rideDetails[t.ride_id] && (
                <div className="rounded-xl border border-amber-500/25 bg-amber-950/20 p-3 text-[11px] space-y-1">
                  <p className="font-bold text-amber-300">
                    Order #{t.ride_id.slice(0, 8)} • ₹
                    {rideDetails[t.ride_id].ride.fare_amount} (
                    {rideDetails[t.ride_id].ride.distance_km} km •{" "}
                    {rideDetails[t.ride_id].ride.status})
                  </p>
                  <p className="text-slate-300">
                    {rideDetails[t.ride_id].ride.pickup_address} →{" "}
                    {rideDetails[t.ride_id].ride.drop_address}
                  </p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-slate-200">
                    <span>
                      👤 Customer:{" "}
                      <strong>
                        {rideDetails[t.ride_id].customer?.full_name ?? "—"}
                      </strong>{" "}
                      ({rideDetails[t.ride_id].customer?.phone ?? "—"})
                    </span>
                    <span>
                      🏍️ Rider:{" "}
                      <strong>
                        {rideDetails[t.ride_id].rider?.full_name ?? "Unassigned"}
                      </strong>{" "}
                      ({rideDetails[t.ride_id].rider?.phone ?? "—"}{" "}
                      {rideDetails[t.ride_id].rider?.vehicle_number
                        ? `• ${rideDetails[t.ride_id].rider?.vehicle_number}`
                        : ""}
                      )
                    </span>
                  </div>
                </div>
              )}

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
