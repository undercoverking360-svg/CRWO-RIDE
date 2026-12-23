"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AppHeader from "@/components/AppHeader";
import AuthPanel from "@/components/AuthPanel";
import { supabase, isSupabaseConfigured, type Profile } from "@/lib/supabase";
import {
  DEFAULT_FOOD_SETTINGS,
  FOOD_ORDER_CANCEL_REASONS,
  calcFoodDeliveryFees,
  foodHaversineKm,
  gen4Otp,
  type FloatingCashLedgerRow,
  type FoodItemRow,
  type FoodOrderItem,
  type FoodOrderRow,
  type FoodSettings,
  type MerchantRow,
} from "@/lib/food";

type Mode = "customer" | "restaurant";
type RestTab = "radar" | "wallet" | "history" | "catalog" | "delivery" | "profile" | "support";

export default function FoodPage() {
  const [mode, setMode] = useState<Mode>("customer");
  const [restTab, setRestTab] = useState<RestTab>("radar");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [userEmail, setUserEmail] = useState("");
  const [authLoading, setAuthLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [settings, setSettings] = useState<FoodSettings>(DEFAULT_FOOD_SETTINGS);

  // Customer states
  const [vegFilter, setVegFilter] = useState<"all" | "veg" | "nonveg">("all");
  const [searchQ, setSearchQ] = useState("");
  const [restaurants, setRestaurants] = useState<MerchantRow[]>([]);
  const [menuItems, setMenuItems] = useState<FoodItemRow[]>([]);
  const [cart, setCart] = useState<{ merchantId: string; items: FoodOrderItem[] }>({
    merchantId: "",
    items: [],
  });
  const [custGps, setCustGps] = useState<{ lat: number; lng: number } | null>(null);
  const [dropAddr, setDropAddr] = useState("");
  const [payChoice, setPayChoice] = useState<"cod" | "online">("cod");
  const [payUtr, setPayUtr] = useState("");
  const [payFile, setPayFile] = useState<File | null>(null);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [custOrders, setCustOrders] = useState<FoodOrderRow[]>([]);

  // Restaurant owner states
  const [merchant, setMerchant] = useState<MerchantRow | null>(null);
  const [myMenu, setMyMenu] = useState<FoodItemRow[]>([]);
  const [restOrders, setRestOrders] = useState<FoodOrderRow[]>([]);
  const [restLedger, setRestLedger] = useState<FloatingCashLedgerRow[]>([]);
  const [histFilter, setHistFilter] = useState<"all" | "pending" | "delivered" | "cancelled">("all");
  const [histSearch, setHistSearch] = useState("");
  const [proofUrls, setProofUrls] = useState<Record<string, string>>({});

  // Restaurant registration form (GST OPTIONAL)
  const [regForm, setRegForm] = useState({
    owner_name: "",
    phone: "",
    shop_name: "",
    state: "",
    district: "",
    city_village: "",
    area_locality: "",
    pin_code: "",
    shop_lat: "",
    shop_lng: "",
    upi_id: "",
    bank_account_no: "",
    bank_ifsc: "",
    gstin: "",
    fssai_fci_cert: "",
    pan_number: "",
    aadhaar_number: "",
  });

  // Add food item form
  const [newItem, setNewItem] = useState({
    name: "",
    price: "",
    prep_time_min: "20",
    min_qty: "1",
    is_veg: true,
    unit: "1 plate",
  });
  const [newItemFile, setNewItemFile] = useState<File | null>(null);

  // Support form
  const [supTopic, setSupTopic] = useState("Order / Payment Issue");
  const [supMsg, setSupMsg] = useState("");

  // Cancel modal
  const [cancelOrderId, setCancelOrderId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState(FOOD_ORDER_CANCEL_REASONS[0]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  }, []);

  const loadPublicData = useCallback(async () => {
    const [sRes, mRes, iRes] = await Promise.all([
      supabase.from("food_settings").select("*").eq("id", "default").maybeSingle(),
      supabase
        .from("merchants")
        .select("*")
        .eq("service_type", "food")
        .eq("is_approved", true)
        .order("shop_name", { ascending: true }),
      supabase
        .from("merchant_items")
        .select("*")
        .eq("service_type", "food")
        .eq("is_published", true)
        .order("created_at", { ascending: false }),
    ]);
    if (sRes.data) setSettings(sRes.data as FoodSettings);
    if (mRes.data) setRestaurants(mRes.data as MerchantRow[]);
    if (iRes.data) setMenuItems(iRes.data as FoodItemRow[]);
  }, []);

  const loadUserData = useCallback(async (uid: string) => {
    const [mRes, cOrd] = await Promise.all([
      supabase.from("merchants").select("*").eq("id", uid).maybeSingle(),
      supabase
        .from("commerce_orders")
        .select("*")
        .eq("order_type", "food")
        .eq("customer_id", uid)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);
    if (cOrd.data) setCustOrders(cOrd.data as FoodOrderRow[]);
    if (mRes.data) {
      const mr = mRes.data as MerchantRow;
      setMerchant(mr);
      const [mi, ro, fl] = await Promise.all([
        supabase
          .from("merchant_items")
          .select("*")
          .eq("merchant_id", mr.id)
          .order("created_at", { ascending: false }),
        supabase
          .from("commerce_orders")
          .select("*")
          .eq("order_type", "food")
          .eq("merchant_id", mr.id)
          .order("created_at", { ascending: false })
          .limit(100),
        supabase
          .from("food_floating_cash_ledger")
          .select("*")
          .eq("merchant_id", mr.id)
          .order("created_at", { ascending: false })
          .limit(100),
      ]);
      if (mi.data) setMyMenu(mi.data as FoodItemRow[]);
      if (ro.data) setRestOrders(ro.data as FoodOrderRow[]);
      if (fl.data) setRestLedger(fl.data as FloatingCashLedgerRow[]);
    }
  }, []);

  useEffect(() => {
    async function init() {
      await loadPublicData();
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
          }));
        }
        await loadUserData(user.id);
      }
      setAuthLoading(false);
    }
    void init();
  }, [loadPublicData, loadUserData]);

  // Auto detect GPS for nearby restaurants
  useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => setCustGps({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => {},
        { enableHighAccuracy: true, timeout: 8000 }
      );
    }
  }, []);

  // Poll restaurant orders every 10s when restaurant mode is open
  useEffect(() => {
    if (!profile?.id) return;
    const t = setInterval(() => {
      void loadUserData(profile.id);
    }, 10000);
    return () => clearInterval(t);
  }, [profile?.id, loadUserData]);

  const merchantMap = useMemo(() => {
    const m: Record<string, MerchantRow> = {};
    restaurants.forEach((r) => {
      m[r.id] = r;
    });
    return m;
  }, [restaurants]);

  const visibleItems = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return menuItems.filter((it) => {
      if (vegFilter === "veg" && !it.is_veg) return false;
      if (vegFilter === "nonveg" && it.is_veg) return false;
      const m = merchantMap[it.merchant_id];
      if (!m || !m.is_online) return false;
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) || m.shop_name.toLowerCase().includes(q)
      );
    });
  }, [menuItems, vegFilter, searchQ, merchantMap]);

  const addToCart = (item: FoodItemRow) => {
    // Rule 5: Single-restaurant cart ONLY
    if (cart.merchantId && cart.merchantId !== item.merchant_id) {
      const ok = window.confirm(
        "Your cart has items from another restaurant. Clear cart and add this item?"
      );
      if (!ok) return;
      setCart({
        merchantId: item.merchant_id,
        items: [
          {
            item_id: item.id,
            name: item.name,
            price: Number(item.price),
            qty: item.min_qty || 1,
            is_veg: item.is_veg,
            prep_time_min: item.prep_time_min,
          },
        ],
      });
      notify("Cart switched to new restaurant!");
      return;
    }
    setCart((prev) => {
      const existing = prev.items.find((x) => x.item_id === item.id);
      if (existing) {
        return {
          merchantId: item.merchant_id,
          items: prev.items.map((x) =>
            x.item_id === item.id ? { ...x, qty: x.qty + 1 } : x
          ),
        };
      }
      return {
        merchantId: item.merchant_id,
        items: [
          ...prev.items,
          {
            item_id: item.id,
            name: item.name,
            price: Number(item.price),
            qty: item.min_qty || 1,
            is_veg: item.is_veg,
            prep_time_min: item.prep_time_min,
          },
        ],
      };
    });
    notify(`Added ${item.name}`);
  };

  const cartRestaurant = cart.merchantId ? merchantMap[cart.merchantId] : null;
  const cartSubtotal = cart.items.reduce((s, x) => s + x.price * x.qty, 0);
  const cartDropKm =
    custGps && cartRestaurant
      ? foodHaversineKm(
          custGps.lat,
          custGps.lng,
          cartRestaurant.shop_lat,
          cartRestaurant.shop_lng
        )
      : 2;
  const cartFees = calcFoodDeliveryFees(cartDropKm, 0, settings);
  const cartTotal = cartSubtotal + cartFees.dropFee;

  const placeFoodOrder = async () => {
    if (!profile) {
      notify("Please sign in first.");
      return;
    }
    if (!cartRestaurant || cart.items.length === 0) return;
    if (!dropAddr.trim()) {
      notify("Enter delivery address.");
      return;
    }
    if (payChoice === "online" && (!payUtr.trim() || !payFile)) {
      notify("Online payment requires BOTH UTR number and screenshot!");
      return;
    }
    setPlacingOrder(true);
    try {
      let proofPath: string | null = null;
      if (payChoice === "online" && payFile) {
        const ext = payFile.name.split(".").pop() || "jpg";
        proofPath = `${profile.id}/order-${Date.now()}.${ext}`;
        const up = await supabase.storage
          .from("payment-proofs")
          .upload(proofPath, payFile, { upsert: true });
        if (up.error) {
          notify(up.error.message);
          return;
        }
      }
      const maxPrep = Math.max(15, ...cart.items.map((x) => x.prep_time_min || 20));
      const { error } = await supabase.from("commerce_orders").insert({
        order_type: "food",
        customer_id: profile.id,
        merchant_id: cartRestaurant.id,
        items_json: cart.items,
        items_total: cartSubtotal,
        delivery_fee: cartFees.dropFee,
        drop_fee: cartFees.dropFee,
        pickup_fee: 0,
        distance_km: cartDropKm,
        total_amount: cartTotal,
        pickup_address: `${cartRestaurant.shop_name}, ${cartRestaurant.city_village}`,
        pickup_lat: cartRestaurant.shop_lat,
        pickup_lng: cartRestaurant.shop_lng,
        drop_address: dropAddr.trim(),
        drop_lat: custGps?.lat ?? cartRestaurant.shop_lat,
        drop_lng: custGps?.lng ?? cartRestaurant.shop_lng,
        pickup_otp: gen4Otp(),
        drop_otp: gen4Otp(),
        status: "received",
        payment_mode: payChoice === "online" ? "online_paid" : "cod",
        payment_utr: payChoice === "online" ? payUtr.trim() : null,
        payment_proof_path: proofPath,
        expected_prep_min: maxPrep,
      });
      if (error) {
        notify(error.message);
        return;
      }
      setCart({ merchantId: "", items: [] });
      setPayUtr("");
      setPayFile(null);
      notify("Order placed! Restaurant has received it.");
      await loadUserData(profile.id);
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleRestaurantRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const lat = Number(regForm.shop_lat);
    const lng = Number(regForm.shop_lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      notify("Tap 'Detect Exact GPS' for authentic restaurant coordinates.");
      return;
    }
    const { error } = await supabase.from("merchants").upsert({
      id: profile.id,
      owner_name: regForm.owner_name.trim(),
      phone: regForm.phone.trim(),
      email: userEmail || "owner@crwo.in",
      state: regForm.state.trim(),
      district: regForm.district.trim(),
      city_village: regForm.city_village.trim(),
      area_locality: regForm.area_locality.trim() || null,
      pin_code: regForm.pin_code.trim(),
      shop_name: regForm.shop_name.trim(),
      service_type: "food",
      shop_lat: lat,
      shop_lng: lng,
      upi_id: regForm.upi_id.trim(),
      bank_account_no: regForm.bank_account_no.trim() || null,
      bank_ifsc: regForm.bank_ifsc.trim() || null,
      gstin: regForm.gstin.trim() || null, // GST OPTIONAL
      fssai_fci_cert: regForm.fssai_fci_cert.trim() || null,
      pan_number: regForm.pan_number.trim() || null,
      aadhaar_number: regForm.aadhaar_number.trim() || null,
      updated_at: new Date().toISOString(),
    });
    if (error) {
      notify(error.message);
      return;
    }
    notify("Restaurant profile saved! Admin approval pending if new.");
    await loadUserData(profile.id);
    await loadPublicData();
  };

  const handleAddFoodItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!merchant) return;
    let imgUrl: string | null = null;
    if (newItemFile) {
      const ext = newItemFile.name.split(".").pop() || "jpg";
      const path = `${merchant.id}/${Date.now()}.${ext}`;
      const up = await supabase.storage
        .from("food-images")
        .upload(path, newItemFile, { upsert: true });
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
    await loadUserData(merchant.id);
    await loadPublicData();
  };

  const updateOrderStatus = async (order: FoodOrderRow, nextStatus: string) => {
    const patch: Record<string, unknown> = { status: nextStatus };
    if (nextStatus === "preparing") patch.accepted_at = new Date().toISOString();
    if (nextStatus === "ready") patch.marked_ready_at = new Date().toISOString();
    const { error } = await supabase
      .from("commerce_orders")
      .update(patch)
      .eq("id", order.id);
    if (error) {
      notify(error.message);
      return;
    }
    notify(
      nextStatus === "ready"
        ? "Marked Ready! 🚨 Urgent food siren sent to nearby riders!"
        : `Order moved to ${nextStatus}`
    );
    if (profile) await loadUserData(profile.id);
  };

  const viewPaymentProof = async (path: string) => {
    if (proofUrls[path]) {
      window.open(proofUrls[path], "_blank");
      return;
    }
    const { data } = await supabase.storage
      .from("payment-proofs")
      .createSignedUrl(path, 300);
    if (data?.signedUrl) {
      setProofUrls((p) => ({ ...p, [path]: data.signedUrl }));
      window.open(data.signedUrl, "_blank");
    } else {
      notify("Proof screenshot not accessible.");
    }
  };

  const toggleMerchantOnline = async () => {
    if (!merchant) return;
    const { error } = await supabase
      .from("merchants")
      .update({ is_online: !merchant.is_online })
      .eq("id", merchant.id);
    if (error) {
      notify(error.message);
      return;
    }
    setMerchant({ ...merchant, is_online: !merchant.is_online });
    notify(!merchant.is_online ? "Restaurant is now ONLINE" : "Restaurant is now OFFLINE");
  };

  // Restaurant stats
  const restLive = restOrders.filter((o) =>
    ["placed", "received", "preparing"].includes(o.status)
  );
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
      <AppHeader userName={profile?.full_name || null} />
      {toast && (
        <div className="fixed bottom-4 left-1/2 z-[120] -translate-x-1/2 rounded-2xl border border-amber-400/50 bg-slate-900 px-4 py-2.5 text-xs font-bold text-amber-200 shadow-2xl">
          {toast}
        </div>
      )}

      <main className="mx-auto max-w-5xl space-y-5 px-3 py-5 sm:px-5">
        {/* Mode Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-black text-white">🍔 CRWO Food — 0% Commission</h1>
            <p className="text-xs text-slate-400">
              Pickup ₹{settings.pickup_per_km}/km (Rest.) • Drop ₹{settings.drop_per_km}/km (Cust.) • Hot Food Siren Alerts
            </p>
          </div>
          <div className="flex rounded-2xl border border-slate-800 bg-slate-900 p-1 text-xs font-black">
            <button
              type="button"
              onClick={() => setMode("customer")}
              className={`rounded-xl px-4 py-2 ${mode === "customer" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}
            >
              Order Food
            </button>
            <button
              type="button"
              onClick={() => setMode("restaurant")}
              className={`rounded-xl px-4 py-2 ${mode === "restaurant" ? "bg-amber-400 text-slate-950" : "text-slate-400"}`}
            >
              Restaurant Portal
            </button>
          </div>
        </div>

        {/* ===================== CUSTOMER MODE ===================== */}
        {mode === "customer" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Search restaurant or dish (e.g. Litti Chokha)..."
                className="min-w-[220px] flex-1 rounded-2xl border border-slate-800 bg-slate-900 px-4 py-2.5 text-xs text-white"
              />
              <div className="flex rounded-xl border border-slate-800 bg-slate-900 p-1 text-[11px] font-bold">
                {(["all", "veg", "nonveg"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setVegFilter(v)}
                    className={`rounded-lg px-3 py-1.5 uppercase ${
                      vegFilter === v
                        ? v === "veg"
                          ? "bg-emerald-500 text-slate-950"
                          : v === "nonveg"
                          ? "bg-red-500 text-white"
                          : "bg-amber-400 text-slate-950"
                        : "text-slate-400"
                    }`}
                  >
                    {v === "nonveg" ? "Non-Veg" : v}
                  </button>
                ))}
              </div>
            </div>

            {visibleItems.length === 0 ? (
              <div className="rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">
                No online restaurant dishes found right now.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {visibleItems.map((it) => {
                  const mr = merchantMap[it.merchant_id];
                  return (
                    <div
                      key={it.id}
                      className="flex flex-col justify-between gap-3 rounded-3xl border border-slate-800 bg-slate-900 p-4"
                    >
                      <div className="space-y-2">
                        {it.image_url && (
                          <img
                            src={it.image_url}
                            alt={it.name}
                            className="h-32 w-full rounded-2xl object-cover"
                          />
                        )}
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-black text-white">{it.name}</p>
                            <p className="text-[11px] text-amber-300">{mr?.shop_name}</p>
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                              it.is_veg
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-red-500/20 text-red-300"
                            }`}
                          >
                            {it.is_veg ? "VEG" : "NON-VEG"}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {it.unit} • Prep ~{it.prep_time_min}m • Min qty {it.min_qty}
                        </p>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-lg font-black text-emerald-400">
                          ₹{it.price}
                        </span>
                        <button
                          type="button"
                          onClick={() => addToCart(it)}
                          className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-black text-slate-950"
                        >
                          Add +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Cart & Checkout */}
            {cart.items.length > 0 && cartRestaurant && (
              <div className="space-y-3 rounded-3xl border border-amber-500/40 bg-slate-900 p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-black text-white">
                    🛒 Cart — {cartRestaurant.shop_name}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setCart({ merchantId: "", items: [] })}
                    className="text-xs font-bold text-red-300"
                  >
                    Clear
                  </button>
                </div>
                {cart.items.map((x) => (
                  <div key={x.item_id} className="flex items-center justify-between text-xs">
                    <span>
                      {x.name} × {x.qty}
                    </span>
                    <span className="font-mono font-bold text-emerald-300">
                      ₹{x.price * x.qty}
                    </span>
                  </div>
                ))}
                <div className="border-t border-slate-800 pt-2 text-xs space-y-1">
                  <div className="flex justify-between text-slate-300">
                    <span>Food Bill</span>
                    <span>₹{cartSubtotal}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Delivery ({cartDropKm.toFixed(1)} km × ₹{settings.drop_per_km})</span>
                    <span>₹{cartFees.dropFee}</span>
                  </div>
                  <div className="flex justify-between text-sm font-black text-emerald-400">
                    <span>Total</span>
                    <span>₹{cartTotal}</span>
                  </div>
                </div>
                <input
                  value={dropAddr}
                  onChange={(e) => setDropAddr(e.target.value)}
                  placeholder="Enter exact delivery address..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white"
                />
                <div className="grid grid-cols-2 gap-2 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setPayChoice("cod")}
                    className={`rounded-xl py-2.5 ${
                      payChoice === "cod"
                        ? "bg-amber-400 text-slate-950"
                        : "border border-slate-700 bg-slate-950 text-slate-300"
                    }`}
                  >
                    Cash on Delivery
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayChoice("online")}
                    className={`rounded-xl py-2.5 ${
                      payChoice === "online"
                        ? "bg-emerald-500 text-slate-950"
                        : "border border-slate-700 bg-slate-950 text-slate-300"
                    }`}
                  >
                    Online UPI Pay
                  </button>
                </div>
                {payChoice === "online" && (
                  <div className="space-y-2 rounded-2xl border border-emerald-500/35 bg-slate-950 p-3 text-xs">
                    <p className="text-emerald-300 font-bold">
                      Pay ₹{cartTotal} to UPI: <span className="font-mono">{cartRestaurant.upi_id}</span>
                    </p>
                    <input
                      value={payUtr}
                      onChange={(e) => setPayUtr(e.target.value)}
                      placeholder="UTR / Ref Number (Mandatory)"
                      className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => setPayFile(e.target.files?.[0] || null)}
                      className="text-xs text-slate-300"
                    />
                  </div>
                )}
                <button
                  type="button"
                  disabled={placingOrder}
                  onClick={() => void placeFoodOrder()}
                  className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950 disabled:opacity-60"
                >
                  {placingOrder ? "Placing Order..." : `Place Order (₹${cartTotal})`}
                </button>
              </div>
            )}

            {/* Customer Orders Tracking */}
            {custOrders.length > 0 && (
              <div className="space-y-2">
                <h2 className="text-xs font-black uppercase tracking-wider text-slate-400">
                  My Food Orders ({custOrders.length})
                </h2>
                {custOrders.map((o) => (
                  <div
                    key={o.id}
                    className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-amber-300">
                        #{o.id.slice(0, 8)} • {o.status.toUpperCase()}
                      </span>
                      <span className="font-mono text-sm font-black text-emerald-400">
                        ₹{o.total_amount}
                      </span>
                    </div>
                    <p className="text-slate-300">
                      {o.items_json.map((i) => `${i.name} ×${i.qty}`).join(", ")}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Payment: {o.payment_mode === "online_paid" ? "PAID ONLINE ✓" : "COD"} •
                      Drop OTP: <b className="text-white">{o.drop_otp}</b>
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ===================== RESTAURANT PORTAL ===================== */}
        {mode === "restaurant" && (
          <div>
            {authLoading ? (
              <p className="py-10 text-center text-xs text-slate-400">Loading...</p>
            ) : !profile ? (
              <AuthPanel
                defaultRole="customer"
                onSuccess={async () => {
                  const { data } = await supabase.auth.getSession();
                  if (data.session?.user) {
                    setUserEmail(data.session.user.email || "");
                    const pr = await supabase
                      .from("profiles")
                      .select("*")
                      .eq("id", data.session.user.id)
                      .maybeSingle();
                    if (pr.data) setProfile(pr.data as Profile);
                    await loadUserData(data.session.user.id);
                  }
                }}
              />
            ) : !merchant ? (
              <form
                onSubmit={handleRestaurantRegister}
                className="space-y-3 rounded-3xl border border-amber-500/35 bg-slate-900 p-5 text-xs"
              >
                <h2 className="text-base font-black text-white">
                  Restaurant Owner Registration (GST Optional)
                </h2>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input required placeholder="Owner Name" value={regForm.owner_name} onChange={(e) => setRegForm({ ...regForm, owner_name: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input required placeholder="Phone No" value={regForm.phone} onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input required placeholder="Restaurant Name" value={regForm.shop_name} onChange={(e) => setRegForm({ ...regForm, shop_name: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white sm:col-span-2" />
                  <input required placeholder="State" value={regForm.state} onChange={(e) => setRegForm({ ...regForm, state: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input required placeholder="District" value={regForm.district} onChange={(e) => setRegForm({ ...regForm, district: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input required placeholder="City / Village" value={regForm.city_village} onChange={(e) => setRegForm({ ...regForm, city_village: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input placeholder="Area / Colony / Locality" value={regForm.area_locality} onChange={(e) => setRegForm({ ...regForm, area_locality: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input required placeholder="Pin Code" value={regForm.pin_code} onChange={(e) => setRegForm({ ...regForm, pin_code: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input required placeholder="Merchant UPI ID (for auto QR)" value={regForm.upi_id} onChange={(e) => setRegForm({ ...regForm, upi_id: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input placeholder="Latitude" value={regForm.shop_lat} onChange={(e) => setRegForm({ ...regForm, shop_lat: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input placeholder="Longitude" value={regForm.shop_lng} onChange={(e) => setRegForm({ ...regForm, shop_lng: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.geolocation?.getCurrentPosition(
                        (pos) =>
                          setRegForm((f) => ({
                            ...f,
                            shop_lat: pos.coords.latitude.toFixed(6),
                            shop_lng: pos.coords.longitude.toFixed(6),
                          })),
                        () => notify("Allow GPS permission to lock restaurant pin."),
                        { enableHighAccuracy: true }
                      );
                    }}
                    className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 py-2 font-bold text-emerald-300 sm:col-span-2"
                  >
                    📍 Detect Exact Restaurant GPS Location
                  </button>
                  <input placeholder="GST No (Optional)" value={regForm.gstin} onChange={(e) => setRegForm({ ...regForm, gstin: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input placeholder="FSSAI No (Optional · 12m grace)" value={regForm.fssai_fci_cert} onChange={(e) => setRegForm({ ...regForm, fssai_fci_cert: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input placeholder="PAN No (Optional · 12m grace)" value={regForm.pan_number} onChange={(e) => setRegForm({ ...regForm, pan_number: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input placeholder="Aadhaar No (Optional · 12m grace)" value={regForm.aadhaar_number} onChange={(e) => setRegForm({ ...regForm, aadhaar_number: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input placeholder="Bank Account No (Optional)" value={regForm.bank_account_no} onChange={(e) => setRegForm({ ...regForm, bank_account_no: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                  <input placeholder="Bank IFSC (Optional)" value={regForm.bank_ifsc} onChange={(e) => setRegForm({ ...regForm, bank_ifsc: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                </div>
                <button type="submit" className="w-full rounded-xl bg-amber-400 py-3 text-sm font-black text-slate-950">
                  Submit Restaurant Registration
                </button>
              </form>
            ) : (
              <div className="space-y-4">
                {/* Restaurant Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-amber-500/35 bg-slate-900 p-4">
                  <div>
                    <p className="text-base font-black text-white">
                      {merchant.shop_name} {merchant.is_approved ? "✓" : "(Pending Approval)"}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      ID: {merchant.id.slice(0, 8)} • UPI: {merchant.upi_id} • 12-Month Docs Grace Active
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleMerchantOnline()}
                    className={`rounded-2xl px-4 py-2 text-xs font-black ${
                      merchant.is_online ? "bg-emerald-500 text-slate-950" : "border border-slate-700 bg-slate-950 text-slate-300"
                    }`}
                  >
                    {merchant.is_online ? "● ONLINE" : "OFFLINE"}
                  </button>
                </div>

                {/* 7 Tabs */}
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
                      className={`rounded-xl px-3.5 py-2 ${
                        restTab === id ? "bg-amber-400 text-slate-950" : "text-slate-400"
                      }`}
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
                        <div
                          key={o.id}
                          className="space-y-2.5 rounded-3xl border border-amber-500/40 bg-slate-900 p-4 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-bold text-amber-300">
                              #{o.id.slice(0, 8)} • {o.status.toUpperCase()}
                            </span>
                            <span className="font-mono text-lg font-black text-emerald-400">
                              ₹{o.items_total}
                            </span>
                          </div>
                          <p className="font-bold text-white">
                            {o.items_json.map((i) => `${i.name} ×${i.qty}`).join(", ")}
                          </p>
                          <p className="text-slate-400">
                            {o.drop_address} • {o.distance_km} km • Prep {o.expected_prep_min}m
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-black ${
                                o.payment_mode === "online_paid"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-amber-500/20 text-amber-300"
                              }`}
                            >
                              {o.payment_mode === "online_paid"
                                ? `ONLINE PAID • UTR: ${o.payment_utr || "—"}`
                                : "COD"}
                            </span>
                            {o.payment_proof_path && (
                              <button
                                type="button"
                                onClick={() => void viewPaymentProof(o.payment_proof_path!)}
                                className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[10px] font-bold text-sky-300"
                              >
                                View Payment Screenshot
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-2 pt-1">
                            {o.status !== "preparing" && (
                              <button
                                type="button"
                                onClick={() => void updateOrderStatus(o, "preparing")}
                                className="rounded-xl bg-sky-500 px-3.5 py-2 font-black text-slate-950"
                              >
                                Start Preparing
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void updateOrderStatus(o, "ready")}
                              className="rounded-xl bg-emerald-500 px-4 py-2 font-black text-slate-950"
                            >
                              🚨 Marked Ready (Ring Riders)
                            </button>
                            <button
                              type="button"
                              onClick={() => setCancelOrderId(o.id)}
                              className="rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 font-bold text-red-300"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {restTab === "wallet" && (
                  <div className="space-y-3">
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
                          <p className="mt-1 font-mono text-lg font-black text-emerald-400">
                            ₹{Number(val).toFixed(0)}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {restTab === "catalog" && (
                  <div className="space-y-4">
                    <form
                      onSubmit={handleAddFoodItem}
                      className="grid gap-2 rounded-3xl border border-emerald-500/30 bg-slate-900 p-4 text-xs sm:grid-cols-3"
                    >
                      <input required placeholder="Food Name" value={newItem.name} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                      <input required type="number" placeholder="Rate (₹)" value={newItem.price} onChange={(e) => setNewItem({ ...newItem, price: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                      <input type="number" placeholder="Prep Time (min)" value={newItem.prep_time_min} onChange={(e) => setNewItem({ ...newItem, prep_time_min: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                      <input placeholder="Unit (e.g. 1 plate)" value={newItem.unit} onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
                      <select value={newItem.is_veg ? "veg" : "nonveg"} onChange={(e) => setNewItem({ ...newItem, is_veg: e.target.value === "veg" })} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white">
                        <option value="veg">Veg</option>
                        <option value="nonveg">Non-Veg</option>
                      </select>
                      <input type="file" accept="image/*" onChange={(e) => setNewItemFile(e.target.files?.[0] || null)} className="text-slate-300" />
                      <button type="submit" className="rounded-xl bg-emerald-500 py-2.5 font-black text-slate-950 sm:col-span-3">
                        + Add Food Item
                      </button>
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
                              await loadUserData(merchant.id);
                              await loadPublicData();
                            }}
                            className={`rounded-lg px-2.5 py-1 text-[10px] font-bold ${
                              it.is_published ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-400"
                            }`}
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
                  <div className="rounded-3xl border border-slate-800 bg-slate-900 p-5 text-xs space-y-1.5">
                    <p><b className="text-slate-400">Restaurant:</b> {merchant.shop_name}</p>
                    <p><b className="text-slate-400">Owner:</b> {merchant.owner_name} ({merchant.phone})</p>
                    <p><b className="text-slate-400">UPI ID:</b> <span className="font-mono text-emerald-300">{merchant.upi_id}</span></p>
                    <p><b className="text-slate-400">GST:</b> {merchant.gstin || "Optional / Not provided"}</p>
                    <p><b className="text-slate-400">Location:</b> {merchant.city_village}, {merchant.district}, {merchant.state} ({merchant.pin_code})</p>
                    <p><b className="text-slate-400">GPS:</b> {merchant.shop_lat}, {merchant.shop_lng}</p>
                  </div>
                )}

                {restTab === "support" && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await supabase.from("support_messages").insert({
                        user_id: profile.id,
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
                    <button type="submit" className="w-full rounded-xl bg-emerald-500 py-2.5 font-black text-slate-950">
                      Send Ticket
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Cancel Order Reason Modal */}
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
              <button type="button" onClick={() => setCancelOrderId(null)} className="flex-1 rounded-xl border border-slate-700 py-2 font-bold text-slate-300">
                Keep Order
              </button>
              <button
                type="button"
                onClick={async () => {
                  await supabase
                    .from("commerce_orders")
                    .update({ status: "cancelled", cancel_reason: cancelReason, cancelled_by: "merchant" })
                    .eq("id", cancelOrderId);
                  setCancelOrderId(null);
                  notify("Order cancelled.");
                  if (profile) await loadUserData(profile.id);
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
