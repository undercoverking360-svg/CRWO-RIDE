"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BadgeCheck,
  BellRing,
  CheckCircle2,
  Clock,
  IndianRupee,
  Loader2,
  MapPin,
  PackageCheck,
  Plus,
  Power,
  Store,
  Trash2,
  Upload,
  Wallet,
} from "lucide-react";
import AppHeader from "@/components/AppHeader";
import {
  supabase,
  type CommerceOrder,
  type Merchant,
  type MerchantItem,
  type Profile,
} from "@/lib/supabase";
import {
  playOnlineTapTone,
  startIncomingBellRingtone,
  stopIncomingBellRingtone,
  unlockRingtoneAudio,
} from "@/lib/ringtone";

type MerchantTab = "radar" | "catalog" | "wallet" | "history" | "profile";
type RangeFilter = "daily" | "weekly" | "monthly" | "yearly";

async function compressToDataUrl(file: File, maxW = 640): Promise<string> {
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("Invalid image"));
      img.src = url;
    });
    const scale = img.width > maxW ? maxW / img.width : 1;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.65);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function MerchantPage() {
  const [loading, setLoading] = useState(true);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [merchant, setMerchant] = useState<Merchant | null>(null);
  const [tab, setTab] = useState<MerchantTab>("radar");
  const [items, setItems] = useState<MerchantItem[]>([]);
  const [orders, setOrders] = useState<CommerceOrder[]>([]);
  const [riderProfiles, setRiderProfiles] = useState<Record<string, Profile>>({});
  const [rangeFilter, setRangeFilter] = useState<RangeFilter>("daily");
  const [nowMs, setNowMs] = useState<number>(0);

  // Sign Up Form State
  const [suName, setSuName] = useState("");
  const [suPhone, setSuPhone] = useState("");
  const [suEmail, setSuEmail] = useState("");
  const [suPassword, setSuPassword] = useState("");
  const [suCountry, setSuCountry] = useState("India");
  const [suState, setSuState] = useState("");
  const [suDistrict, setSuDistrict] = useState("");
  const [suCity, setSuCity] = useState("");
  const [suPin, setSuPin] = useState("");
  const [suShopName, setSuShopName] = useState("");
  const [suService, setSuService] = useState<"food" | "grocery">("grocery");
  const [suLat, setSuLat] = useState("28.3588");
  const [suLng, setSuLng] = useState("76.9372");
  const [suShopImg, setSuShopImg] = useState("");
  const [suGstin, setSuGstin] = useState("");
  const [suFci, setSuFci] = useState("");
  const [suUpi, setSuUpi] = useState("");

  // Catalog Add Item State
  const [itemName, setItemName] = useState("");
  const [itemPrice, setItemPrice] = useState("");
  const [itemUnit, setItemUnit] = useState("1 pc");
  const [itemImg, setItemImg] = useState("");
  const [itemBusy, setItemBusy] = useState(false);

  const loadMerchantData = useCallback(async (uid: string) => {
    const [{ data: p }, { data: m }] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", uid).maybeSingle(),
      supabase.from("merchants").select("*").eq("id", uid).maybeSingle(),
    ]);
    setProfile((p as Profile) ?? null);
    setMerchant((m as Merchant) ?? null);

    if (m) {
      const [{ data: itms }, { data: ords }] = await Promise.all([
        supabase.from("merchant_items").select("*").eq("merchant_id", uid).order("created_at", { ascending: false }),
        supabase.from("commerce_orders").select("*").eq("merchant_id", uid).order("created_at", { ascending: false }).limit(200),
      ]);
      setItems((itms as MerchantItem[]) ?? []);
      const ordList = (ords as CommerceOrder[]) ?? [];
      setOrders(ordList);

      const rIds = [...new Set(ordList.map((o) => o.rider_id).filter(Boolean) as string[])];
      if (rIds.length > 0) {
        const { data: rProfs } = await supabase.from("profiles").select("*").in("id", rIds);
        const map: Record<string, Profile> = {};
        (rProfs ?? []).forEach((rp: any) => {
          map[rp.id] = rp as Profile;
        });
        setRiderProfiles(map);
      }
    }
  }, []);

  useEffect(() => {
    setNowMs(Date.now());
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session?.user) {
        await loadMerchantData(data.session.user.id);
      }
      setLoading(false);
    })();
  }, [loadMerchantData]);

  // Realtime & Ringtone for incoming shop orders
  useEffect(() => {
    if (!merchant?.id) return;
    const ch = supabase
      .channel(`merchant-orders-${merchant.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "commerce_orders", filter: `merchant_id=eq.${merchant.id}` },
        async (payload) => {
          if (payload.eventType === "INSERT" && (payload.new as CommerceOrder).status === "placed") {
            startIncomingBellRingtone();
          }
          await loadMerchantData(merchant.id);
        }
      )
      .subscribe();

    const poll = setInterval(() => {
      void loadMerchantData(merchant.id);
    }, 4000);

    return () => {
      clearInterval(poll);
      supabase.removeChannel(ch);
    };
  }, [merchant?.id, loadMerchantData]);

  function detectShopGps() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setSuLat(pos.coords.latitude.toFixed(6));
        setSuLng(pos.coords.longitude.toFixed(6));
      },
      () => {},
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    unlockRingtoneAudio();
    setAuthError(null);
    setAuthBusy(true);
    try {
      if (authMode === "signin") {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: suEmail.trim(),
          password: suPassword,
        });
        if (error) throw error;
        if (data.user) await loadMerchantData(data.user.id);
      } else {
        const cleanPhone = suPhone.trim();
        if (!/^[0-9]{10}$/.test(cleanPhone) || /\s/.test(suPhone)) {
          throw new Error("Invalid phone number (10 digits only, no spaces).");
        }
        const cleanUpi = suUpi.trim();
        if (!/^[a-zA-Z0-9._-]+@[a-zA-Z0-9]+$/.test(cleanUpi)) {
          throw new Error("Invalid UPI ID format (must be like xxxx@upi).");
        }
        const { data, error } = await supabase.auth.signUp({
          email: suEmail.trim(),
          password: suPassword,
        });
        if (error) throw error;
        if (!data.user) throw new Error("Sign up failed");

        await supabase.from("profiles").upsert({
          id: data.user.id,
          role: "merchant",
          full_name: suName.trim(),
          phone: cleanPhone,
          upi_id: cleanUpi,
          is_verified: false,
          is_online: false,
        });

        const { error: mErr } = await supabase.from("merchants").upsert({
          id: data.user.id,
          owner_name: suName.trim(),
          phone: cleanPhone,
          email: suEmail.trim(),
          country: suCountry.trim() || "India",
          state: suState.trim(),
          district: suDistrict.trim(),
          city_village: suCity.trim(),
          pin_code: suPin.trim(),
          shop_name: suShopName.trim(),
          service_type: suService,
          shop_lat: Number(suLat) || 28.3588,
          shop_lng: Number(suLng) || 76.9372,
          shop_image_url: suShopImg || null,
          gstin: suGstin.trim() || null,
          fssai_fci_cert: suFci.trim() || null,
          upi_id: cleanUpi,
          is_approved: false,
          is_online: false,
        });
        if (mErr) throw mErr;
        await loadMerchantData(data.user.id);
      }
    } catch (err: any) {
      setAuthError(err?.message || "Authentication failed");
    } finally {
      setAuthBusy(false);
    }
  }

  async function toggleOnline() {
    if (!merchant) return;
    unlockRingtoneAudio();
    const next = !merchant.is_online;
    const { data } = await supabase
      .from("merchants")
      .update({ is_online: next, updated_at: new Date().toISOString() })
      .eq("id", merchant.id)
      .select("*")
      .single();
    if (data) {
      setMerchant(data as Merchant);
      if (next) playOnlineTapTone();
      else stopIncomingBellRingtone();
    }
  }

  async function handleOrderAction(orderId: string, status: CommerceOrder["status"]) {
    stopIncomingBellRingtone();
    await supabase.from("commerce_orders").update({ status }).eq("id", orderId);
    if (merchant) await loadMerchantData(merchant.id);
  }

  async function handleConfirmRiderDeliveryFee(order: CommerceOrder) {
    await supabase
      .from("commerce_orders")
      .update({ status: "completed", delivery_fee_paid: true })
      .eq("id", order.id);
    if (merchant) await loadMerchantData(merchant.id);
  }

  async function handleConfirmCashSettled(orderId: string) {
    await supabase
      .from("commerce_orders")
      .update({ rider_settlement_status: "settled" })
      .eq("id", orderId);
    if (merchant) await loadMerchantData(merchant.id);
  }

  async function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    if (!merchant || itemBusy) return;
    setItemBusy(true);
    await supabase.from("merchant_items").insert({
      merchant_id: merchant.id,
      service_type: merchant.service_type,
      name: itemName.trim(),
      price: Number(itemPrice) || 0,
      unit: itemUnit.trim() || "1 pc",
      image_url: itemImg || null,
      is_published: true,
    });
    setItemName("");
    setItemPrice("");
    setItemImg("");
    await loadMerchantData(merchant.id);
    setItemBusy(false);
  }

  async function togglePublishItem(it: MerchantItem) {
    await supabase.from("merchant_items").update({ is_published: !it.is_published }).eq("id", it.id);
    if (merchant) await loadMerchantData(merchant.id);
  }

  async function deleteItem(id: string) {
    await supabase.from("merchant_items").delete().eq("id", id);
    if (merchant) await loadMerchantData(merchant.id);
  }

  async function handleSignOut() {
    stopIncomingBellRingtone();
    await supabase.auth.signOut();
    setProfile(null);
    setMerchant(null);
  }

  const awaitingPaymentOrders = orders.filter((o) => o.status === "delivered" && !o.delivery_fee_paid);
  const isRadarFrozen = awaitingPaymentOrders.length > 0;
  const activeShopOrders = orders.filter((o) =>
    ["placed", "merchant_accepted", "ready_for_pickup", "rider_assigned", "picked_up", "delivered"].includes(o.status) &&
    !(o.status === "completed" || o.status === "cancelled")
  );

  // Wallet & History filtering
  const now = new Date(nowMs);
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfWeek = startOfDay - ((now.getDay() + 6) % 7) * 86400000;
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const startOfYear = new Date(now.getFullYear(), 0, 1).getTime();

  const completedOrders = orders.filter((o) => o.status === "completed" || o.status === "delivered");
  const filterCutoff =
    rangeFilter === "daily"
      ? startOfDay
      : rangeFilter === "weekly"
        ? startOfWeek
        : rangeFilter === "monthly"
          ? startOfMonth
          : startOfYear;

  const filteredHistory = orders.filter((o) => new Date(o.created_at).getTime() >= filterCutoff);

  const buckets: { label: string; amount: number }[] = [];
  if (rangeFilter === "daily") {
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const s = d.getTime();
      const e = s + 86400000;
      const amt = completedOrders
        .filter((o) => {
          const t = new Date(o.delivered_at || o.created_at).getTime();
          return t >= s && t < e;
        })
        .reduce((a, o) => a + Number(o.items_total || 0), 0);
      buckets.push({ label: i === 0 ? "Today" : d.toLocaleDateString("en-IN", { weekday: "short" }), amount: amt });
    }
  } else if (rangeFilter === "weekly") {
    for (let i = 3; i >= 0; i--) {
      const s = startOfWeek - i * 7 * 86400000;
      const e = s + 7 * 86400000;
      const amt = completedOrders
        .filter((o) => {
          const t = new Date(o.delivered_at || o.created_at).getTime();
          return t >= s && t < e;
        })
        .reduce((a, o) => a + Number(o.items_total || 0), 0);
      buckets.push({ label: i === 0 ? "This Wk" : `W-${i}`, amount: amt });
    }
  } else if (rangeFilter === "monthly") {
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const s = d.getTime();
      const e = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
      const amt = completedOrders
        .filter((o) => {
          const t = new Date(o.delivered_at || o.created_at).getTime();
          return t >= s && t < e;
        })
        .reduce((a, o) => a + Number(o.items_total || 0), 0);
      buckets.push({ label: d.toLocaleDateString("en-IN", { month: "short" }), amount: amt });
    }
  } else {
    for (let i = 2; i >= 0; i--) {
      const yr = now.getFullYear() - i;
      const s = new Date(yr, 0, 1).getTime();
      const e = new Date(yr + 1, 0, 1).getTime();
      const amt = completedOrders
        .filter((o) => {
          const t = new Date(o.delivered_at || o.created_at).getTime();
          return t >= s && t < e;
        })
        .reduce((a, o) => a + Number(o.items_total || 0), 0);
      buckets.push({ label: String(yr), amount: amt });
    }
  }
  const maxBucket = Math.max(100, ...buckets.map((b) => b.amount));

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <AppHeader userName={merchant?.shop_name ?? profile?.full_name} onSignOut={merchant ? handleSignOut : undefined} />

      <main className="mx-auto max-w-4xl px-4 py-6">
        {loading ? (
          <div className="flex h-60 items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
          </div>
        ) : !merchant ? (
          <div className="mx-auto max-w-lg rounded-3xl border border-emerald-500/25 bg-slate-900/90 p-6 shadow-2xl space-y-5">
            <div className="text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                <Store className="h-6 w-6" />
              </div>
              <h1 className="text-xl font-black text-white">CRWO Merchant / Vendor Portal</h1>
              <p className="mt-1 text-xs text-slate-400">Food &amp; Grocery Shops • 0% Commission • Direct UPI</p>
            </div>

            <div className="grid grid-cols-2 rounded-xl border border-slate-800 bg-slate-950 p-1">
              <button
                type="button"
                onClick={() => setAuthMode("signin")}
                className={`rounded-lg py-2 text-xs font-bold ${authMode === "signin" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}
              >
                Merchant Login
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("signup")}
                className={`rounded-lg py-2 text-xs font-bold ${authMode === "signup" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}
              >
                Shop Registration
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-3 text-xs">
              {authMode === "signup" && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <input value={suName} onChange={(e) => setSuName(e.target.value)} required placeholder="Owner Name *" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
                    <input value={suPhone} onChange={(e) => setSuPhone(e.target.value.replace(/\s/g, ""))} required placeholder="Phone (10 digits, no space) *" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
                  </div>
                  <input value={suShopName} onChange={(e) => setSuShopName(e.target.value)} required placeholder="Shop / Restaurant Name *" className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
                  <div className="grid grid-cols-2 gap-2">
                    <select value={suService} onChange={(e) => setSuService(e.target.value as "food" | "grocery")} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white">
                      <option value="grocery">Grocery / Vegetable</option>
                      <option value="food">Food / Restaurant</option>
                    </select>
                    <input value={suUpi} onChange={(e) => setSuUpi(e.target.value)} required placeholder="UPI ID (xxxx@upi) *" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input value={suCountry} onChange={(e) => setSuCountry(e.target.value)} required placeholder="Country *" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
                    <input value={suState} onChange={(e) => setSuState(e.target.value)} required placeholder="State *" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input value={suDistrict} onChange={(e) => setSuDistrict(e.target.value)} required placeholder="District *" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
                    <input value={suCity} onChange={(e) => setSuCity(e.target.value)} required placeholder="City/Village *" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
                    <input value={suPin} onChange={(e) => setSuPin(e.target.value)} required placeholder="Pin Code *" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
                  </div>
                  <div className="flex items-center gap-2">
                    <input value={suLat} onChange={(e) => setSuLat(e.target.value)} required placeholder="Shop Lat" className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                    <input value={suLng} onChange={(e) => setSuLng(e.target.value)} required placeholder="Shop Lng" className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                    <button type="button" onClick={detectShopGps} className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 font-bold text-emerald-300">
                      <MapPin className="h-3.5 w-3.5" /> Live GPS
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input value={suGstin} onChange={(e) => setSuGstin(e.target.value)} placeholder="GSTIN (Optional)" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white uppercase"/>
                    <input value={suFci} onChange={(e) => setSuFci(e.target.value)} placeholder="FSSAI Certificate (Optional)" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
                  </div>
                  <label className="block rounded-xl border border-slate-700 bg-slate-950 p-2.5 text-slate-300">
                    Shop Image (Auto-compressed)
                    <input
                      type="file"
                      accept="image/*"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) setSuShopImg(await compressToDataUrl(f));
                      }}
                      className="mt-1 block w-full text-[11px]"
                    />
                  </label>
                </>
              )}

              <input type="email" value={suEmail} onChange={(e) => setSuEmail(e.target.value)} required placeholder="Gmail ID *" className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
              <input type="password" minLength={6} value={suPassword} onChange={(e) => setSuPassword(e.target.value)} required placeholder="Password (min 6 chars) *" className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white"/>
              {authError && <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-red-300">{authError}</p>}
              <button type="submit" disabled={authBusy} className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950">
                {authBusy ? "Please wait..." : authMode === "signin" ? "Sign In" : "Register Shop"}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Merchant Header Card */}
            <div className="rounded-3xl border border-emerald-500/25 bg-slate-900/90 p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                {merchant.shop_image_url ? (
                  <img src={merchant.shop_image_url} alt={merchant.shop_name} className="h-14 w-14 rounded-2xl object-cover border border-emerald-500/30"/>
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                    <Store className="h-7 w-7"/>
                  </div>
                )}
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-lg font-black text-white">{merchant.shop_name}</h1>
                    {merchant.is_approved && <BadgeCheck className="h-4 w-4 text-emerald-400" />}
                  </div>
                  <p className="text-xs text-slate-400 capitalize">{merchant.service_type} • {merchant.city_village}, {merchant.district}</p>
                  <p className="text-[11px] text-emerald-400 font-mono">UPI: {merchant.upi_id}</p>
                </div>
              </div>

              <button
                type="button"
                disabled={!merchant.is_approved}
                onClick={() => void toggleOnline()}
                className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-black transition ${
                  !merchant.is_approved
                    ? "border border-amber-500/40 bg-amber-500/10 text-amber-300 cursor-not-allowed"
                    : merchant.is_online
                      ? "bg-emerald-500 text-slate-950"
                      : "border border-slate-700 bg-slate-950 text-slate-300"
                }`}
              >
                <Power className="h-4 w-4" />
                {!merchant.is_approved ? "Pending Admin Approval" : merchant.is_online ? "SHOP ONLINE" : "SHOP OFFLINE"}
              </button>
            </div>

            {/* 5 Sub-Tabs */}
            <div className="grid grid-cols-5 gap-1 rounded-2xl border border-slate-800 bg-slate-900 p-1 text-xs font-bold">
              {(["radar", "catalog", "wallet", "history", "profile"] as const).map((tb) => (
                <button
                  key={tb}
                  type="button"
                  onClick={() => setTab(tb)}
                  className={`rounded-xl py-2 capitalize ${tab === tb ? "bg-emerald-500 text-slate-950" : "text-slate-400 hover:text-white"}`}
                >
                  {tb}
                </button>
              ))}
            </div>

            {tab === "radar" && (
              <div className="space-y-4">
                {isRadarFrozen && (
                  <div className="rounded-3xl border border-amber-500/50 bg-amber-500/10 p-5 space-y-3">
                    <div className="flex items-center gap-2 text-amber-300 font-black text-sm">
                      <BellRing className="h-5 w-5" />
                      Awaiting Payment Confirmation to Rider (Radar Paused)
                    </div>
                    {awaitingPaymentOrders.map((ord) => {
                      const rider = ord.rider_id ? riderProfiles[ord.rider_id] : null;
                      const riderUpi = rider?.upi_id;
                      const fee = Number(ord.delivery_fee || 25);
                      const upiLink = riderUpi
                        ? `upi://pay?pa=${encodeURIComponent(riderUpi)}&pn=${encodeURIComponent(rider?.full_name || "CRWO Rider")}&am=${fee.toFixed(2)}&cu=INR&tn=${encodeURIComponent("CRWO Delivery Fee")}`
                        : "";
                      return (
                        <div key={ord.id} className="rounded-2xl border border-amber-500/30 bg-slate-950 p-4 space-y-3 text-center">
                          <p className="text-xs text-white font-bold">
                            Order #{ord.id.slice(0, 8)} Delivered! Pay Rider Delivery Fee: <span className="text-emerald-400">₹{fee}</span>
                          </p>
                          {riderUpi && (
                            <>
                              <img
                                src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(upiLink)}`}
                                alt="Rider UPI QR"
                                className="mx-auto h-40 w-40 rounded-xl bg-white p-2"
                              />
                              <p className="font-mono text-xs text-emerald-300">{riderUpi}</p>
                              <a href={upiLink} className="block w-full rounded-xl border border-emerald-500/40 bg-emerald-500/15 py-2.5 text-xs font-bold text-emerald-300">
                                Pay ₹{fee} via UPI App
                              </a>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleConfirmRiderDeliveryFee(ord)}
                            className="w-full rounded-xl bg-emerald-500 py-3 text-xs font-black text-slate-950"
                          >
                            Confirm Delivery Payment Sent (Unlock Radar)
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {activeShopOrders.filter((o) => o.status !== "delivered").length === 0 ? (
                  <div className="rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">
                    {merchant.is_online ? "Waiting for incoming customer orders..." : "Turn SHOP ONLINE to receive orders."}
                  </div>
                ) : (
                  activeShopOrders
                    .filter((o) => o.status !== "delivered")
                    .map((ord) => (
                      <div key={ord.id} className="rounded-3xl border border-emerald-500/35 bg-slate-900 p-5 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-black uppercase text-emerald-300">
                            {ord.status.replace(/_/g, " ")}
                          </span>
                          <span className="text-lg font-black text-emerald-400">₹{ord.items_total}</span>
                        </div>
                        <div className="rounded-2xl bg-slate-950 p-3 text-xs space-y-1">
                          {(ord.items_json || []).map((it, idx) => (
                            <div key={idx} className="flex justify-between text-slate-200">
                              <span>{it.qty}x {it.name}</span>
                              <span>₹{it.qty * it.price}</span>
                            </div>
                          ))}
                        </div>
                        <p className="text-xs text-slate-400">Drop: {ord.drop_address}</p>

                        {ord.status !== "placed" && (
                          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/30 p-3 flex items-center justify-between">
                            <span className="text-xs font-bold text-emerald-300">Rider Pickup OTP (Share with Rider)</span>
                            <span className="font-mono text-xl font-black text-emerald-400 tracking-widest">{ord.pickup_otp}</span>
                          </div>
                        )}

                        {ord.status === "placed" && (
                          <div className="grid grid-cols-2 gap-2">
                            <button type="button" onClick={() => void handleOrderAction(ord.id, "cancelled")} className="rounded-xl border border-red-500/40 bg-red-500/10 py-2.5 text-xs font-bold text-red-300">
                              Reject
                            </button>
                            <button type="button" onClick={() => void handleOrderAction(ord.id, "merchant_accepted")} className="rounded-xl bg-emerald-500 py-2.5 text-xs font-black text-slate-950">
                              Accept &amp; Pack
                            </button>
                          </div>
                        )}
                        {ord.status === "merchant_accepted" && (
                          <button type="button" onClick={() => void handleOrderAction(ord.id, "ready_for_pickup")} className="w-full rounded-xl bg-amber-400 py-3 text-xs font-black text-slate-950">
                            <PackageCheck className="inline h-4 w-4 mr-1" /> Packed! Broadcast to Nearby Free Riders
                          </button>
                        )}
                      </div>
                    ))
                )}
              </div>
            )}

            {tab === "catalog" && (
              <div className="space-y-4">
                <form onSubmit={handleAddItem} className="rounded-3xl border border-slate-800 bg-slate-900 p-5 space-y-3 text-xs">
                  <h2 className="text-sm font-black text-white flex items-center gap-1.5">
                    <Plus className="h-4 w-4 text-emerald-400" /> Add {merchant.service_type === "food" ? "Food Dish" : "Grocery / Veg Item"}
                  </h2>
                  <div className="grid grid-cols-3 gap-2">
                    <input value={itemName} onChange={(e) => setItemName(e.target.value)} required placeholder="Item Name *" className="col-span-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                    <input type="number" min="1" value={itemPrice} onChange={(e) => setItemPrice(e.target.value)} required placeholder="Price ₹ *" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input value={itemUnit} onChange={(e) => setItemUnit(e.target.value)} placeholder="Unit (e.g. 1 kg, 1 plate)" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
                    <label className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-slate-300 cursor-pointer">
                      <Upload className="h-3.5 w-3.5 text-emerald-400" /> Item Image
                      <input type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setItemImg(await compressToDataUrl(f, 360)); }} />
                    </label>
                  </div>
                  <button type="submit" disabled={itemBusy} className="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-black text-slate-950">
                    {itemBusy ? "Publishing..." : "Publish to Shop Catalog"}
                  </button>
                </form>

                <div className="grid gap-3 sm:grid-cols-2">
                  {items.map((it) => (
                    <div key={it.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {it.image_url && <img src={it.image_url} alt={it.name} className="h-12 w-12 rounded-xl object-cover shrink-0"/>}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">{it.name}</p>
                          <p className="text-xs text-emerald-400 font-bold">₹{it.price} · {it.unit}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button type="button" onClick={() => void togglePublishItem(it)} className={`rounded-lg px-2 py-1 text-[10px] font-bold ${it.is_published ? "bg-emerald-500/15 text-emerald-300" : "bg-slate-800 text-slate-400"}`}>
                          {it.is_published ? "Live" : "Hidden"}
                        </button>
                        <button type="button" onClick={() => void deleteItem(it.id)} className="rounded-lg p-1.5 text-red-400 hover:bg-red-500/15">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === "wallet" && (
              <div className="rounded-3xl border border-slate-800 bg-slate-900 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-black text-white flex items-center gap-2">
                    <IndianRupee className="h-4 w-4 text-emerald-400" /> Merchant Earnings Graph
                  </h2>
                  <div className="flex rounded-xl border border-slate-800 bg-slate-950 p-0.5 text-[11px] font-bold">
                    {(["daily", "weekly", "monthly", "yearly"] as const).map((r) => (
                      <button key={r} type="button" onClick={() => setRangeFilter(r)} className={`rounded-lg px-2.5 py-1 capitalize ${rangeFilter === r ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}>
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid items-end gap-2 h-36 rounded-2xl bg-slate-950 p-3" style={{ gridTemplateColumns: `repeat(${buckets.length}, minmax(0, 1fr))` }}>
                  {buckets.map((b) => {
                    const pct = b.amount > 0 ? Math.max(10, Math.round((b.amount / maxBucket) * 100)) : 4;
                    return (
                      <div key={b.label} className="flex h-full flex-col items-center justify-end gap-1">
                        <span className="font-mono text-[10px] text-emerald-300">{b.amount > 0 ? `₹${b.amount}` : "0"}</span>
                        <div className={`w-full max-w-[36px] rounded-t-lg ${b.amount > 0 ? "bg-emerald-500" : "bg-slate-800"}`} style={{ height: `${pct}%` }} />
                        <span className="text-[10px] text-slate-400">{b.label}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === "history" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-black text-white">Order History ({filteredHistory.length})</h2>
                  <div className="flex rounded-xl border border-slate-800 bg-slate-900 p-0.5 text-[11px] font-bold">
                    {(["daily", "weekly", "monthly", "yearly"] as const).map((r) => (
                      <button key={r} type="button" onClick={() => setRangeFilter(r)} className={`rounded-lg px-2.5 py-1 capitalize ${rangeFilter === r ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}>
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
                {filteredHistory.map((ord) => (
                  <div key={ord.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="font-bold text-emerald-400 uppercase">{ord.status.replace(/_/g, " ")}</span>
                      <span className="font-black text-white">₹{ord.items_total}</span>
                    </div>
                    <p className="text-slate-400">Drop: {ord.drop_address}</p>
                    {ord.cash_collected_by_rider > 0 && (
                      <div className="flex items-center justify-between rounded-xl border border-amber-500/35 bg-amber-500/10 p-2.5">
                        <span className="text-amber-200">
                          Rider Cash Collected: <b>₹{ord.cash_collected_by_rider}</b> ({ord.rider_settlement_status})
                        </span>
                        {ord.rider_settlement_status !== "settled" ? (
                          <button type="button" onClick={() => void handleConfirmCashSettled(ord.id)} className="rounded-lg bg-emerald-500 px-3 py-1.5 font-black text-slate-950">
                            Confirm Cash Received
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-bold"><CheckCircle2 className="h-3.5 w-3.5"/> Settled</span>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {tab === "profile" && (
              <div className="rounded-3xl border border-slate-800 bg-slate-900 p-5 space-y-2 text-xs">
                <h2 className="text-sm font-black text-white">Registered Merchant Details</h2>
                <p><span className="text-slate-400">Owner:</span> {merchant.owner_name}</p>
                <p><span className="text-slate-400">Phone:</span> {merchant.phone}</p>
                <p><span className="text-slate-400">Email:</span> {merchant.email}</p>
                <p><span className="text-slate-400">Address:</span> {merchant.city_village}, {merchant.district}, {merchant.state}, {merchant.country} - {merchant.pin_code}</p>
                <p><span className="text-slate-400">UPI ID:</span> {merchant.upi_id}</p>
                <p><span className="text-slate-400">GSTIN:</span> {merchant.gstin || "—"}</p>
                <p><span className="text-slate-400">FSSAI Certificate:</span> {merchant.fssai_fci_cert || "—"}</p>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
