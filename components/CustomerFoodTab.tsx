"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase, type Profile } from "@/lib/supabase";
import {
  DEFAULT_FOOD_SETTINGS,
  calcFoodDeliveryFees,
  foodHaversineKm,
  gen4Otp,
  type FoodItemRow,
  type FoodOrderItem,
  type FoodOrderRow,
  type FoodSettings,
  type MerchantRow,
} from "@/lib/food";

interface Props {
  profile: Profile;
}

export default function CustomerFoodTab({ profile }: Props) {
  const [vegFilter, setVegFilter] = useState<"all" | "veg" | "nonveg">("all");
  const [searchQ, setSearchQ] = useState("");
  const [settings, setSettings] = useState<FoodSettings>(DEFAULT_FOOD_SETTINGS);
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
  const [orders, setOrders] = useState<FoodOrderRow[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  }, []);

  const loadAll = useCallback(async () => {
    const [sRes, mRes, iRes, oRes] = await Promise.all([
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
      supabase
        .from("commerce_orders")
        .select("*")
        .eq("order_type", "food")
        .eq("customer_id", profile.id)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);
    if (sRes.data) setSettings(sRes.data as FoodSettings);
    if (mRes.data) setRestaurants(mRes.data as MerchantRow[]);
    if (iRes.data) setMenuItems(iRes.data as FoodItemRow[]);
    if (oRes.data) setOrders(oRes.data as FoodOrderRow[]);
  }, [profile.id]);

  useEffect(() => {
    void loadAll();
    const t = setInterval(() => void loadAll(), 10000);
    return () => clearInterval(t);
  }, [loadAll]);

  useEffect(() => {
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => setCustGps({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => {},
        { enableHighAccuracy: true, timeout: 8000 }
      );
    }
  }, []);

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
      return it.name.toLowerCase().includes(q) || m.shop_name.toLowerCase().includes(q);
    });
  }, [menuItems, vegFilter, searchQ, merchantMap]);

  const addToCart = (item: FoodItemRow) => {
    if (cart.merchantId && cart.merchantId !== item.merchant_id) {
      if (!window.confirm("Cart has items from another restaurant. Clear cart and add this item?")) {
        return;
      }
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
      const ex = prev.items.find((x) => x.item_id === item.id);
      if (ex) {
        return {
          merchantId: item.merchant_id,
          items: prev.items.map((x) => (x.item_id === item.id ? { ...x, qty: x.qty + 1 } : x)),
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
      ? foodHaversineKm(custGps.lat, custGps.lng, cartRestaurant.shop_lat, cartRestaurant.shop_lng)
      : 2;
  const cartFees = calcFoodDeliveryFees(cartDropKm, 0, settings);
  const cartTotal = cartSubtotal + cartFees.dropFee;

  const placeOrder = async () => {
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
      await loadAll();
    } finally {
      setPlacingOrder(false);
    }
  };

  return (
    <div className="space-y-4">
      {toast && (
        <div className="fixed bottom-4 left-1/2 z-[120] -translate-x-1/2 rounded-2xl border border-amber-400/50 bg-slate-900 px-4 py-2 text-xs font-bold text-amber-200 shadow-2xl">
          {toast}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={searchQ}
          onChange={(e) => setSearchQ(e.target.value)}
          placeholder="Search restaurant or dish (e.g. Litti Chokha)..."
          className="min-w-[200px] flex-1 rounded-2xl border border-slate-800 bg-slate-900 px-4 py-2.5 text-xs text-white"
        />
        <div className="flex rounded-xl border border-slate-800 bg-slate-900 p-1 text-[11px] font-bold">
          {(["all", "veg", "nonveg"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setVegFilter(v)}
              className={`rounded-lg px-2.5 py-1.5 uppercase ${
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
          No online restaurant dishes found nearby right now.
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {visibleItems.map((it) => {
            const mr = merchantMap[it.merchant_id];
            return (
              <div
                key={it.id}
                className="flex flex-col justify-between gap-3 rounded-3xl border border-slate-800 bg-slate-900 p-4"
              >
                <div className="space-y-2">
                  {it.image_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={it.image_url} alt={it.name} className="h-32 w-full rounded-2xl object-cover" />
                  )}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-black text-white">{it.name}</p>
                      <p className="text-[11px] text-amber-300">{mr?.shop_name}</p>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                        it.is_veg ? "bg-emerald-500/20 text-emerald-300" : "bg-red-500/20 text-red-300"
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
                  <span className="font-mono text-lg font-black text-emerald-400">₹{it.price}</span>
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

      {cart.items.length > 0 && cartRestaurant && (
        <div className="space-y-3 rounded-3xl border border-amber-500/40 bg-slate-900 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-white">🛒 Cart — {cartRestaurant.shop_name}</h2>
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
              <span>{x.name} × {x.qty}</span>
              <span className="font-mono font-bold text-emerald-300">₹{x.price * x.qty}</span>
            </div>
          ))}
          <div className="space-y-1 border-t border-slate-800 pt-2 text-xs">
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
              className={`rounded-xl py-2.5 ${payChoice === "cod" ? "bg-amber-400 text-slate-950" : "border border-slate-700 bg-slate-950 text-slate-300"}`}
            >
              Cash on Delivery
            </button>
            <button
              type="button"
              onClick={() => setPayChoice("online")}
              className={`rounded-xl py-2.5 ${payChoice === "online" ? "bg-emerald-500 text-slate-950" : "border border-slate-700 bg-slate-950 text-slate-300"}`}
            >
              Online UPI Pay
            </button>
          </div>
          {payChoice === "online" && (
            <div className="space-y-2 rounded-2xl border border-emerald-500/35 bg-slate-950 p-3 text-xs">
              <p className="font-bold text-emerald-300">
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
            onClick={() => void placeOrder()}
            className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950 disabled:opacity-60"
          >
            {placingOrder ? "Placing Order..." : `Place Order (₹${cartTotal})`}
          </button>
        </div>
      )}

      {orders.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-xs font-black uppercase tracking-wider text-slate-400">
            My Food Orders ({orders.length})
          </h2>
          {orders.map((o) => (
            <div key={o.id} className="space-y-1.5 rounded-2xl border border-slate-800 bg-slate-900 p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-amber-300">
                  #{o.id.slice(0, 8)} • {o.status.toUpperCase()}
                </span>
                <span className="font-mono text-sm font-black text-emerald-400">₹{o.total_amount}</span>
              </div>
              <p className="text-slate-300">{o.items_json.map((i) => `${i.name} ×${i.qty}`).join(", ")}</p>
              <p className="text-[11px] text-slate-400">
                Payment: {o.payment_mode === "online_paid" ? "PAID ONLINE ✓" : "COD"} • Drop OTP:{" "}
                <b className="text-white">{o.drop_otp}</b>
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
