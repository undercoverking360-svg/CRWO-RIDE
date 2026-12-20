"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Heart,
  History,
  Loader2,
  MapPin,
  Phone,
  RotateCcw,
  Save,
  ShieldAlert,
  Trash2,
  User,
} from "lucide-react";
import {
  supabase,
  VEHICLE_META,
  type Profile,
  type Ride,
} from "@/lib/supabase";
import HelpSupportBox from "@/components/HelpSupportBox";

interface CustomerPanelExtrasProps {
  tab: "history" | "profile";
  profile: Profile;
  onProfileUpdated: (p: Profile) => void;
  onRebookRoute: (ride: Ride) => void;
}

interface FavRow {
  id: string;
  rider_id: string;
  profiles: {
    id: string;
    full_name: string;
    vehicle_type: string | null;
    vehicle_number: string | null;
    phone: string;
    is_online: boolean;
  } | null;
}

export default function CustomerPanelExtras({
  tab,
  profile,
  onProfileUpdated,
  onRebookRoute,
}: CustomerPanelExtrasProps) {
  const [rides, setRides] = useState<Ride[]>([]);
  const [favs, setFavs] = useState<FavRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [queryRide, setQueryRide] = useState<Ride | null>(null);

  const [fullName, setFullName] = useState(profile.full_name);
  const [phone, setPhone] = useState(() => {
    if (profile.phone) return profile.phone;
    if (typeof window !== "undefined") {
      return localStorage.getItem(`crwo_saved_phone_${profile.id}`) || "";
    }
    return "";
  });
  const [hidePhone, setHidePhone] = useState(() => {
    if (typeof window !== "undefined" && localStorage.getItem(`crwo_hide_phone_${profile.id}`) === "1") {
      return true;
    }
    return !profile.phone;
  });
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const loadData = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    const [rRes, fRes] = await Promise.all([
      supabase
        .from("rides")
        .select("*")
        .eq("customer_id", profile.id)
        .in("status", ["completed", "cancelled"])
        .order("created_at", { ascending: false })
        .limit(40),
      supabase
        .from("favorite_riders")
        .select(
          "id, rider_id, profiles:rider_id(id, full_name, vehicle_type, vehicle_number, phone, is_online)"
        )
        .eq("customer_id", profile.id),
    ]);
    if (rRes.data) setRides(rRes.data as Ride[]);
    if (fRes.data) setFavs(fRes.data as unknown as FavRow[]);
    setLoading(false);
  }, [profile.id]);

  useEffect(() => {
    void loadData(rides.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id]);

  async function saveProfile(e?: React.FormEvent, nextHide?: boolean) {
    if (e) e.preventDefault();
    const effectiveHide = nextHide !== undefined ? nextHide : hidePhone;
    setSaving(true);
    setSavedMsg(null);
    const rawPhone = phone.trim();
    if (typeof window !== "undefined") {
      if (rawPhone) localStorage.setItem(`crwo_saved_phone_${profile.id}`, rawPhone);
      localStorage.setItem(`crwo_hide_phone_${profile.id}`, effectiveHide ? "1" : "0");
    }
    await supabase.auth.updateUser({ data: { phone: rawPhone, hide_phone: effectiveHide } }).catch(() => {});
    const { data, error } = await supabase
      .from("profiles")
      .update({ full_name: fullName.trim(), phone: effectiveHide ? "" : rawPhone })
      .eq("id", profile.id)
      .select("*")
      .single();
    setSaving(false);
    if (!error && data) {
      onProfileUpdated(data as Profile);
      setSavedMsg(effectiveHide ? "Privacy Mode ON — Number hidden!" : "Profile updated!");
      setTimeout(() => setSavedMsg(null), 2500);
    }
  }

  async function removeFav(id: string) {
    await supabase.from("favorite_riders").delete().eq("id", id);
    setFavs((prev) => prev.filter((f) => f.id !== id));
  }

  const completedCount = rides.filter((r) => r.status === "completed").length;
  const totalSpent = rides
    .filter((r) => r.status === "completed")
    .reduce((s, r) => s + Number(r.fare_amount || 0), 0);

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-3xl border border-slate-800 bg-slate-900/70 py-14 text-xs text-slate-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-emerald-400" />
        Loading...
      </div>
    );
  }

  if (tab === "history") {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Completed Rides
            </p>
            <p className="mt-1 font-mono text-2xl font-black text-emerald-400">
              {completedCount}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Total Fare Paid
            </p>
            <p className="mt-1 font-mono text-2xl font-black text-white">
              ₹{totalSpent}
            </p>
          </div>
        </div>

        <div className="rounded-3xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-white">
              <History className="h-4 w-4 text-emerald-400" />
              Ride History ({rides.length})
            </h2>
            <button
              type="button"
              onClick={() => void loadData()}
              className="text-xs font-semibold text-emerald-400 hover:text-emerald-300"
            >
              Refresh
            </button>
          </div>

          {rides.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500">
              No completed or cancelled rides yet. Book your first 0% commission ride!
            </p>
          ) : (
            <div className="space-y-3">
              {rides.map((r) => {
                const vm = VEHICLE_META[r.vehicle_type] ?? VEHICLE_META.bike;
                const isDone = r.status === "completed";
                return (
                  <div
                    key={r.id}
                    className="rounded-2xl border border-slate-800 bg-slate-950/80 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-white">
                        <span>{vm.emoji}</span>
                        <span className="uppercase">{r.vehicle_type}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            isDone
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-red-500/15 text-red-300"
                          }`}
                        >
                          {r.status}
                        </span>
                      </div>
                      <span className="font-mono text-sm font-black text-emerald-400">
                        ₹{r.fare_amount}
                      </span>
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

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-400">
                      <span>
                        {new Date(r.created_at).toLocaleString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}{" "}
                        • {Number(r.distance_km).toFixed(1)} km
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setQueryRide(r)}
                          className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 font-semibold text-amber-300 hover:bg-amber-500/20"
                        >
                          Help / Query
                        </button>
                        <button
                          type="button"
                          onClick={() => onRebookRoute(r)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Rebook
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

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
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-bold text-white">
            <User className="h-4 w-4 text-emerald-400" />
            Customer Profile
          </h2>
          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
            0% Comm. Member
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
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="10-digit mobile number"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <label className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3 ${hidePhone ? "border-emerald-500/50 bg-emerald-500/10" : "border-slate-800 bg-slate-950"}`}>
          <input
            type="checkbox"
            checked={hidePhone}
            onChange={(e) => {
              const checked = e.target.checked;
              setHidePhone(checked);
              void saveProfile(undefined, checked);
            }}
            className="mt-0.5 h-4 w-4 rounded accent-emerald-500"
          />
          <div className="text-xs leading-snug">
            <p className="font-bold text-white">Hide Mobile Number from Riders (Privacy Mode)</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              ON करने पर राइडर को आपका नंबर और Call बटन नहीं दिखेगा — सिर्फ सुरक्षित इन-ऐप चैट काम करेगी।
            </p>
          </div>
        </label>

        <div className="flex items-center justify-between gap-3">
          {savedMsg ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              {savedMsg}
            </span>
          ) : (
            <span className="text-[11px] text-slate-500">
              Total Rides: {completedCount} • Spent: ₹{totalSpent}
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "Saving..." : "Save Profile"}
          </button>
        </div>
      </form>

      <div className="rounded-3xl border border-slate-800 bg-slate-900/80 p-5">
        <h3 className="flex items-center gap-2 text-sm font-bold text-white">
          <Heart className="h-4 w-4 text-rose-400" />
          Favorite Owners ({favs.length})
        </h3>
        {favs.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">
            Complete a ride and tap &ldquo;Favorite Owner&rdquo; to save trusted local owners here.
          </p>
        ) : (
          <div className="mt-3 space-y-2.5">
            {favs.map((f) => {
              const o = f.profiles;
              if (!o) return null;
              return (
                <div
                  key={f.id}
                  className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-950 px-3.5 py-2.5"
                >
                  <div>
                    <p className="text-xs font-bold text-white">
                      {o.full_name}{" "}
                      <span className="ml-1 text-[10px] text-emerald-400">
                        {o.is_online ? "● Online" : "Offline"}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {o.vehicle_type?.toUpperCase()} • {o.vehicle_number}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={`tel:${o.phone}`}
                      className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:border-emerald-500 hover:text-emerald-300"
                    >
                      <Phone className="h-3.5 w-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void removeFav(f.id)}
                      className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:border-red-500/40 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between rounded-2xl border border-red-500/30 bg-red-950/20 p-4">
        <div className="flex items-center gap-2.5">
          <ShieldAlert className="h-5 w-5 text-red-400" />
          <div>
            <p className="text-xs font-bold text-white">Emergency Safety Helpline</p>
            <p className="text-[11px] text-slate-400">1-tap national emergency dial</p>
          </div>
        </div>
        <a
          href="tel:112"
          className="rounded-xl bg-red-500 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-400"
        >
          Call 112
        </a>
      </div>
    </div>
  );
}
