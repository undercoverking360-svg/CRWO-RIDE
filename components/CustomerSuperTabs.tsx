"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Loader2,
  Minus,
  Package,
  Plus,
  RotateCcw,
  ShoppingBag,
  ShoppingCart,
  Store,
  UtensilsCrossed,
} from "lucide-react";
import { searchAddress, type PlaceSuggestion } from "@/lib/maps";
import {
  PARCEL_VEHICLE_META,
  supabase,
  type CommerceOrder,
  type Merchant,
  type MerchantItem,
  type ParcelOrder,
  type ParcelVehicleType,
  type Profile,
} from "@/lib/supabase";

interface Props {
  tab: "parcel" | "food" | "grocery";
  profile: Profile;
  pickup: { address: string; lat: number; lng: number } | null;
}

const PARCEL_VEHICLES: ParcelVehicleType[] = ["bike", "auto", "van", "truck", "hyva", "container"];
const PARCEL_RATES: Record<ParcelVehicleType, { base: number; perKm: number }> = {
  bike: { base: 20, perKm: 7 },
  auto: { base: 35, perKm: 12 },
  van: { base: 120, perKm: 20 },
  truck: { base: 350, perKm: 35 },
  hyva: { base: 600, perKm: 55 },
  container: { base: 900, perKm: 75 },
};

function distKm(a1: number, o1: number, a2: number, o2: number): number {
  const R = Math.PI / 180;
  const v =
    Math.sin(a1 * R) * Math.sin(a2 * R) +
    Math.cos(a1 * R) * Math.cos(a2 * R) * Math.cos((o2 - o1) * R);
  return Number((6371 * Math.acos(Math.min(1, Math.max(-1, v))) * 1.3).toFixed(2));
}

