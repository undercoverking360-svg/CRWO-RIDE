"use client";

import { useState, type FormEvent } from "react";
import { BadgeCheck, IdCard, Loader2, Printer, ShieldCheck } from "lucide-react";
import { supabase, type Profile, type RiderKyc } from "@/lib/supabase";

interface Props {
  profile: Profile;
  riderKyc: RiderKyc | null;
  onProfileUpdated: (p: Profile) => void;
}

export default function RiderIdCard({
  profile,
  riderKyc,
  onProfileUpdated,
}: Props) {
  const [address, setAddress] = useState(profile.address ?? "");
  const [city, setCity] = useState(profile.city ?? "");
  const [stateName, setStateName] = useState(profile.state ?? "");
  const [pincode, setPincode] = useState(profile.pincode ?? "");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const isActive = Boolean(profile.is_verified);
  const kycLabel =
    riderKyc?.kyc_status === "approved"
      ? "VERIFIED"
      : riderKyc?.kyc_status === "rejected"
        ? "REJECTED"
        : "PENDING";

  async function handleSaveAddress(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(pincode.trim())) {
      setMsg("Please enter a valid 6-digit PIN code.");
      return;
    }
    setSaving(true);
    setMsg(null);
    const { data, error } = await supabase
      .from("profiles")
      .update({
        address: address.trim(),
        city: city.trim(),
        state: stateName.trim(),
        pincode: pincode.trim(),
      })
      .eq("id", profile.id)
      .select("*")
      .single();

    if (error) {
      setMsg(error.message);
    } else if (data) {
      onProfileUpdated(data as Profile);
      setMsg("ID Card details updated!");
    }
    setSaving(false);
  }

  return (
    <div className="space-y-4">
      {/* Digital CRWO ID Card */}
      <div className="relative overflow-hidden rounded-3xl border-2 border-emerald-500/45 bg-gradient-to-br from-slate-900 via-slate-950 to-emerald-950/60 p-6 shadow-2xl">
        {/* Card Header: ID CARD */}
        <div className="flex items-center justify-between border-b border-emerald-500/25 pb-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 font-black shadow-lg">
              ⚡
            </span>
            <div>
              <p className="text-sm font-black tracking-wide text-white">CRWO</p>
              <p className="text-[10px] font-semibold text-emerald-400">
                Commission-free Ride With Owners
              </p>
            </div>
          </div>
          <div className="text-right">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-3 py-1 text-xs font-black tracking-widest text-emerald-300">
              <IdCard className="h-3.5 w-3.5" /> ID CARD
            </span>
          </div>
        </div>

        {/* CRWO Series ID Number */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-slate-950/80 px-4 py-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Captain ID Number
            </p>
            <p className="font-mono text-lg font-black tracking-wider text-emerald-400">
              {profile.crwo_id || "PENDING PIN CODE"}
            </p>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-[11px] font-black uppercase ${
              isActive
                ? "border border-emerald-400/40 bg-emerald-500/20 text-emerald-300"
                : "border border-red-400/40 bg-red-500/20 text-red-300"
            }`}
          >
            {isActive ? "ACTIVE" : "BLOCKED / INACTIVE"}
          </span>
        </div>

        {/* Rider Details Grid */}
        <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
          <div className="rounded-xl bg-slate-950/60 p-3">
            <p className="text-[10px] font-bold uppercase text-slate-400">Name</p>
            <p className="mt-0.5 text-sm font-black text-white">
              {profile.full_name}
            </p>
          </div>
          <div className="rounded-xl bg-slate-950/60 p-3">
            <p className="text-[10px] font-bold uppercase text-slate-400">Phone No</p>
            <p className="mt-0.5 font-mono text-sm font-bold text-white">
              {profile.phone || "—"}
            </p>
          </div>
          <div className="rounded-xl bg-slate-950/60 p-3 sm:col-span-2">
            <p className="text-[10px] font-bold uppercase text-slate-400">
              Address &amp; PIN
            </p>
            <p className="mt-0.5 text-xs font-semibold text-slate-200">
              {[profile.address, profile.city, profile.state]
                .filter(Boolean)
                .join(", ") || "Address not set"}{" "}
              {profile.pincode ? `— PIN: ${profile.pincode}` : ""}
            </p>
          </div>
          <div className="rounded-xl bg-slate-950/60 p-3">
            <p className="text-[10px] font-bold uppercase text-slate-400">DL No</p>
            <p className="mt-0.5 font-mono text-xs font-bold uppercase text-white">
              {riderKyc?.dl_number || "Pending"}
            </p>
          </div>
          <div className="rounded-xl bg-slate-950/60 p-3">
            <p className="text-[10px] font-bold uppercase text-slate-400">KYC Status</p>
            <p
              className={`mt-0.5 inline-flex items-center gap-1 text-xs font-black ${
                kycLabel === "VERIFIED"
                  ? "text-emerald-400"
                  : kycLabel === "REJECTED"
                    ? "text-red-400"
                    : "text-amber-300"
              }`}
            >
              {kycLabel === "VERIFIED" && <BadgeCheck className="h-3.5 w-3.5" />}
              {kycLabel}
            </p>
          </div>
        </div>

        {/* Footer: Print button + Bottom Right Digital Signature */}
        <div className="mt-5 flex flex-wrap items-end justify-between gap-3 border-t border-emerald-500/20 pt-4">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-slate-200 hover:border-emerald-500"
          >
            <Printer className="h-3.5 w-3.5" /> Print / Save Card
          </button>

          <div className="text-right">
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3 py-1.5">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span className="text-[11px] font-black italic tracking-wide text-emerald-300">
                Digitally Signed by CRWO
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Update Address / PIN form (auto-generates CRWO-PIN-001 if missing) */}
      <form
        onSubmit={handleSaveAddress}
        className="rounded-3xl border border-slate-800 bg-slate-900/85 p-5 space-y-3"
      >
        <h3 className="text-sm font-black text-white">
          {profile.crwo_id
            ? "Update Address / City / State"
            : "Add 6-Digit PIN & Address to Generate CRWO ID Card"}
        </h3>
        <input
          type="text"
          required
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Full Address *"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
        />
        <div className="grid grid-cols-3 gap-2">
          <input
            type="text"
            required
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="City *"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            required
            value={stateName}
            onChange={(e) => setStateName(e.target.value)}
            placeholder="State *"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            required
            maxLength={6}
            value={pincode}
            disabled={Boolean(profile.crwo_id)}
            onChange={(e) => setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="PIN (6 digit) *"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white disabled:opacity-60"
          />
        </div>
        {msg && <p className="text-xs font-semibold text-emerald-300">{msg}</p>}
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950"
        >
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {profile.crwo_id ? "Update Address" : "Generate CRWO ID Card"}
        </button>
      </form>
    </div>
  );
}
