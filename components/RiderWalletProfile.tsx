"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  Check,
  Copy,
  History,
  IndianRupee,
  Loader2,
  MapPin,
  RefreshCw,
  Save,
  ShieldCheck,
  User,
  Wallet,
} from "lucide-react";
import { computeRiderEarnings } from "@/lib/earnings";
import {
  supabase,
  VEHICLE_META,
  type Profile,
  type Ride,
  type RiderKyc,
  type VehicleType,
} from "@/lib/supabase";
import HelpSupportBox from "@/components/HelpSupportBox";

interface RiderWalletProfileProps {
  tab: "wallet" | "history" | "profile";
  profile: Profile;
  riderKyc: RiderKyc | null;
  onProfileUpdated: (p: Profile) => void;
  onOpenOptionalDocs?: () => void;
}

export default function RiderWalletProfile({
  tab,
  profile,
  riderKyc,
  onProfileUpdated,
  onOpenOptionalDocs,
}: RiderWalletProfileProps) {
  const [rides, setRides] = useState<Ride[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [queryRide, setQueryRide] = useState<Ride | null>(null);

  const [fullName, setFullName] = useState(profile.full_name);
  const [phone, setPhone] = useState(profile.phone);
  const [vehicleType, setVehicleType] = useState<VehicleType>(
    profile.vehicle_type ?? "bike"
  );
  const [vehicleNumber, setVehicleNumber] = useState(
    profile.vehicle_number ?? ""
  );
  const [upiId, setUpiId] = useState(profile.upi_id ?? "");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [chartRange, setChartRange] = useState<"daily" | "weekly" | "monthly" | "yearly">("daily");

  const loadRides = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    const { data } = await supabase
      .from("rides")
      .select("*")
      .eq("rider_id", profile.id)
      .in("status", ["completed", "cancelled"])
      .order("created_at", { ascending: false })
      .limit(500);
    if (data) setRides(data as Ride[]);
    setLoading(false);
  }, [profile.id]);

  useEffect(() => {
    void loadRides(rides.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    const { data, error } = await supabase
      .from("profiles")
      .update({
        full_name: fullName.trim(),
        phone: phone.trim(),
        vehicle_type: vehicleType,
        vehicle_number: vehicleNumber.trim().toUpperCase(),
        upi_id: upiId.trim(),
      })
      .eq("id", profile.id)
      .select("*")
      .single();
    setSaving(false);
    if (!error && data) {
      onProfileUpdated(data as Profile);
      setSavedMsg("Owner profile updated!");
      setTimeout(() => setSavedMsg(null), 2500);
    }
  }

  function copyUpi() {
    if (!profile.upi_id) return;
    navigator.clipboard.writeText(profile.upi_id);
    setCopiedUpi(true);
    setTimeout(() => setCopiedUpi(false), 2000);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-3xl border border-slate-800 bg-slate-900/70 py-14 text-xs text-slate-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-emerald-400" />
        Loading rider records...
      </div>
    );
  }

  const earn = computeRiderEarnings(rides);
  const maxDayAmt = Math.max(100, ...earn.last7Days.map((d) => d.amount));

  if (tab === "wallet") {
    return (
      <div className="space-y-4">
        {/* Daily Reset from ₹0 Hero Wallet Card */}
        <div className="rounded-3xl border border-emerald-500/35 bg-gradient-to-br from-emerald-950/60 via-slate-900 to-slate-950 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                <RefreshCw className="h-3 w-3" />
                Daily Reset ₹0 at 12:00 AM
              </span>
              <h2 className="mt-2 flex items-center gap-2 text-lg font-black text-white">
                <Wallet className="h-5 w-5 text-emerald-400" />
                Today&apos;s Owner Wallet
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void loadRides()}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-emerald-500"
            >
              Refresh
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs text-slate-400">Today&apos;s Direct Earnings</p>
              <p className="font-mono text-4xl font-black text-emerald-400">
                ₹{earn.todayAmount}
              </p>
              <p className="mt-1 text-xs text-slate-300">
                {earn.todayRides} rides today •{" "}
                <span className="font-semibold text-emerald-300">
                  ₹0 Commission Paid
                </span>
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-500/25 bg-slate-950/80 px-4 py-2.5 text-right">
              <p className="text-[10px] uppercase tracking-wider text-slate-400">
                100% Settlement
              </p>
              <p className="text-xs font-bold text-white">
                Direct Cash / UPI
              </p>
            </div>
          </div>
        </div>

        {/* Day / Month / Year / All-Time Categorisation */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            {
              label: "Today (Daily)",
              amount: earn.todayAmount,
              rides: earn.todayRides,
              sub: "Resets 12 AM",
              accent: "text-emerald-400",
            },
            {
              label: "This Month",
              amount: earn.monthAmount,
              rides: earn.monthRides,
              sub: new Date().toLocaleDateString("en-IN", { month: "short" }),
              accent: "text-white",
            },
            {
              label: "This Year",
              amount: earn.yearAmount,
              rides: earn.yearRides,
              sub: String(new Date().getFullYear()),
              accent: "text-white",
            },
            {
              label: "All-Time",
              amount: earn.allAmount,
              rides: earn.allRides,
              sub: "₹0 Comm.",
              accent: "text-emerald-300",
            },
          ].map((c) => (
            <div
              key={c.label}
              className="rounded-2xl border border-slate-800 bg-slate-900/85 p-3.5"
            >
              <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <Calendar className="h-3 w-3 text-emerald-400" />
                {c.label}
              </p>
              <p className={`mt-1.5 font-mono text-xl font-black ${c.accent}`}>
                ₹{c.amount}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {c.rides} rides • {c.sub}
              </p>
            </div>
          ))}
        </div>

        {/* Earnings Statistics Graph with Daily / Weekly / Monthly / Yearly Filter */}
        {(() => {
          const now = new Date();
          const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
          const startOfWeek = startOfDay - ((now.getDay() + 6) % 7) * 86400000;
          const completed = rides.filter((r) => r.status === "completed");
          const buckets: { label: string; amount: number; count: number }[] = [];

          if (chartRange === "daily") {
            for (let i = 6; i >= 0; i--) {
              const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
              const s = d.getTime();
              const e = s + 86400000;
              const items = completed.filter((r) => {
                const t = new Date(r.completed_at || r.created_at).getTime();
                return t >= s && t < e;
              });
              buckets.push({
                label: i === 0 ? "Today" : d.toLocaleDateString("en-IN", { weekday: "short" }),
                amount: items.reduce((a, r) => a + Number(r.fare_amount || 0), 0),
                count: items.length,
              });
            }
          } else if (chartRange === "weekly") {
            for (let i = 3; i >= 0; i--) {
              const s = startOfWeek - i * 7 * 86400000;
              const e = s + 7 * 86400000;
              const items = completed.filter((r) => {
                const t = new Date(r.completed_at || r.created_at).getTime();
                return t >= s && t < e;
              });
              buckets.push({
                label: i === 0 ? "This Wk" : `W-${i}`,
                amount: items.reduce((a, r) => a + Number(r.fare_amount || 0), 0),
                count: items.length,
              });
            }
          } else if (chartRange === "monthly") {
            for (let i = 5; i >= 0; i--) {
              const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
              const s = d.getTime();
              const e = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
              const items = completed.filter((r) => {
                const t = new Date(r.completed_at || r.created_at).getTime();
                return t >= s && t < e;
              });
              buckets.push({
                label: d.toLocaleDateString("en-IN", { month: "short" }),
                amount: items.reduce((a, r) => a + Number(r.fare_amount || 0), 0),
                count: items.length,
              });
            }
          } else {
            for (let i = 2; i >= 0; i--) {
              const yr = now.getFullYear() - i;
              const s = new Date(yr, 0, 1).getTime();
              const e = new Date(yr + 1, 0, 1).getTime();
              const items = completed.filter((r) => {
                const t = new Date(r.completed_at || r.created_at).getTime();
                return t >= s && t < e;
              });
              buckets.push({
                label: String(yr),
                amount: items.reduce((a, r) => a + Number(r.fare_amount || 0), 0),
                count: items.length,
              });
            }
          }

          const maxAmt = Math.max(100, ...buckets.map((b) => b.amount));
          const rangeTotal = buckets.reduce((a, b) => a + b.amount, 0);
          const rangeCount = buckets.reduce((a, b) => a + b.count, 0);

          return (
            <div className="rounded-3xl border border-slate-800 bg-slate-900/80 p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                    <IndianRupee className="h-4 w-4 text-emerald-400" />
                    Earnings Statistics
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    ₹{rangeTotal} across {rangeCount} rides • 0% Cut
                  </p>
                </div>
                <div className="flex rounded-xl border border-slate-800 bg-slate-950 p-0.5 text-[11px] font-bold">
                  {(["daily", "weekly", "monthly", "yearly"] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setChartRange(r)}
                      className={`rounded-lg px-2.5 py-1 capitalize transition ${
                        chartRange === r
                          ? "bg-emerald-500 text-slate-950"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
              <div
                className="grid items-end gap-2 h-32"
                style={{ gridTemplateColumns: `repeat(${buckets.length}, minmax(0, 1fr))` }}
              >
                {buckets.map((d) => {
                  const pct = d.amount > 0 ? Math.max(10, Math.round((d.amount / maxAmt) * 100)) : 4;
                  return (
                    <div
                      key={d.label}
                      className="flex h-full flex-col items-center justify-end gap-1"
                    >
                      <span className="font-mono text-[10px] text-emerald-300">
                        {d.amount > 0 ? `₹${d.amount}` : "0"}
                      </span>
                      <div
                        className={`w-full max-w-[36px] rounded-t-lg transition-all ${
                          d.amount > 0 ? "bg-emerald-500" : "bg-slate-800"
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                      <span className="text-[10px] font-semibold text-slate-400">
                        {d.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* Direct UPI ID Box */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/25 bg-slate-900/80 p-4">
          <div>
            <p className="text-[11px] font-semibold uppercase text-slate-400">
              Your Direct UPI ID (Customers pay here directly)
            </p>
            <p className="mt-0.5 font-mono text-sm font-bold text-emerald-300">
              {profile.upi_id || "Not set — update in Profile tab"}
            </p>
          </div>
          {profile.upi_id && (
            <button
              type="button"
              onClick={copyUpi}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20"
            >
              {copiedUpi ? (
                <>
                  <Check className="h-3.5 w-3.5" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Copy UPI
                </>
              )}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (tab === "history") {
    return (
      <div className="rounded-3xl border border-slate-800 bg-slate-900/85 p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-bold text-white">
            <History className="h-4 w-4 text-emerald-400" />
            Captain Ride History ({rides.length})
          </h2>
          <button
            type="button"
            onClick={() => void loadRides()}
            className="text-xs font-semibold text-emerald-400 hover:text-emerald-300"
          >
            Refresh
          </button>
        </div>

        {rides.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-500">
            No completed or cancelled rides yet. Go Online to accept rides!
          </p>
        ) : (
          <div className="space-y-3">
            {rides.map((r) => {
              const isDone = r.status === "completed";
              return (
                <div
                  key={r.id}
                  className="rounded-2xl border border-slate-800 bg-slate-950/80 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        isDone
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-red-500/15 text-red-300"
                      }`}
                    >
                      {r.status}
                    </span>
                    <div className="text-right">
                      <span className="font-mono text-sm font-black text-emerald-400">
                        +₹{r.fare_amount}
                      </span>
                      <span className="ml-1.5 text-[10px] text-slate-500">
                        (₹0 Comm.)
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 space-y-1 text-xs text-slate-300">
                    <p className="flex items-start gap-1.5">
                      <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                      <span className="line-clamp-1">{r.pickup_address}</span>
                    </p>
                    <p className="flex items-start gap-1.5">
                      <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-red-400" />
                      <span className="line-clamp-1">{r.drop_address}</span>
                    </p>
                  </div>
                  {(() => {
                    const bookedKm = Number(r.distance_km || 0);
                    const actualKm = Number(r.actual_distance_km || 0);
                    const finalFare = Number(r.fare_amount || 0);
                    const origFare = Number(r.original_fare_amount || 0);
                    const isEarly =
                      (actualKm > 0 && bookedKm > 0 && actualKm < bookedKm - 0.2) ||
                      (origFare > 0 && origFare > finalFare + 0.5);
                    if (!isEarly) return null;
                    const shownKm = actualKm > 0 ? actualKm : bookedKm;
                    const pct =
                      bookedKm > 0
                        ? Math.min(100, Math.max(5, Math.round((shownKm / bookedKm) * 100)))
                        : 100;
                    const saved =
                      origFare > finalFare
                        ? Math.round((origFare - finalFare) * 100) / 100
                        : 0;
                    return (
                      <div className="mt-2.5 rounded-2xl border border-amber-400/40 bg-gradient-to-r from-amber-500/15 via-emerald-500/15 to-sky-500/15 p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-amber-300">
                            ⚡ Early End · Fare Recalculated
                          </span>
                          {saved > 0 && (
                            <span className="rounded-full bg-emerald-500/25 px-2.5 py-0.5 text-[10px] font-black text-emerald-200">
                              Saved ₹{saved}
                            </span>
                          )}
                        </div>
                        <div className="flex items-end justify-between gap-3">
                          <div>
                            <p className="text-[10px] font-bold uppercase text-slate-300">
                              Final Fare Earned
                            </p>
                            <p className="font-mono text-xl font-black leading-tight text-emerald-300">
                              ₹{finalFare.toFixed(0)}
                              {origFare > finalFare && (
                                <span className="ml-1.5 text-xs font-semibold text-slate-400 line-through">
                                  ₹{origFare.toFixed(0)}
                                </span>
                              )}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-[10px] font-bold uppercase text-sky-300">
                              Distance Driven
                            </p>
                            <p className="font-mono text-sm font-black text-white">
                              {shownKm.toFixed(1)}{" "}
                              <span className="text-[11px] font-semibold text-slate-400">
                                / {bookedKm.toFixed(1)} km
                              </span>
                            </p>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-900/90">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-amber-400 via-emerald-400 to-sky-400"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <p className="text-[10px] font-semibold text-slate-300">
                            {pct}% of booked route completed
                          </p>
                        </div>
                      </div>
                    );
                  })()}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 text-[11px] text-slate-400">
                    <span>
                      {new Date(r.created_at).toLocaleString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}{" "}
                      • Total:{" "}
                      {Number(
                        r.actual_distance_km && r.actual_distance_km > 0
                          ? r.actual_distance_km
                          : r.distance_km
                      ).toFixed(1)}{" "}
                      km
                      {r.actual_distance_km &&
                        r.actual_distance_km > 0 &&
                        Math.abs(Number(r.actual_distance_km) - Number(r.distance_km)) > 0.2 && (
                          <span className="ml-1 text-slate-500">
                            (booked {Number(r.distance_km).toFixed(1)} km)
                          </span>
                        )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQueryRide(r)}
                      className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 font-semibold text-amber-300 hover:bg-amber-500/20"
                    >
                      Help / Query
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {queryRide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-sm">
            <div className="w-full max-w-md">
              <HelpSupportBox
                profile={profile}
                rideId={queryRide.id}
                rideSummary={`Ride ₹${queryRide.fare_amount} • ${queryRide.pickup_address} → ${queryRide.drop_address}`}
                onClose={() => setQueryRide(null)}
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
    <form
      onSubmit={saveProfile}
      className="rounded-3xl border border-slate-800 bg-slate-900/85 p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold text-white">
          <User className="h-4 w-4 text-emerald-400" />
          Owner Profile &amp; Vehicle
        </h2>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
            profile.is_verified
              ? "border border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
              : "border border-amber-500/30 bg-amber-500/15 text-amber-300"
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          {profile.is_verified ? "Verified Owner" : "Verification Pending"}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-400">
            Full Name
          </label>
          <input
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-400">
            Phone Number
          </label>
          <input
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-400">
            Vehicle Type
          </label>
          <select
            value={vehicleType}
            onChange={(e) => setVehicleType(e.target.value as VehicleType)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
          >
            {(["bike", "auto", "cab"] as VehicleType[]).map((v) => (
              <option key={v} value={v}>
                {VEHICLE_META[v].emoji} {v.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-400">
            Vehicle Number
          </label>
          <input
            required
            value={vehicleNumber}
            onChange={(e) => setVehicleNumber(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm uppercase text-white outline-none focus:border-emerald-500"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-400">
            Direct UPI ID
          </label>
          <input
            required
            value={upiId}
            onChange={(e) => setUpiId(e.target.value)}
            placeholder="name@upi"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {riderKyc && (
        <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-400 space-y-2">
          <div>
            KYC Status:{" "}
            <strong className="uppercase text-emerald-300">
              {riderKyc.kyc_status}
            </strong>{" "}
            • Aadhaar: {riderKyc.aadhaar_number}
          </div>
          {(!riderKyc.dl_doc_path ||
            !riderKyc.insurance_doc_path ||
            !riderKyc.puc_doc_path) &&
            onOpenOptionalDocs && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                <span>
                  Pending Optional Docs:{" "}
                  <strong>
                    {[
                      !riderKyc.dl_doc_path && "DL",
                      !riderKyc.insurance_doc_path && "Insurance",
                      !riderKyc.puc_doc_path && "PUC",
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={onOpenOptionalDocs}
                  className="rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-300"
                >
                  Upload Pending Docs
                </button>
              </div>
            )}
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        {savedMsg ? (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
            <Check className="h-3.5 w-3.5" />
            {savedMsg}
          </span>
        ) : (
          <span className="text-[11px] text-slate-500">
            All-Time Earned: ₹{earn.allAmount} ({earn.allRides} rides)
          </span>
        )}
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? "Saving..." : "Save Owner Profile"}
        </button>
      </div>
    </form>
    </div>
  );
}
