"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, LifeBuoy, Mail, RefreshCw, Send } from "lucide-react";
import { supabase } from "@/lib/supabase";

interface SupportTicket {
  id: string;
  ride_id: string | null;
  order_id?: string | null;
  order_code?: string | null;
  category?: string | null;
  reason?: string | null;
  image_url?: string | null;
  rider_name?: string | null;
  rider_phone?: string | null;
  restaurant_name?: string | null;
  restaurant_phone?: string | null;
  customer_phone?: string | null;
  verified_by_admin?: boolean;
  reopen_count?: number;
  reopen_note?: string | null;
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

function getCat(t: SupportTicket): "ride" | "parcel" | "food" | "general" {
  const c = (t.category || "").toLowerCase();
  if (c === "food" || c === "parcel" || c === "ride") return c;
  const tp = (t.topic || "").toLowerCase();
  if (tp.includes("food") || t.restaurant_name) return "food";
  if (tp.includes("parcel")) return "parcel";
  if (tp.includes("ride") || t.ride_id) return "ride";
  return "general";
}

export default function AdminSupportInbox() {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [rideDetails, setRideDetails] = useState<Record<string, RidePartyInfo>>({});
  const [loading, setLoading] = useState(true);
  const [qTab, setQTab] = useState<"ride" | "parcel" | "food" | "all">("food");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from("support_messages")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    if (data) {
      const list = data as SupportTicket[];
      setTickets(list);
      const rideIds = Array.from(
        new Set(list.map((x) => x.ride_id).filter(Boolean) as string[])
      );
      if (rideIds.length > 0) {
        const { data: ridesData } = await supabase
          .from("rides")
          .select("id, customer_id, rider_id, pickup_address, drop_address, fare_amount, distance_km, status, vehicle_type")
          .in("id", rideIds);
        if (ridesData && ridesData.length > 0) {
          const userIds = Array.from(
            new Set(ridesData.flatMap((r) => [r.customer_id, r.rider_id]).filter(Boolean) as string[])
          );
          const profMap: Record<string, { full_name: string; phone: string; vehicle_type: string | null; vehicle_number: string | null }> = {};
          if (userIds.length > 0) {
            const { data: profs } = await supabase
              .from("profiles")
              .select("id, full_name, phone, vehicle_type, vehicle_number")
              .in("id", userIds);
            for (const p of profs || []) profMap[p.id] = p;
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
        verified_by_admin: true,
        replied_at: new Date().toISOString(),
      })
      .eq("id", t.id);

    setSendingId(null);
    setReplyDrafts((prev) => ({ ...prev, [t.id]: "" }));
    setNotice(`Verified & reply sent to customer order + ${t.email}!`);
    setTimeout(() => setNotice(null), 3500);
    await loadTickets();
  }

  const rideQ = tickets.filter((t) => getCat(t) === "ride");
  const parcelQ = tickets.filter((t) => getCat(t) === "parcel");
  const foodQ = tickets.filter((t) => getCat(t) === "food");
  const shown = qTab === "ride" ? rideQ : qTab === "parcel" ? parcelQ : qTab === "food" ? foodQ : tickets;
  const pendCount = (arr: SupportTicket[]) => arr.filter((x) => x.status === "open").length;

  return (
    <section className="rounded-3xl border-2 border-amber-500/30 bg-slate-900/90 p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-black text-white">
            <LifeBuoy className="h-5 w-5 text-emerald-400" />
            Customer Query Center
          </h2>
          <p className="text-xs text-slate-400">
            Ride, Parcel &amp; Food disputes — verify &amp; send direct reply to customer order screen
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

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["ride", "🚗 Ride Queries", rideQ, "border-sky-400 bg-sky-500 text-slate-950"],
            ["parcel", "📦 Parcel Queries", parcelQ, "border-amber-400 bg-amber-400 text-slate-950"],
            ["food", "🍽️ Food Queries", foodQ, "border-emerald-400 bg-emerald-500 text-slate-950"],
            ["all", "✉️ All / General", tickets, "border-slate-300 bg-white text-slate-950"],
          ] as const
        ).map(([id, lbl, arr, activeCls]) => (
          <button
            key={id}
            type="button"
            onClick={() => setQTab(id)}
            className={`rounded-2xl border px-4 py-2 text-xs font-black transition ${
              qTab === id ? activeCls : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500"
            }`}
          >
            {lbl} ({arr.length})
            {pendCount(arr) > 0 && (
              <span className="ml-1.5 rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] font-black text-white">
                {pendCount(arr)} Pending
              </span>
            )}
          </button>
        ))}
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-2 text-xs text-emerald-200">
          <Check className="h-4 w-4" />
          {notice}
        </div>
      )}

      {loading ? (
        <p className="py-6 text-center text-xs text-slate-500">Loading queries...</p>
      ) : shown.length === 0 ? (
        <p className="rounded-2xl border border-slate-800 bg-slate-950 py-8 text-center text-xs text-slate-400">
          No {qTab.toUpperCase()} queries right now.
        </p>
      ) : (
        <div className="space-y-3">
          {shown.map((t) => {
            const cat = getCat(t);
            const isReopened = t.status === "open" && Number(t.reopen_count || 0) > 0;
            return (
              <div
                key={t.id}
                className={`rounded-2xl border ${t.status === "open" ? "border-amber-400/45" : "border-slate-800"} bg-slate-950/90 p-4 space-y-3`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[10px] font-black uppercase text-white">
                      {cat}
                    </span>
                    {(t.order_code || t.order_id) && (
                      <span className="rounded-lg bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-black text-amber-300">
                        Order: {t.order_code || `#${String(t.order_id).slice(0, 8)}`}
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase ${
                        isReopened
                          ? "border border-red-500/40 bg-red-500/20 text-red-300"
                          : t.status === "replied"
                          ? "border border-emerald-500/35 bg-emerald-500/20 text-emerald-300"
                          : "border border-amber-500/35 bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {isReopened ? `REOPENED ×${t.reopen_count}` : t.status === "replied" ? "VERIFIED & REPLIED" : "PENDING"}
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

                {cat === "food" && (
                  <div className="grid gap-2 sm:grid-cols-3 text-[11px]">
                    <div className="rounded-xl border border-amber-500/25 bg-slate-900 p-2.5">
                      <p className="text-[9px] font-black uppercase text-amber-300">🍽️ Restaurant</p>
                      <p className="font-bold text-white">{t.restaurant_name || "—"}</p>
                      {t.restaurant_phone && (
                        <a href={`tel:${t.restaurant_phone}`} className="font-semibold text-sky-400">{t.restaurant_phone}</a>
                      )}
                    </div>
                    <div className="rounded-xl border border-emerald-500/25 bg-slate-900 p-2.5">
                      <p className="text-[9px] font-black uppercase text-emerald-300">🛵 Rider</p>
                      <p className="font-bold text-white">{t.rider_name || "Unassigned"}</p>
                      {t.rider_phone && (
                        <a href={`tel:${t.rider_phone}`} className="font-semibold text-sky-400">{t.rider_phone}</a>
                      )}
                    </div>
                    <div className="rounded-xl border border-sky-500/25 bg-slate-900 p-2.5">
                      <p className="text-[9px] font-black uppercase text-sky-300">👤 Customer</p>
                      <p className="font-bold text-white">{t.name || "Customer"}</p>
                      {t.customer_phone && (
                        <a href={`tel:${t.customer_phone}`} className="font-semibold text-sky-400">{t.customer_phone}</a>
                      )}
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-3 space-y-1.5">
                  <p className="text-[11px] font-black text-red-300">{t.reason || t.topic}</p>
                  <p className="text-xs text-slate-100">{t.message}</p>
                  {t.reopen_note && (
                    <p className="rounded-lg border border-red-500/35 bg-red-950/35 px-2.5 py-1.5 text-[11px] font-bold text-red-200">
                      ↺ Reopen Reason: {t.reopen_note}
                    </p>
                  )}
                  {t.image_url && (
                    <a
                      href={t.image_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 p-1.5 text-[10px] font-bold text-sky-300"
                    >
                      <img src={t.image_url} alt="Proof" className="h-14 w-14 rounded-lg object-cover" />
                      <span>View Customer Proof ↗</span>
                    </a>
                  )}
                </div>

                {t.ride_id && rideDetails[t.ride_id] && (
                  <div className="rounded-xl border border-amber-500/25 bg-amber-950/20 p-3 text-[11px] space-y-1">
                    <p className="font-bold text-amber-300">
                      Order #{t.ride_id.slice(0, 8)} • ₹{rideDetails[t.ride_id].ride.fare_amount} ({rideDetails[t.ride_id].ride.distance_km} km • {rideDetails[t.ride_id].ride.status})
                    </p>
                    <p className="text-slate-300">
                      {rideDetails[t.ride_id].ride.pickup_address} → {rideDetails[t.ride_id].ride.drop_address}
                    </p>
                  </div>
                )}

                {t.admin_reply && (
                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-200">
                    <strong>Verified Admin Reply:</strong> {t.admin_reply}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    value={replyDrafts[t.id] ?? ""}
                    onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                    placeholder="Verify & write reply (shows directly on customer order + Gmail)..."
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-white outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    disabled={sendingId === t.id}
                    onClick={() => void sendReply(t)}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {sendingId === t.id ? "Sending..." : "Verify & Send Reply"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