export default function CustomerSuperTabs({ tab, profile, pickup }: Props) {
  // ---------------- PARCEL STATE ----------------
  const [pDropQuery, setPDropQuery] = useState("");
  const [pSuggs, setPSuggs] = useState<PlaceSuggestion[]>([]);
  const [pDrop, setPDrop] = useState<{ address: string; lat: number; lng: number } | null>(null);
  const [pPickPhone, setPPickPhone] = useState(profile.phone || "");
  const [pDropPhone, setPDropPhone] = useState("");
  const [pGoods, setPGoods] = useState("");
  const [pWeight, setPWeight] = useState("2");
  const [pVeh, setPVeh] = useState<ParcelVehicleType>("bike");
  const [pBusy, setPBusy] = useState(false);
  const [parcels, setParcels] = useState<ParcelOrder[]>([]);

  // ---------------- FOOD / GROCERY STATE ----------------
  const [shops, setShops] = useState<Merchant[]>([]);
  const [selectedShop, setSelectedShop] = useState<Merchant | null>(null);
  const [shopItems, setShopItems] = useState<MerchantItem[]>([]);
  const [cart, setCart] = useState<Record<string, { item: MerchantItem; qty: number }>>({});
  const [orders, setOrders] = useState<CommerceOrder[]>([]);
  const [orderDropAddr, setOrderDropAddr] = useState(pickup?.address || "");
  const [oBusy, setOBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (pickup?.address && !orderDropAddr) setOrderDropAddr(pickup.address);
  }, [pickup?.address, orderDropAddr]);

  const loadData = useCallback(async () => {
    setLoading(true);
    if (tab === "parcel") {
      const { data } = await supabase
        .from("parcel_orders")
        .select("*")
        .eq("customer_id", profile.id)
        .order("created_at", { ascending: false })
        .limit(20);
      setParcels((data as ParcelOrder[]) ?? []);
    } else {
      const [{ data: mData }, { data: oData }] = await Promise.all([
        supabase
          .from("merchants")
          .select("*")
          .eq("service_type", tab)
          .eq("is_approved", true)
          .eq("is_online", true),
        supabase
          .from("commerce_orders")
          .select("*")
          .eq("customer_id", profile.id)
          .eq("order_type", tab)
          .order("created_at", { ascending: false })
          .limit(25),
      ]);
      const list = ((mData as Merchant[]) ?? []).sort((a, b) => {
        if (!pickup) return 0;
        return distKm(pickup.lat, pickup.lng, a.shop_lat, a.shop_lng) - distKm(pickup.lat, pickup.lng, b.shop_lat, b.shop_lng);
      });
      setShops(list);
      setOrders((oData as CommerceOrder[]) ?? []);
    }
    setLoading(false);
  }, [tab, profile.id, pickup]);

  useEffect(() => {
    setSelectedShop(null);
    setCart({});
    void loadData();
  }, [loadData]);

  // Realtime updates for parcel / commerce orders
  useEffect(() => {
    const table = tab === "parcel" ? "parcel_orders" : "commerce_orders";
    const ch = supabase
      .channel(`cust-${tab}-${profile.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table, filter: `customer_id=eq.${profile.id}` }, () => {
        void loadData();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [tab, profile.id, loadData]);

  // Parcel Drop Autocomplete
  useEffect(() => {
    if (pDropQuery.trim().length < 3 || pDrop?.address === pDropQuery) {
      setPSuggs([]);
      return;
    }
    const t = setTimeout(async () => {
      const res = await searchAddress(pDropQuery, pickup?.lat, pickup?.lng);
      setPSuggs(res);
    }, 220);
    return () => clearTimeout(t);
  }, [pDropQuery, pDrop?.address, pickup?.lat, pickup?.lng]);

  async function openShop(shop: Merchant) {
    setSelectedShop(shop);
    setCart({});
    const { data } = await supabase
      .from("merchant_items")
      .select("*")
      .eq("merchant_id", shop.id)
      .eq("is_published", true)
      .order("name");
    setShopItems((data as MerchantItem[]) ?? []);
  }

  function updateCart(item: MerchantItem, delta: number) {
    setCart((prev) => {
      const cur = prev[item.id]?.qty || 0;
      const next = cur + delta;
      const copy = { ...prev };
      if (next <= 0) delete copy[item.id];
      else copy[item.id] = { item, qty: next };
      return copy;
    });
  }

  async function handleBookParcel(e: React.FormEvent) {
    e.preventDefault();
    if (!pickup || !pDrop || pBusy) return;
    setPBusy(true);
    const km = distKm(pickup.lat, pickup.lng, pDrop.lat, pDrop.lng);
    const rate = PARCEL_RATES[pVeh];
    const wt = Math.max(1, Number(pWeight) || 1);
    const fare = Math.round(rate.base + km * rate.perKm + wt * 2);
    const pOtp = String(Math.floor(1000 + Math.random() * 9000));
    const dOtp = String(Math.floor(1000 + Math.random() * 9000));

    await supabase.from("parcel_orders").insert({
      customer_id: profile.id,
      vehicle_type: pVeh,
      pickup_address: pickup.address,
      pickup_lat: pickup.lat,
      pickup_lng: pickup.lng,
      pickup_phone: pPickPhone.trim(),
      drop_address: pDrop.address,
      drop_lat: pDrop.lat,
      drop_lng: pDrop.lng,
      drop_phone: pDropPhone.trim(),
      goods_description: pGoods.trim(),
      weight_kg: wt,
      distance_km: km,
      fare_amount: fare,
      pickup_otp: pOtp,
      drop_otp: dOtp,
      status: "searching",
    });
    setPGoods("");
    setPDrop(null);
    setPDropQuery("");
    await loadData();
    setPBusy(false);
  }

  async function handlePlaceCommerceOrder() {
    if (!selectedShop || oBusy) return;
    const cartArr = Object.values(cart);
    if (cartArr.length === 0) return;
    setOBusy(true);
    const itemsTotal = cartArr.reduce((s, x) => s + x.qty * Number(x.item.price), 0);
    const deliveryFee = 25;
    const pOtp = String(Math.floor(1000 + Math.random() * 9000));
    const dOtp = String(Math.floor(1000 + Math.random() * 9000));

    await supabase.from("commerce_orders").insert({
      order_type: tab === "food" ? "food" : "grocery",
      customer_id: profile.id,
      merchant_id: selectedShop.id,
      items_json: cartArr.map((x) => ({
        item_id: x.item.id,
        name: x.item.name,
        qty: x.qty,
        price: Number(x.item.price),
      })),
      items_total: itemsTotal,
      delivery_fee: deliveryFee,
      total_amount: itemsTotal + deliveryFee,
      pickup_address: `${selectedShop.shop_name}, ${selectedShop.city_village}`,
      pickup_lat: selectedShop.shop_lat,
      pickup_lng: selectedShop.shop_lng,
      drop_address: orderDropAddr.trim() || pickup?.address || "Customer Location",
      drop_lat: pickup?.lat ?? selectedShop.shop_lat,
      drop_lng: pickup?.lng ?? selectedShop.shop_lng,
      pickup_otp: pOtp,
      drop_otp: dOtp,
      status: "placed",
    });
    setCart({});
    setSelectedShop(null);
    await loadData();
    setOBusy(false);
  }

  async function handleReorder(ord: CommerceOrder) {
    const pOtp = String(Math.floor(1000 + Math.random() * 9000));
    const dOtp = String(Math.floor(1000 + Math.random() * 9000));
    await supabase.from("commerce_orders").insert({
      order_type: ord.order_type,
      customer_id: profile.id,
      merchant_id: ord.merchant_id,
      items_json: ord.items_json,
      items_total: ord.items_total,
      delivery_fee: ord.delivery_fee,
      total_amount: ord.total_amount,
      pickup_address: ord.pickup_address,
      pickup_lat: ord.pickup_lat,
      pickup_lng: ord.pickup_lng,
      drop_address: ord.drop_address,
      drop_lat: ord.drop_lat,
      drop_lng: ord.drop_lng,
      pickup_otp: pOtp,
      drop_otp: dOtp,
      status: "placed",
    });
    await loadData();
  }

  // ---------------- RENDER PARCEL ----------------
  if (tab === "parcel") {
    const estKm = pickup && pDrop ? distKm(pickup.lat, pickup.lng, pDrop.lat, pDrop.lng) : 0;
    const estFare =
      pickup && pDrop
        ? Math.round(PARCEL_RATES[pVeh].base + estKm * PARCEL_RATES[pVeh].perKm + (Number(pWeight) || 1) * 2)
        : 0;

    return (
      <div className="space-y-4">
        <form onSubmit={handleBookParcel} className="rounded-3xl border border-emerald-500/25 bg-slate-900/90 p-5 space-y-3 text-xs">
          <h2 className="text-base font-black text-white flex items-center gap-2">
            <Package className="h-5 w-5 text-emerald-400" /> Book Parcel / Freight
          </h2>
          <p className="text-[11px] text-slate-400">Pickup: <b className="text-slate-200">{pickup?.address || "Detecting GPS..."}</b></p>

          <div className="relative">
            <input
              value={pDropQuery}
              onChange={(e) => {
                setPDropQuery(e.target.value);
                if (pDrop) setPDrop(null);
              }}
              required
              placeholder="Drop location (warehouse, flat, shop)..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
            />
            {pSuggs.length > 0 && (
              <div className="mt-1 max-h-44 overflow-y-auto rounded-xl border border-slate-700 bg-slate-950 divide-y divide-slate-800">
                {pSuggs.map((s, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setPDrop({ address: s.label, lat: s.lat, lng: s.lng });
                      setPDropQuery(s.label);
                      setPSuggs([]);
                    }}
                    className="w-full px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-900"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <input value={pPickPhone} onChange={(e) => setPPickPhone(e.target.value)} required placeholder="Pickup Phone *" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
            <input value={pDropPhone} onChange={(e) => setPDropPhone(e.target.value)} required placeholder="Drop / Receiver Phone *" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input value={pGoods} onChange={(e) => setPGoods(e.target.value)} required placeholder="Goods description (e.g. Box, Cement) *" className="col-span-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
            <input type="number" min="1" value={pWeight} onChange={(e) => setPWeight(e.target.value)} required placeholder="Weight (kg)" className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {PARCEL_VEHICLES.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setPVeh(v)}
                className={`rounded-xl border p-2 text-center ${
                  pVeh === v ? "border-emerald-400 bg-emerald-500/20 text-emerald-300" : "border-slate-800 bg-slate-950 text-slate-400"
                }`}
              >
                <div className="text-lg">{PARCEL_VEHICLE_META[v].emoji}</div>
                <div className="text-[10px] font-bold">{PARCEL_VEHICLE_META[v].label}</div>
              </button>
            ))}
          </div>

          <button type="submit" disabled={!pickup || !pDrop || pBusy} className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950 disabled:opacity-50">
            {pBusy ? "Booking..." : estFare > 0 ? `Book ${PARCEL_VEHICLE_META[pVeh].label} Parcel • ₹${estFare} (${estKm} km)` : "Select Drop Location"}
          </button>
        </form>

        <div className="space-y-2.5">
          {parcels.map((po) => (
            <div key={po.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-xs space-y-2">
              <div className="flex justify-between">
                <span className="font-bold uppercase text-emerald-400">{po.vehicle_type} • {po.status.replace(/_/g, " ")}</span>
                <span className="font-black text-white">₹{po.fare_amount}</span>
              </div>
              <p className="text-slate-300">{po.goods_description} ({po.weight_kg} kg)</p>
              <p className="text-slate-400 truncate">From: {po.pickup_address}</p>
              <p className="text-slate-400 truncate">To: {po.drop_address}</p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/30 p-2 text-center">
                  <span className="block text-[10px] text-emerald-300">Pickup OTP</span>
                  <span className="font-mono text-sm font-black text-emerald-400">{po.pickup_otp}</span>
                </div>
                <div className="rounded-xl border border-amber-500/30 bg-amber-950/30 p-2 text-center">
                  <span className="block text-[10px] text-amber-300">Drop OTP</span>
                  <span className="font-mono text-sm font-black text-amber-400">{po.drop_otp}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ---------------- RENDER FOOD / GROCERY ----------------
  const cartItems = Object.values(cart);
  const cartQty = cartItems.reduce((s, x) => s + x.qty, 0);
  const cartTotal = cartItems.reduce((s, x) => s + x.qty * Number(x.item.price), 0);

  return (
    <div className="space-y-4 pb-20">
      {loading ? (
        <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-emerald-400" /></div>
      ) : selectedShop ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-2xl border border-emerald-500/25 bg-slate-900 p-4">
            <div>
              <h2 className="text-base font-black text-white">{selectedShop.shop_name}</h2>
              <p className="text-xs text-slate-400">{selectedShop.city_village} • Open Now</p>
            </div>
            <button type="button" onClick={() => setSelectedShop(null)} className="rounded-xl border border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-300">
              All Shops
            </button>
          </div>

          <input
            value={orderDropAddr}
            onChange={(e) => setOrderDropAddr(e.target.value)}
            placeholder="Delivery Address..."
            className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs text-white"
          />

          <div className="grid gap-3 sm:grid-cols-2">
            {shopItems.map((it) => {
              const q = cart[it.id]?.qty || 0;
              return (
                <div key={it.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {it.image_url && <img src={it.image_url} alt={it.name} className="h-12 w-12 rounded-xl object-cover shrink-0"/>}
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">{it.name}</p>
                      <p className="text-xs font-bold text-emerald-400">₹{it.price} · {it.unit}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {q > 0 ? (
                      <>
                        <button type="button" onClick={() => updateCart(it, -1)} className="h-7 w-7 rounded-lg border border-slate-700 bg-slate-950 flex items-center justify-center text-white"><Minus className="h-3 w-3"/></button>
                        <span className="text-xs font-black text-white w-4 text-center">{q}</span>
                        <button type="button" onClick={() => updateCart(it, 1)} className="h-7 w-7 rounded-lg bg-emerald-500 flex items-center justify-center text-slate-950"><Plus className="h-3 w-3"/></button>
                      </>
                    ) : (
                      <button type="button" onClick={() => updateCart(it, 1)} className="rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-black text-slate-950">Add</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {cartQty > 0 && (
            <div className="fixed bottom-4 inset-x-4 mx-auto max-w-xl z-40 rounded-2xl border border-emerald-400/50 bg-slate-900 p-3.5 shadow-2xl flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-black text-white flex items-center gap-1.5"><ShoppingCart className="h-4 w-4 text-emerald-400"/> {cartQty} Items • ₹{cartTotal} + ₹25 Del.</p>
                <p className="text-[11px] text-emerald-400 font-bold">Total Bill: ₹{cartTotal + 25}</p>
              </div>
              <button type="button" disabled={oBusy} onClick={() => void handlePlaceCommerceOrder()} className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-black text-slate-950">
                {oBusy ? "Ordering..." : "Place Order"}
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="rounded-3xl border border-emerald-500/25 bg-slate-900/90 p-5 space-y-3">
            <h2 className="text-base font-black text-white flex items-center gap-2">
              {tab === "food" ? <UtensilsCrossed className="h-5 w-5 text-emerald-400" /> : <ShoppingBag className="h-5 w-5 text-emerald-400" />}
              Nearby Open {tab === "food" ? "Food & Restaurants" : "Grocery & Vegetable Shops"} ({shops.length})
            </h2>
            {shops.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">No open &amp; approved {tab} shops online nearby right now.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {shops.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => void openShop(s)}
                    className="rounded-2xl border border-slate-800 bg-slate-950 p-3.5 text-left hover:border-emerald-500/50 flex items-center gap-3"
                  >
                    {s.shop_image_url ? (
                      <img src={s.shop_image_url} alt={s.shop_name} className="h-14 w-14 rounded-xl object-cover shrink-0"/>
                    ) : (
                      <div className="h-14 w-14 rounded-xl bg-emerald-500/15 flex items-center justify-center text-emerald-400 shrink-0"><Store className="h-6 w-6"/></div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-black text-white truncate">{s.shop_name}</p>
                      <p className="text-[11px] text-slate-400 truncate">{s.city_village}, {s.district}</p>
                      <span className="mt-1 inline-block rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">Open • Order Now</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Orders & Reorder History */}
          {orders.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-400">Your {tab} Orders</h3>
              {orders.map((ord) => (
                <div key={ord.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-xs space-y-2">
                  <div className="flex justify-between items-center">
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                      {ord.status.replace(/_/g, " ")}
                    </span>
                    <span className="font-black text-white">₹{ord.total_amount}</span>
                  </div>
                  <p className="text-slate-300">{(ord.items_json || []).map((x) => `${x.qty}x ${x.name}`).join(", ")}</p>
                  {ord.status !== "completed" && ord.status !== "cancelled" && (
                    <div className="rounded-xl border border-amber-500/35 bg-amber-950/30 p-2.5 flex items-center justify-between">
                      <span className="text-amber-200 font-bold">Drop Verification OTP (Share at delivery)</span>
                      <span className="font-mono text-lg font-black text-amber-300 tracking-widest">{ord.drop_otp}</span>
                    </div>
                  )}
                  {(ord.status === "delivered" || ord.status === "completed") && (
                    <div className="flex items-center justify-between pt-1">
                      <span className="inline-flex items-center gap-1 text-emerald-400 font-bold"><CheckCircle2 className="h-3.5 w-3.5"/> Delivered</span>
                      <button type="button" onClick={() => void handleReorder(ord)} className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 font-bold text-emerald-300">
                        <RotateCcw className="h-3 w-3"/> Reorder
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
