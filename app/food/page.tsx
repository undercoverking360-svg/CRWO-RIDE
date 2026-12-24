"use client";

import { useCallback, useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";
import { supabase, isSupabaseConfigured, type Profile } from "@/lib/supabase";
import {
  DEFAULT_FOOD_SETTINGS,
  FOOD_ORDER_CANCEL_REASONS,
  type FloatingCashLedgerRow,
  type FoodItemRow,
  type FoodOrderRow,
  type FoodSettings,
  type MerchantRow,
} from "@/lib/food";

type AuthMode = "signin" | "signup";
type RestTab = "radar" | "wallet" | "history" | "catalog" | "delivery" | "profile" | "support";

export default function FoodRestaurantPortalPage() {
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState<AuthMode>("signin");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [userEmail, setUserEmail] = useState("");
  const [merchant, setMerchant] = useState<MerchantRow | null>(null);
  const [settings, setSettings] = useState<FoodSettings>(DEFAULT_FOOD_SETTINGS);
  const [toast, setToast] = useState<string | null>(null);

  // Sign In form
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPass, setLoginPass] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Page 1 — Exact Create Account / Restaurant Registration Form
  const [regForm, setRegForm] = useState({
    owner_name: "",
    phone: "",
    email: "",
    password: "",
    shop_name: "",
    shop_lat: "",
    shop_lng: "",
    state: "",
    district: "",
    city_village: "",
    area_locality: "",
    pin_code: "",
    upi_id: "",
    fssai_fci_cert: "",
    pan_number: "",
    aadhaar_number: "",
    gstin: "", // Marked OPTIONAL
  });
  const [shopImageFile, setShopImageFile] = useState<File | null>(null);
  const [shopImagePreview, setShopImagePreview] = useState<string | null>(null);
  const [fssaiFile, setFssaiFile] = useState<File | null>(null);
  const [panFile, setPanFile] = useState<File | null>(null);
  const [aadhaarFile, setAadhaarFile] = useState<File | null>(null);
  const [gpsStatus, setGpsStatus] = useState("Tap to detect authentic GPS pin");

  // Restaurant Dashboard states
  const [restTab, setRestTab] = useState<RestTab>("radar");
  const [myMenu, setMyMenu] = useState<FoodItemRow[]>([]);
  const [restOrders, setRestOrders] = useState<FoodOrderRow[]>([]);
  const [restLedger, setRestLedger] = useState<FloatingCashLedgerRow[]>([]);
  const [histFilter, setHistFilter] = useState<"all" | "pending" | "delivered" | "cancelled">("all");
  const [histSearch, setHistSearch] = useState("");
  const [proofUrls, setProofUrls] = useState<Record<string, string>>({});
  const [cancelOrderId, setCancelOrderId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState(FOOD_ORDER_CANCEL_REASONS[0]);

  const [newItem, setNewItem] = useState({
    name: "",
    price: "",
    prep_time_min: "20",
    min_qty: "1",
    is_veg: true,
    unit: "1 plate",
  });
  const [newItemFile, setNewItemFile] = useState<File | null>(null);
  const [supTopic, setSupTopic] = useState("Order / Payment Issue");
  const [supMsg, setSupMsg] = useState("");

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const loadMerchantData = useCallback(async (uid: string) => {
    const [mRes, sRes] = await Promise.all([
      supabase.from("merchants").select("*").eq("id", uid).maybeSingle(),
      supabase.from("food_settings").select("*").eq("id", "default").maybeSingle(),
    ]);
    if (sRes.data) setSettings(sRes.data as FoodSettings);
    if (mRes.data) {
      const mr = mRes.data as MerchantRow;
      setMerchant(mr);
      const [mi, ro, fl] = await Promise.all([
        supabase.from("merchant_items").select("*").eq("merchant_id", mr.id).order("created_at", { ascending: false }),
        supabase.from("commerce_orders").select("*").eq("order_type", "food").eq("merchant_id", mr.id).order("created_at", { ascending: false }).limit(100),
        supabase.from("food_floating_cash_ledger").select("*").eq("merchant_id", mr.id).order("created_at", { ascending: false }).limit(100),
      ]);
      if (mi.data) setMyMenu(mi.data as FoodItemRow[]);
      if (ro.data) setRestOrders(ro.data as FoodOrderRow[]);
      if (fl.data) setRestLedger(fl.data as FloatingCashLedgerRow[]);
    }
  }, []);

  useEffect(() => {
    async function init() {
      if (!isSupabaseConfigured) {
        setAuthLoading(false);
        return;
      }
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (user) {
        setUserEmail(user.email || "");
        const pr = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
        if (pr.data) {
          setProfile(pr.data as Profile);
          setRegForm((f) => ({
            ...f,
            owner_name: pr.data.full_name || "",
            phone: pr.data.phone || "",
            email: user.email || "",
          }));
        }
        await loadMerchantData(user.id);
      }
      setAuthLoading(false);
    }
    void init();
  }, [loadMerchantData]);

  useEffect(() => {
    if (!profile?.id || !merchant) return;
    const t = setInterval(() => void loadMerchantData(profile.id), 10000);
    return () => clearInterval(t);
  }, [profile?.id, merchant, loadMerchantData]);

  const detectExactGps = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatus("GPS not supported on this device");
      return;
    }
    setGpsStatus("Locking exact GPS coordinates...");
    const applyPos = (pos: GeolocationPosition) => {
      const lat = pos.coords.latitude.toFixed(6);
      const lng = pos.coords.longitude.toFixed(6);
      setRegForm((f) => ({ ...f, shop_lat: lat, shop_lng: lng }));
      const acc = Math.round(pos.coords.accuracy);
      setGpsStatus(
        acc <= 500
          ? `Exact GPS locked (±${acc}m)`
          : `Low accuracy (±${acc >= 1000 ? `${(acc / 1000).toFixed(0)}km` : `${acc}m`}) — use Phone GPS or verify Lat/Lng`
      );
    };
    navigator.geolocation.getCurrentPosition(
      applyPos,
      () => {
        // Fast fallback if high-accuracy GPS takes too long indoors/desktop
        navigator.geolocation.getCurrentPosition(
          applyPos,
          () => setGpsStatus("Allow Location permission in browser settings, or enter Lat/Lng."),
          { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
        );
      },
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
    );
  }, []);

  // Auto-detect exact coordinates as soon as user opens Create Account form
  useEffect(() => {
    if (!merchant && authMode === "signup" && !regForm.shop_lat && !regForm.shop_lng) {
      detectExactGps();
    }
  }, [merchant, authMode, regForm.shop_lat, regForm.shop_lng, detectExactGps]);

  const uploadOptionalDoc = async (uid: string, file: File | null, label: string): Promise<string | null> => {
    if (!file) return null;
    const ext = file.name.split(".").pop() || "jpg";
    // Folder MUST start with auth.uid() to match storage kyc_docs_insert_own_folder RLS policy
    const path = `${uid}/${label}-${Date.now()}.${ext}`;
    const up = await supabase.storage.from("kyc-docs").upload(path, file, { upsert: true });
    if (up.error) {
      throw new Error(`${label.toUpperCase()} upload failed: ${up.error.message}`);
    }
    return path;
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim(),
        password: loginPass,
      });
      if (error || !data.user) {
        setAuthError(error?.message || "Invalid credentials.");
        return;
      }
      setUserEmail(data.user.email || "");
      const pr = await supabase.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
      if (pr.data) setProfile(pr.data as Profile);
      await loadMerchantData(data.user.id);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCreateAccountAndRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const lat = Number(regForm.shop_lat);
      const lng = Number(regForm.shop_lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || regForm.shop_lat === "" || regForm.shop_lng === "") {
        setAuthError("Please lock your exact Restaurant Location (Latitude & Longitude via GPS).");
        return;
      }

      let uid = profile?.id || "";
      let emailUsed = userEmail || regForm.email.trim();

      if (!uid) {
        if (!regForm.email.trim() || regForm.password.length < 6) {
          setAuthError("Enter a valid Gmail and Password (min 6 characters).");
          return;
        }
        const { data: su, error: suErr } = await supabase.auth.signUp({
          email: regForm.email.trim(),
          password: regForm.password,
          options: {
            data: {
              full_name: regForm.owner_name.trim(),
              phone: regForm.phone.trim(),
              role: "merchant",
            },
          },
        });
        if (suErr || !su.user) {
          setAuthError(suErr?.message || "Could not create account.");
          return;
        }
        uid = su.user.id;
        emailUsed = su.user.email || regForm.email.trim();
        await supabase.from("profiles").upsert({
          id: uid,
          role: "merchant",
          full_name: regForm.owner_name.trim(),
          phone: regForm.phone.trim(),
        });
      }

      let shopImageUrl: string | null = null;
      if (shopImageFile) {
        const ext = shopImageFile.name.split(".").pop() || "jpg";
        const path = `shops/${uid}-${Date.now()}.${ext}`;
        const up = await supabase.storage.from("food-images").upload(path, shopImageFile, { upsert: true });
        if (!up.error) {
          shopImageUrl = supabase.storage.from("food-images").getPublicUrl(path).data.publicUrl;
        }
      }

      const [fssaiPath, panPath, aadhaarPath] = await Promise.all([
        uploadOptionalDoc(uid, fssaiFile, "fssai"),
        uploadOptionalDoc(uid, panFile, "pan"),
        uploadOptionalDoc(uid, aadhaarFile, "aadhaar"),
      ]);

      const { error: mErr } = await supabase.from("merchants").upsert({
        id: uid,
        owner_name: regForm.owner_name.trim(),
        phone: regForm.phone.trim(),
        email: emailUsed,
        state: regForm.state.trim(),
        district: regForm.district.trim(),
        city_village: regForm.city_village.trim(),
        area_locality: regForm.area_locality.trim() || null,
        pin_code: regForm.pin_code.trim(),
        shop_name: regForm.shop_name.trim(),
        service_type: "food",
        shop_lat: lat,
        shop_lng: lng,
        ...(shopImageUrl ? { shop_image_url: shopImageUrl } : {}),
        upi_id: regForm.upi_id.trim() || "pending@upi",
        gstin: regForm.gstin.trim() || null, // Optional
        fssai_fci_cert: regForm.fssai_fci_cert.trim() || null,
        fssai_doc_path: fssaiPath,
        pan_number: regForm.pan_number.trim() || null,
        pan_doc_path: panPath,
        aadhaar_number: regForm.aadhaar_number.trim() || null,
        aadhaar_doc_path: aadhaarPath,
        optional_docs_due_at: new Date(Date.now() + 365 * 86400000).toISOString(),
        updated_at: new Date().toISOString(),
      });
      if (mErr) {
        setAuthError(mErr.message);
        return;
      }
      const pr = await supabase.from("profiles").select("*").eq("id", uid).maybeSingle();
      if (pr.data) setProfile(pr.data as Profile);
      setUserEmail(emailUsed);
      await loadMerchantData(uid);
      notify("Restaurant registered! Pending Admin approval.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setMerchant(null);
    setUserEmail("");
    setRestOrders([]);
    setMyMenu([]);
  };

  const updateOrderStatus = async (order: FoodOrderRow, nextStatus: string) => {
    const patch: Record<string, unknown> = { status: nextStatus };
    if (nextStatus === "preparing") patch.accepted_at = new Date().toISOString();
    if (nextStatus === "ready") patch.marked_ready_at = new Date().toISOString();
    const { error } = await supabase.from("commerce_orders").update(patch).eq("id", order.id);
    if (error) {
      notify(error.message);
      return;
    }
    notify(
      nextStatus === "ready"
        ? "Marked Ready! 🚨 Urgent Hot Food siren sent to nearby riders!"
        : `Order moved to ${nextStatus}`
    );
    if (profile) await loadMerchantData(profile.id);
  };

  const viewPaymentProof = async (path: string) => {
    if (proofUrls[path]) {
      window.open(proofUrls[path], "_blank");
      return;
    }
    const { data } = await supabase.storage.from("payment-proofs").createSignedUrl(path, 300);
    if (data?.signedUrl) {
      setProofUrls((p) => ({ ...p, [path]: data.signedUrl }));
      window.open(data.signedUrl, "_blank");
    } else {
      notify("Proof screenshot not accessible.");
    }
  };

  const handleAddFoodItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!merchant) return;
    let imgUrl: string | null = null;
    if (newItemFile) {
      const ext = newItemFile.name.split(".").pop() || "jpg";
      const path = `${merchant.id}/${Date.now()}.${ext}`;
      const up = await supabase.storage.from("food-images").upload(path, newItemFile, { upsert: true });
      if (up.error) {
        notify(up.error.message);
        return;
      }
      imgUrl = supabase.storage.from("food-images").getPublicUrl(path).data.publicUrl;
    }
    const { error } = await supabase.from("merchant_items").insert({
      merchant_id: merchant.id,
      service_type: "food",
      name: newItem.name.trim(),
      price: Number(newItem.price),
      prep_time_min: Number(newItem.prep_time_min) || 20,
      min_qty: Number(newItem.min_qty) || 1,
      is_veg: newItem.is_veg,
      unit: newItem.unit.trim() || "1 plate",
      image_url: imgUrl,
      is_published: true,
    });
    if (error) {
      notify(error.message);
      return;
    }
    setNewItem({ name: "", price: "", prep_time_min: "20", min_qty: "1", is_veg: true, unit: "1 plate" });
    setNewItemFile(null);
    notify("Food item added!");
    await loadMerchantData(merchant.id);
  };

  const restLive = restOrders.filter((o) => ["placed", "received", "preparing"].includes(o.status));
  const restReady = restOrders.filter((o) => o.status === "ready");
  const restDelivered = restOrders.filter((o) => o.status === "delivered");
  const sumSince = (days: number) => {
    const minTs = Date.now() - days * 86400000;
    return restDelivered
      .filter((o) => new Date(o.created_at).getTime() >= minTs)
      .reduce((s, o) => s + Number(o.items_total || 0), 0);
  };
  const codPendingTotal = restLedger.reduce(
    (s, r) => s + (r.entry_type === "cod_collected" ? Number(r.amount) : -Number(r.amount)),
    0
  );

  return (
    <div className="min-h-screen bg-slate-950 text-white">
      <AppHeader
        userName={merchant?.shop_name || profile?.full_name || null}
        onSignOut={profile ? () => void handleSignOut() : undefined}
      />

      {toast && (
        <div className="fixed bottom-4 left-1/2 z-[120] -translate-x-1/2 rounded-2xl border border-amber-400/50 bg-slate-900 px-4 py-2.5 text-xs font-bold text-amber-200 shadow-2xl">
          {toast}
        </div>
      )}

      <main className="mx-auto max-w-4xl space-y-5 px-3 py-6 sm:px-5">
        {authLoading ? (
          <p className="py-16 text-center text-xs text-slate-400">Loading Restaurant Owner Portal...</p>
        ) : !merchant ? (
          /* ================= PAGE 1 — RESTAURANT OWNER PORTAL ================= */
          <div className="mx-auto max-w-2xl space-y-4 rounded-3xl border border-amber-500/35 bg-slate-900 p-5 shadow-2xl sm:p-6">
            <div className="text-center">
              <h1 className="text-xl font-black text-white">🍽️ Restaurant Owner Portal</h1>
              <p className="mt-1 text-xs text-slate-400">
                0% Commission • Direct UPI • Pickup ₹{settings.pickup_per_km}/km • Customers order from /ride
              </p>
            </div>

            {!profile && (
              <div className="grid grid-cols-2 gap-1 rounded-2xl border border-slate-800 bg-slate-950 p-1 text-xs font-black">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("signin");
                    setAuthError(null);
                  }}
                  className={`rounded-xl py-2.5 ${authMode === "signin" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode("signup");
                    setAuthError(null);
                  }}
                  className={`rounded-xl py-2.5 ${authMode === "signup" ? "bg-amber-400 text-slate-950" : "text-slate-400"}`}
                >
                  Create Account
                </button>
              </div>
            )}

            {authError && (
              <div className="rounded-xl border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-xs font-semibold text-red-200">
                {authError}
              </div>
            )}

            {!profile && authMode === "signin" ? (
              <form onSubmit={handleSignIn} className="space-y-3 text-xs">
                <label className="block space-y-1">
                  <span className="font-bold text-slate-300">Gmail</span>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="restaurant@gmail.com"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-300">Password</span>
                  <input
                    type="password"
                    required
                    value={loginPass}
                    onChange={(e) => setLoginPass(e.target.value)}
                    placeholder="Enter password"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
                  />
                </label>
                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950 disabled:opacity-60"
                >
                  {authBusy ? "Signing In..." : "Sign In"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleCreateAccountAndRegister} className="space-y-3 text-xs">
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <input required placeholder="Owner Name *" value={regForm.owner_name} onChange={(e) => setRegForm({ ...regForm, owner_name: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white" />
                  <input required placeholder="Phone No *" value={regForm.phone} onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white" />
                  {!profile && (
                    <>
                      <input type="email" required placeholder="Gmail *" value={regForm.email} onChange={(e) => setRegForm({ ...regForm, email: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white" />
                      <input type="password" required minLength={6} placeholder="Password (min 6 chars) *" value={regForm.password} onChange={(e) => setRegForm({ ...regForm, password: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white" />
                    </>
                  )}
                  <input required placeholder="Restaurant Name *" value={regForm.shop_name} onChange={(e) => setRegForm({ ...regForm, shop_name: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white sm:col-span-2" />
                  <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-amber-500/45 bg-slate-950 p-3 sm:col-span-2">
                    {shopImagePreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={shopImagePreview} alt="Restaurant Preview" className="h-14 w-14 shrink-0 rounded-xl object-cover ring-2 ring-amber-400/60" />
                    ) : (
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-xl">🏪</div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-bold text-white">Restaurant Image / Shop Photo</p>
                      <p className="truncate text-[10px] text-slate-400">
                        {shopImageFile ? `Selected: ${shopImageFile.name}` : "Shown to customers inside /ride Food menu"}
                      </p>
                    </div>
                    <label className="cursor-pointer rounded-xl bg-amber-400 px-3.5 py-2 text-[11px] font-black text-slate-950 transition hover:bg-amber-300">
                      Browse Photo
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const f = e.target.files?.[0] || null;
                          setShopImageFile(f);
                          setShopImagePreview(f ? URL.createObjectURL(f) : null);
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {/* Exact Restaurant Location (Authentic GPS Lat/Lng) */}
                <div className="space-y-2 rounded-2xl border border-emerald-500/30 bg-slate-950 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-emerald-300">Exact Restaurant Location (Lat / Lng) *</span>
                    <button
                      type="button"
                      onClick={detectExactGps}
                      className="rounded-xl bg-emerald-500 px-3 py-1.5 text-[11px] font-black text-slate-950"
                    >
                      📍 Detect Exact GPS
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400">{gpsStatus}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <input required placeholder="Latitude" value={regForm.shop_lat} onChange={(e) => setRegForm({ ...regForm, shop_lat: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white" />
                    <input required placeholder="Longitude" value={regForm.shop_lng} onChange={(e) => setRegForm({ ...regForm, shop_lng: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-white" />
                  </div>
                </div>

                {/* Address */}
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <input required placeholder="State *" value={regForm.state} onChange={(e) => setRegForm({ ...regForm, state: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white" />
                  <input required placeholder="District *" value={regForm.district} onChange={(e) => setRegForm({ ...regForm, district: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white" />
                  <input required placeholder="City / Village *" value={regForm.city_village} onChange={(e) => setRegForm({ ...regForm, city_village: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white" />
                  <input required placeholder="Area / Colony / Locality *" value={regForm.area_locality} onChange={(e) => setRegForm({ ...regForm, area_locality: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white" />
                  <input required placeholder="Pin Code *" value={regForm.pin_code} onChange={(e) => setRegForm({ ...regForm, pin_code: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white" />
                  <input required placeholder="Merchant UPI ID (for auto QR) *" value={regForm.upi_id} onChange={(e) => setRegForm({ ...regForm, upi_id: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-white" />
                </div>

                {/* Optional Documents (12-month grace) + GST Optional */}
                <div className="space-y-2.5 rounded-2xl border border-amber-500/30 bg-slate-950 p-3.5">
                  <p className="font-bold text-amber-300">
                    Documents (Optional — 12-Month Grace Period • Upload Image / PDF)
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <input placeholder="FSSAI Certificate No (Optional)" value={regForm.fssai_fci_cert} onChange={(e) => setRegForm({ ...regForm, fssai_fci_cert: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white" />
                      <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] hover:border-amber-400/60">
                        <span className={`truncate ${fssaiFile ? "font-bold text-emerald-300" : "text-slate-400"}`}>
                          {fssaiFile ? `✓ ${fssaiFile.name}` : "Upload FSSAI (Image / PDF)"}
                        </span>
                        <span className="shrink-0 rounded-lg bg-slate-800 px-2.5 py-1 text-[10px] font-black text-amber-300">Browse</span>
                        <input type="file" accept="image/*,.pdf" onChange={(e) => setFssaiFile(e.target.files?.[0] || null)} className="hidden" />
                      </label>
                    </div>
                    <div className="space-y-1.5">
                      <input placeholder="PAN Card No (Optional · 12m)" value={regForm.pan_number} onChange={(e) => setRegForm({ ...regForm, pan_number: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white uppercase" />
                      <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] hover:border-amber-400/60">
                        <span className={`truncate ${panFile ? "font-bold text-emerald-300" : "text-slate-400"}`}>
                          {panFile ? `✓ ${panFile.name}` : "Upload PAN (Image / PDF)"}
                        </span>
                        <span className="shrink-0 rounded-lg bg-slate-800 px-2.5 py-1 text-[10px] font-black text-amber-300">Browse</span>
                        <input type="file" accept="image/*,.pdf" onChange={(e) => setPanFile(e.target.files?.[0] || null)} className="hidden" />
                      </label>
                    </div>
                    <div className="space-y-1.5">
                      <input placeholder="Aadhaar Card No (Optional · 12m)" value={regForm.aadhaar_number} onChange={(e) => setRegForm({ ...regForm, aadhaar_number: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white" />
                      <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] hover:border-amber-400/60">
                        <span className={`truncate ${aadhaarFile ? "font-bold text-emerald-300" : "text-slate-400"}`}>
                          {aadhaarFile ? `✓ ${aadhaarFile.name}` : "Upload Aadhaar (Image / PDF)"}
                        </span>
                        <span className="shrink-0 rounded-lg bg-slate-800 px-2.5 py-1 text-[10px] font-black text-amber-300">Browse</span>
                        <input type="file" accept="image/*,.pdf" onChange={(e) => setAadhaarFile(e.target.files?.[0] || null)} className="hidden" />
                      </label>
                    </div>
                    <div className="space-y-1.5">
                      <input placeholder="GST No (Optional)" value={regForm.gstin} onChange={(e) => setRegForm({ ...regForm, gstin: e.target.value })} className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white uppercase" />
                      <p className="px-1 text-[10px] text-slate-500">GST is optional for small food stalls / home kitchens.</p>
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full rounded-xl bg-amber-400 py-3.5 text-sm font-black text-slate-950 disabled:opacity-60"
                >
                  {authBusy ? "Submitting..." : "Submit Restaurant Registration"}
                </button>
              </form>
            )}
          </div>
        ) : (
          /* ================= 7-TAB RESTAURANT OWNER DASHBOARD ================= */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-amber-500/35 bg-slate-900 p-4">
              <div>
                <p className="text-base font-black text-white">
                  {merchant.shop_name} {merchant.is_approved ? "✓" : "(Pending Admin Approval)"}
                </p>
                <p className="text-[11px] text-slate-400">
                  ID: {merchant.id.slice(0, 8)} • UPI: {merchant.upi_id} • 12-Month Docs Grace Active
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await supabase.from("merchants").update({ is_online: !merchant.is_online }).eq("id", merchant.id);
                  setMerchant({ ...merchant, is_online: !merchant.is_online });
                  notify(!merchant.is_online ? "Restaurant ONLINE" : "Restaurant OFFLINE");
                }}
                className={`rounded-2xl px-4 py-2 text-xs font-black ${
                  merchant.is_online ? "bg-emerald-500 text-slate-950" : "border border-slate-700 bg-slate-950 text-slate-300"
                }`}
              >
                {merchant.is_online ? "● ONLINE" : "OFFLINE"}
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-800 bg-slate-900 p-1.5 text-xs font-bold">
              {(
                [
                  ["radar", "Radar"],
                  ["wallet", "Wallet"],
                  ["history", "History"],
                  ["catalog", "Catalog"],
                  ["delivery", "Delivery"],
                  ["profile", "Profile"],
                  ["support", "Support"],
                ] as Array<[RestTab, string]>
              ).map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRestTab(id)}
                  className={`rounded-xl px-3.5 py-2 ${restTab === id ? "bg-amber-400 text-slate-950" : "text-slate-400"}`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {restTab === "radar" && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3">
                    <p className="text-[10px] font-bold text-slate-400">LIVE ORDERS</p>
                    <p className="text-2xl font-black text-emerald-400">{restLive.length}</p>
                  </div>
                  <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3">
                    <p className="text-[10px] font-bold text-slate-400">PREPARED</p>
                    <p className="text-2xl font-black text-amber-300">{restReady.length}</p>
                  </div>
                  <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3">
                    <p className="text-[10px] font-bold text-slate-400">DELIVERED</p>
                    <p className="text-2xl font-black text-sky-400">{restDelivered.length}</p>
                  </div>
                </div>
                {restLive.length === 0 ? (
                  <p className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center text-xs text-slate-400">
                    No live orders right now.
                  </p>
                ) : (
                  restLive.map((o) => (
                    <div key={o.id} className="space-y-2.5 rounded-3xl border border-amber-500/40 bg-slate-900 p-4 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-amber-300">#{o.id.slice(0, 8)} • {o.status.toUpperCase()}</span>
                        <span className="font-mono text-lg font-black text-emerald-400">₹{o.items_total}</span>
                      </div>
                      <p className="font-bold text-white">{o.items_json.map((i) => `${i.name} ×${i.qty}`).join(", ")}</p>
                      <p className="text-slate-400">{o.drop_address} • {o.distance_km} km • Prep {o.expected_prep_min}m</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-black ${o.payment_mode === "online_paid" ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"}`}>
                          {o.payment_mode === "online_paid" ? `ONLINE PAID • UTR: ${o.payment_utr || "—"}` : "COD"}
                        </span>
                        {o.payment_proof_path && (
                          <button type="button" onClick={() => void viewPaymentProof(o.payment_proof_path!)} className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[10px] font-bold text-sky-300">
                            View Payment Screenshot
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2 pt-1">
                        {o.status !== "preparing" && (
                          <button type="button" onClick={() => void updateOrderStatus(o, "preparing")} className="rounded-xl bg-sky-500 px-3.5 py-2 font-black text-slate-950">Start Preparing</button>
                        )}
                        <button type="button" onClick={() => void updateOrderStatus(o, "ready")} className="rounded-xl bg-emerald-500 px-4 py-2 font-black text-slate-950">🚨 Marked Ready (Ring Riders)</button>
                        <button type="button" onClick={() => setCancelOrderId(o.id)} className="rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 font-bold text-red-300">Cancel</button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {restTab === "wallet" && (
              <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-5">
                {[
                  ["Today", sumSince(1)],
                  ["This Week", sumSince(7)],
                  ["This Month", sumSince(30)],
                  ["This Year", sumSince(365)],
                  ["Floating COD Due", Math.max(0, codPendingTotal)],
                ].map(([lbl, val]) => (
                  <div key={String(lbl)} className="rounded-2xl border border-slate-800 bg-slate-900 p-3">
                    <p className="text-[10px] font-bold uppercase text-slate-400">{lbl}</p>
                    <p className="mt-1 font-mono text-lg font-black text-emerald-400">₹{Number(val).toFixed(0)}</p>
                  </div>
                ))}
              </div>
            )}

            {restTab === "catalog" && (
              <div className="space-y-4">
                <form onSubmit={handleAddFoodItem} className="grid gap-2 rounded-3xl border border-emerald-500/30 bg-slate-900 p-4 text-xs sm:grid-cols-3">
                  <input required placeholder="Food Name" value={newItem.name} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input required type="number" placeholder="Rate (₹)" value={newItem.price} onChange={(e) => setNewItem({ ...newItem, price: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input type="number" placeholder="Prep Time (min)" value={newItem.prep_time_min} onChange={(e) => setNewItem({ ...newItem, prep_time_min: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input placeholder="Unit (e.g. 1 plate)" value={newItem.unit} onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <select value={newItem.is_veg ? "veg" : "nonveg"} onChange={(e) => setNewItem({ ...newItem, is_veg: e.target.value === "veg" })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white">
                    <option value="veg">Veg</option>
                    <option value="nonveg">Non-Veg</option>
                  </select>
                  <input type="file" accept="image/*" onChange={(e) => setNewItemFile(e.target.files?.[0] || null)} className="text-slate-300" />
                  <button type="submit" className="rounded-xl bg-emerald-500 py-2.5 font-black text-slate-950 sm:col-span-3">+ Add Food Item</button>
                </form>
                <div className="grid gap-2 sm:grid-cols-2">
                  {myMenu.map((it) => (
                    <div key={it.id} className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900 p-3 text-xs">
                      <div>
                        <p className="font-bold text-white">{it.name} ({it.is_veg ? "VEG" : "NON-VEG"})</p>
                        <p className="text-slate-400">₹{it.price} • Prep {it.prep_time_min}m</p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await supabase.from("merchant_items").update({ is_published: !it.is_published }).eq("id", it.id);
                          await loadMerchantData(merchant.id);
                        }}
                        className={`rounded-lg px-2.5 py-1 text-[10px] font-bold ${it.is_published ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-400"}`}
                      >
                        {it.is_published ? "LIVE" : "HIDDEN"}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {restTab === "delivery" && (
              <div className="space-y-2 text-xs">
                {restOrders.filter((o) => o.rider_id).map((o) => (
                  <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-800 bg-slate-900 p-3">
                    <div>
                      <p className="font-mono font-bold text-white">#{o.id.slice(0, 8)} • {o.distance_km} km</p>
                      <p className="text-slate-400">Order ₹{o.items_total} • Delivery ₹{o.delivery_fee}</p>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-black ${o.delivery_fee_paid ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"}`}>
                      {o.delivery_fee_paid ? "PAID / AUTO-SETTLED" : "PENDING"}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {restTab === "history" && (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap gap-2">
                  <input value={histSearch} onChange={(e) => setHistSearch(e.target.value)} placeholder="Search by item or order id..." className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white" />
                  {(["all", "pending", "delivered", "cancelled"] as const).map((f) => (
                    <button key={f} type="button" onClick={() => setHistFilter(f)} className={`rounded-xl px-3 py-2 font-bold uppercase ${histFilter === f ? "bg-amber-400 text-slate-950" : "border border-slate-800 bg-slate-900 text-slate-400"}`}>
                      {f}
                    </button>
                  ))}
                </div>
                {restOrders
                  .filter((o) => {
                    if (histFilter === "pending" && ["delivered", "cancelled"].includes(o.status)) return false;
                    if (histFilter === "delivered" && o.status !== "delivered") return false;
                    if (histFilter === "cancelled" && o.status !== "cancelled") return false;
                    const q = histSearch.trim().toLowerCase();
                    if (!q) return true;
                    return o.id.toLowerCase().includes(q) || o.items_json.some((i) => i.name.toLowerCase().includes(q));
                  })
                  .map((o) => (
                    <div key={o.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-3">
                      <div className="flex justify-between font-bold">
                        <span>#{o.id.slice(0, 8)} • {o.status.toUpperCase()}</span>
                        <span className="text-emerald-400">₹{o.items_total}</span>
                      </div>
                      <p className="text-slate-400">{o.items_json.map((i) => `${i.name} ×${i.qty}`).join(", ")}</p>
                    </div>
                  ))}
              </div>
            )}

            {restTab === "profile" && (
              <div className="space-y-1.5 rounded-3xl border border-slate-800 bg-slate-900 p-5 text-xs">
                <p><b className="text-slate-400">Restaurant:</b> {merchant.shop_name}</p>
                <p><b className="text-slate-400">Owner:</b> {merchant.owner_name} ({merchant.phone})</p>
                <p><b className="text-slate-400">UPI ID:</b> <span className="font-mono text-emerald-300">{merchant.upi_id}</span></p>
                <p><b className="text-slate-400">GST:</b> {merchant.gstin || "Optional / Not provided"}</p>
                <p><b className="text-slate-400">FSSAI:</b> {merchant.fssai_fci_cert || "Pending (12m grace)"}</p>
                <p><b className="text-slate-400">Location:</b> {merchant.area_locality ? `${merchant.area_locality}, ` : ""}{merchant.city_village}, {merchant.district}, {merchant.state} ({merchant.pin_code})</p>
                <p><b className="text-slate-400">GPS:</b> {merchant.shop_lat}, {merchant.shop_lng}</p>
              </div>
            )}

            {restTab === "support" && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await supabase.from("support_messages").insert({
                    user_id: profile?.id || null,
                    sender_role: "merchant",
                    name: merchant.owner_name,
                    email: userEmail || merchant.email,
                    topic: supTopic,
                    message: supMsg,
                  });
                  setSupMsg("");
                  notify("Support ticket sent!");
                }}
                className="space-y-2.5 rounded-3xl border border-slate-800 bg-slate-900 p-5 text-xs"
              >
                <select value={supTopic} onChange={(e) => setSupTopic(e.target.value)} className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white">
                  <option>Order / Payment Issue</option>
                  <option>COD Floating Cash Settlement</option>
                  <option>Rider / Delivery Issue</option>
                  <option>KYC / Document Upload</option>
                </select>
                <textarea required rows={4} value={supMsg} onChange={(e) => setSupMsg(e.target.value)} placeholder="Describe your issue..." className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                <button type="submit" className="w-full rounded-xl bg-emerald-500 py-2.5 font-black text-slate-950">Send Ticket</button>
              </form>
            )}
          </div>
        )}
      </main>

      {cancelOrderId && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm space-y-3 rounded-3xl border border-red-500/40 bg-slate-900 p-5 text-xs">
            <h3 className="text-sm font-black text-white">Cancel Food Order Reason</h3>
            <div className="space-y-1.5">
              {FOOD_ORDER_CANCEL_REASONS.map((rs) => (
                <label key={rs} className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2">
                  <input type="radio" checked={cancelReason === rs} onChange={() => setCancelReason(rs)} className="accent-red-500" />
                  <span>{rs}</span>
                </label>
              ))}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setCancelOrderId(null)} className="flex-1 rounded-xl border border-slate-700 py-2 font-bold text-slate-300">Keep Order</button>
              <button
                type="button"
                onClick={async () => {
                  await supabase
                    .from("commerce_orders")
                    .update({ status: "cancelled", cancel_reason: cancelReason, cancelled_by: "merchant" })
                    .eq("id", cancelOrderId);
                  setCancelOrderId(null);
                  notify("Order cancelled.");
                  if (profile) await loadMerchantData(profile.id);
                }}
                className="flex-1 rounded-xl bg-red-500 py-2 font-black text-white"
              >
                Confirm Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
