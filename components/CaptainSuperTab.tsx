"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Navigation,
  Package,
  ShoppingBag,
} from "lucide-react";
import { getGoogleMapsNavUrl } from "@/lib/maps";
import {
  supabase,
  type CommerceOrder,
  type Merchant,
  type ParcelOrder,
  type Profile,
} from "@/lib/supabase";

interface Props {
  tab: "deliveries" | "floating";
  profile: Profile;
}

export default function CaptainSuperTab({ tab, profile }: Props) {
  const [parcels, setParcels] = useState<ParcelOrder[]>([]);
  const [orders, setOrders] = useState<CommerceOrder[]>([]);
  const [merchants, setMerchants] = useState<Record<string, Merchant>>({});
  const [otpVal, setOtpVal] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [ratingTarget, setRatingTarget] = useState<CommerceOrder | null>(null);
  const [custStars, setCustStars] = useState(5);
  const [merchStars, setMerchStars] = useState(5);

  const loadAll = useCallback(async () => {
    const [{ data: pData }, { data: oData }] = await Promise.all([
      supabase
        .from("parcel_orders")
        .select("*")
        .or(`status.eq.searching,rider_id.eq.${profile.id}`)
        .order("created_at", { ascending: false })
        .limit(30),
      supabase
        .from("commerce_orders")
        .select("*")
        .or(`status.eq.ready_for_pickup,rider_id.eq.${profile.id}`)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

    const pList = ((pData as ParcelOrder[]) ?? []).filter(
      (p) => p.rider_id === profile.id || (p.status === "searching" && p.vehicle_type === profile.vehicle_type)
    );
    setParcels(pList);

    const oList = (oData as CommerceOrder[]) ?? [];
    setOrders(oList);

    const mIds = [...new Set(oList.map((o) => o.merchant_id).filter(Boolean))];
    if (mIds.length > 0) {
      const { data: ms } = await supabase.from("merchants").select("*").in("id", mIds);
      const map: Record<string, Merchant> = {};
      (ms ?? []).forEach((m: any) => {
        map[m.id] = m as Merchant;
      });
      setMerchants(map);
    }
  }, [profile.id, profile.vehicle_type]);

  useEffect(() => {
    void loadAll();
    const ch = supabase
      .channel(`cap-super-${profile.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "parcel_orders" }, () => void loadAll())
      .on("postgres_changes", { event: "*", schema: "public", table: "commerce_orders" }, () => void loadAll())
      .subscribe();
    const poll = setInterval(() => void loadAll(), 4000);
    return () => {
      clearInterval(poll);
      supabase.removeChannel(ch);
    };
  }, [loadAll, profile.id]);

  // Floating Cash Summary (limit ₹1000)
  const floatingOrders = orders.filter(
    (o) =>
      o.rider_id === profile.id &&
      Number(o.cash_collected_by_rider || 0) > 0 &&
      o.rider_settlement_status !== "settled"
  );
  const floatingTotal = floatingOrders.reduce((s, o) => s + Number(o.cash_collected_by_rider || 0), 0);
  const overFloatingLimit = floatingTotal >= 1000;

  // ---------------- PARCEL ACTIONS ----------------
  async function acceptParcel(p: ParcelOrder) {
    setErr(null);
    await supabase
      .from("parcel_orders")
      .update({ rider_id: profile.id, status: "accepted" })
      .eq("id", p.id)
      .eq("status", "searching");
    await loadAll();
  }

  async function stepParcel(p: ParcelOrder, next: ParcelOrder["status"], checkOtp?: string) {
    setErr(null);
    if (checkOtp !== undefined && otpVal.trim() !== checkOtp) {
      setErr("Invalid OTP!");
      return;
    }
    setOtpVal("");
    await supabase
      .from("parcel_orders")
      .update({
        status: next,
        ...(next === "delivered" ? { delivered_at: new Date().toISOString() } : {}),
      })
      .eq("id", p.id);
    await loadAll();
  }

  // ---------------- COMMERCE (FOOD / GROCERY) ACTIONS ----------------
  async function acceptCommerce(o: CommerceOrder) {
    if (overFloatingLimit) {
      setErr("Floating cash ₹1,000 limit reached! Settle with Merchant first.");
      return;
    }
    setErr(null);
    await supabase
      .from("commerce_orders")
      .update({ rider_id: profile.id, status: "rider_assigned" })
      .eq("id", o.id)
      .eq("status", "ready_for_pickup");
    await loadAll();
  }

  async function verifyCommercePickup(o: CommerceOrder) {
    setErr(null);
    if (otpVal.trim() !== o.pickup_otp) {
      setErr("Wrong Merchant Pickup OTP!");
      return;
    }
    setOtpVal("");
    await supabase.from("commerce_orders").update({ status: "picked_up" }).eq("id", o.id);
    await loadAll();
  }

  async function verifyCommerceDrop(o: CommerceOrder) {
    setErr(null);
    if (otpVal.trim() !== o.drop_otp) {
      setErr("Wrong Customer Drop OTP!");
      return;
    }
    setOtpVal("");
    await supabase
      .from("commerce_orders")
      .update({ status: "delivered", delivered_at: new Date().toISOString() })
      .eq("id", o.id);
    await loadAll();
  }

  async function handleCommercePayment(o: CommerceOrder, mode: "upi_merchant" | "cash_to_rider") {
    await supabase
      .from("commerce_orders")
      .update({
        payment_mode: mode,
        ...(mode === "cash_to_rider"
          ? {
              cash_collected_by_rider: Number(o.items_total || 0),
              rider_settlement_status: "floating",
            }
          : {}),
      })
      .eq("id", o.id);
    await loadAll();
  }

  async function handleDeliveryFareReceived(o: CommerceOrder) {
    await supabase
      .from("commerce_orders")
      .update({ status: "completed", delivery_fee_paid: true })
      .eq("id", o.id);
    setRatingTarget(o);
    await loadAll();
  }

  async function submitTwoRatings() {
    if (!ratingTarget) return;
    await supabase
      .from("commerce_orders")
      .update({ customer_rating: custStars, merchant_rating: merchStars })
      .eq("id", ratingTarget.id);
    setRatingTarget(null);
    await loadAll();
  }

  // ---------------- RENDER FLOATING CASH TAB ----------------
  if (tab === "floating") {
    return (
      <div className="space-y-4">
        <div className={`rounded-3xl border p-5 text-center space-y-2 ${overFloatingLimit ? "border-red-500/50 bg-red-500/10" : "border-emerald-500/30 bg-slate-900"}`}>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Floating Cash Balance (Limit ₹1,000)</p>
          <p className={`font-mono text-3xl font-black ${overFloatingLimit ? "text-red-400" : "text-emerald-400"}`}>₹{floatingTotal}</p>
          {overFloatingLimit && (
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-red-300">
              <AlertTriangle className="h-4 w-4"/> Limit ₹1,000 reached! Transfer cash to Shop &amp; get Merchant confirmation.
            </p>
          )}
        </div>

        {floatingOrders.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center text-xs text-slate-400">
            No pending floating cash.
          </div>
        ) : (
          <div className="space-y-2.5">
            {floatingOrders.map((o) => {
              const m = merchants[o.merchant_id];
              return (
                <div key={o.id} className="rounded-2xl border border-amber-500/35 bg-slate-900 p-4 text-xs space-y-2">
                  <div className="flex justify-between">
                    <span className="font-bold text-white">{m?.shop_name || "Shop"} ({m?.phone || ""})</span>
                    <span className="font-black text-amber-300">₹{o.cash_collected_by_rider}</span>
                  </div>
                  <p className="text-slate-400">Status: {o.rider_settlement_status === "pending_confirm" ? "Waiting Merchant Confirm" : "Floating Cash"}</p>
                  {m?.upi_id && <p className="font-mono text-[11px] text-emerald-300">Merchant UPI: {m.upi_id}</p>}
                  {o.rider_settlement_status === "floating" && (
                    <button
                      type="button"
                      onClick={async () => {
                        await supabase.from("commerce_orders").update({ rider_settlement_status: "pending_confirm" }).eq("id", o.id);
                        await loadAll();
                      }}
                      className="w-full rounded-xl bg-emerald-500 py-2 font-black text-slate-950"
                    >
                      Mark Cash Paid / Transferred to Merchant
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ---------------- RENDER DELIVERIES TAB (PARCEL + FOOD/GROCERY) ----------------
  const activeParcels = parcels.filter((p) => p.rider_id === profile.id && !["delivered", "cancelled"].includes(p.status));
  const incomingParcels = parcels.filter((p) => p.status === "searching" && !p.rider_id);

  const activeCommerce = orders.filter((o) => o.rider_id === profile.id && !["completed", "cancelled"].includes(o.status));
  const incomingCommerce = orders.filter((o) => o.status === "ready_for_pickup" && !o.rider_id);

  return (
    <div className="space-y-5">
      {err && <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">{err}</p>}

      {overFloatingLimit && (
        <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-3 text-xs font-bold text-red-300 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0"/> Floating Cash ₹{floatingTotal} ≥ ₹1,000! Settle with Merchant before accepting new Food/Grocery orders.
        </div>
      )}

      {/* Active Food / Grocery Deliveries */}
      {activeCommerce.map((o) => {
        const m = merchants[o.merchant_id];
        const mUpi = m?.upi_id;
        const payUri = mUpi
          ? `upi://pay?pa=${encodeURIComponent(mUpi)}&pn=${encodeURIComponent(m.shop_name)}&am=${Number(o.items_total).toFixed(2)}&cu=INR&tn=CRWO+Order`
          : "";
        return (
          <div key={o.id} className="rounded-3xl border border-emerald-500/40 bg-slate-900 p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center">
              <span className="rounded-full bg-emerald-500/15 px-3 py-1 font-black uppercase text-emerald-300">{o.order_type} • {o.status.replace(/_/g, " ")}</span>
              <span className="text-base font-black text-emerald-400">Del. Fee ₹{o.delivery_fee}</span>
            </div>
            <p className="text-slate-200 font-bold">{m?.shop_name || "Shop"} → {o.drop_address}</p>
            <p className="text-slate-400">Items Bill: ₹{o.items_total} ({(o.items_json || []).map((x) => `${x.qty}x ${x.name}`).join(", ")})</p>

            {o.status === "rider_assigned" && (
              <div className="space-y-2">
                <a href={getGoogleMapsNavUrl(Number(o.pickup_lat || 0), Number(o.pickup_lng || 0))} target="_blank" rel="noopener noreferrer" className="block w-full rounded-xl border border-sky-500/40 bg-sky-500/15 py-2 text-center font-bold text-sky-300">
                  <Navigation className="inline h-3.5 w-3.5 mr-1"/> Navigate to Shop
                </a>
                <div className="flex gap-2">
                  <input value={otpVal} onChange={(e) => setOtpVal(e.target.value)} maxLength={4} placeholder="Merchant Pickup OTP" className="flex-1 rounded-xl border border-emerald-500/40 bg-slate-950 px-3 py-2 text-center font-mono text-base font-black text-white"/>
                  <button type="button" onClick={() => void verifyCommercePickup(o)} className="rounded-xl bg-emerald-500 px-4 font-black text-slate-950">Verify &amp; Pickup</button>
                </div>
              </div>
            )}

            {o.status === "picked_up" && (
              <div className="space-y-2">
                <a href={getGoogleMapsNavUrl(Number(o.drop_lat || 0), Number(o.drop_lng || 0))} target="_blank" rel="noopener noreferrer" className="block w-full rounded-xl border border-sky-500/40 bg-sky-500/15 py-2 text-center font-bold text-sky-300">
                  <Navigation className="inline h-3.5 w-3.5 mr-1"/> Navigate to Customer
                </a>
                <div className="flex gap-2">
                  <input value={otpVal} onChange={(e) => setOtpVal(e.target.value)} maxLength={4} placeholder="Customer Drop OTP" className="flex-1 rounded-xl border border-amber-500/40 bg-slate-950 px-3 py-2 text-center font-mono text-base font-black text-white"/>
                  <button type="button" onClick={() => void verifyCommerceDrop(o)} className="rounded-xl bg-amber-400 px-4 font-black text-slate-950">Verify &amp; Deliver</button>
                </div>
              </div>
            )}

            {o.status === "delivered" && o.payment_mode === "pending" && (
              <div className="rounded-2xl border border-emerald-500/35 bg-slate-950 p-4 text-center space-y-3">
                <p className="font-bold text-emerald-300">Collect Items Bill ₹{o.items_total} for {m?.shop_name}</p>
                {mUpi && (
                  <>
                    <img src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(payUri)}`} alt="Merchant QR" className="mx-auto h-40 w-40 rounded-xl bg-white p-2"/>
                    <p className="font-mono text-slate-300">{mUpi}</p>
                  </>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => void handleCommercePayment(o, "upi_merchant")} className="rounded-xl bg-emerald-500 py-2.5 font-black text-slate-950">
                    <CheckCircle2 className="inline h-3.5 w-3.5 mr-1"/> UPI Paid
                  </button>
                  <button type="button" onClick={() => void handleCommercePayment(o, "cash_to_rider")} className="rounded-xl border border-amber-400/50 bg-amber-400/15 py-2.5 font-black text-amber-300">
                    <Banknote className="inline h-3.5 w-3.5 mr-1"/> Cash Collected
                  </button>
                </div>
              </div>
            )}

            {o.status === "delivered" && o.payment_mode !== "pending" && (
              <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3 text-center space-y-2">
                <p className="text-amber-200 font-bold">
                  {o.delivery_fee_paid ? "Merchant paid Delivery Fee!" : `Waiting Merchant Delivery Fee (₹${o.delivery_fee})`}
                </p>
                <button type="button" onClick={() => void handleDeliveryFareReceived(o)} className="w-full rounded-xl bg-emerald-500 py-2.5 font-black text-slate-950">
                  Delivery Fare Received (Complete &amp; Rate)
                </button>
              </div>
            )}
          </div>
        );
      })}

      {/* Active Parcels */}
      {activeParcels.map((p) => (
        <div key={p.id} className="rounded-3xl border border-sky-500/35 bg-slate-900 p-5 space-y-3 text-xs">
          <div className="flex justify-between">
            <span className="font-black uppercase text-sky-300">PARCEL • {p.status.replace(/_/g, " ")}</span>
            <span className="font-black text-emerald-400">₹{p.fare_amount}</span>
          </div>
          <p className="text-white font-bold">{p.goods_description} ({p.weight_kg} kg)</p>
          <p className="text-slate-400">Pickup: {p.pickup_address} ({p.pickup_phone})</p>
          <p className="text-slate-400">Drop: {p.drop_address} ({p.drop_phone})</p>
          {p.status === "accepted" && (
            <button type="button" onClick={() => void stepParcel(p, "arrived_pickup")} className="w-full rounded-xl bg-amber-400 py-2.5 font-black text-slate-950">Arrived at Pickup</button>
          )}
          {p.status === "arrived_pickup" && (
            <div className="flex gap-2">
              <input value={otpVal} onChange={(e) => setOtpVal(e.target.value)} maxLength={4} placeholder="Pickup OTP" className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-center font-mono font-black text-white"/>
              <button type="button" onClick={() => void stepParcel(p, "picked_up", p.pickup_otp)} className="rounded-xl bg-emerald-500 px-4 font-black text-slate-950">Verify Pickup</button>
            </div>
          )}
          {p.status === "picked_up" && (
            <div className="flex gap-2">
              <input value={otpVal} onChange={(e) => setOtpVal(e.target.value)} maxLength={4} placeholder="Drop OTP" className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-center font-mono font-black text-white"/>
              <button type="button" onClick={() => void stepParcel(p, "delivered", p.drop_otp)} className="rounded-xl bg-emerald-500 px-4 font-black text-slate-950">Verify &amp; Deliver</button>
            </div>
          )}
        </div>
      ))}

      {/* Incoming Food/Grocery Orders */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-extrabold uppercase text-slate-400 flex items-center gap-1.5">
          <ShoppingBag className="h-4 w-4 text-emerald-400"/> Incoming Food &amp; Grocery Deliveries ({incomingCommerce.length})
        </h3>
        {incomingCommerce.map((o) => (
          <div key={o.id} className="rounded-2xl border border-emerald-500/30 bg-slate-900 p-4 text-xs space-y-2">
            <div className="flex justify-between">
              <span className="font-bold uppercase text-emerald-300">{o.order_type} Order</span>
              <span className="font-black text-emerald-400">Fee ₹{o.delivery_fee}</span>
            </div>
            <p className="text-white">{o.pickup_address} → {o.drop_address}</p>
            <button type="button" disabled={overFloatingLimit} onClick={() => void acceptCommerce(o)} className="w-full rounded-xl bg-emerald-500 py-2 font-black text-slate-950 disabled:opacity-50">
              Accept {o.order_type} Delivery
            </button>
          </div>
        ))}
      </div>

      {/* Incoming Parcels */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-extrabold uppercase text-slate-400 flex items-center gap-1.5">
          <Package className="h-4 w-4 text-sky-400"/> Incoming {profile.vehicle_type?.toUpperCase()} Parcels ({incomingParcels.length})
        </h3>
        {incomingParcels.map((p) => (
          <div key={p.id} className="rounded-2xl border border-sky-500/30 bg-slate-900 p-4 text-xs space-y-2">
            <div className="flex justify-between">
              <span className="font-bold uppercase text-sky-300">{p.vehicle_type} Parcel • {p.weight_kg} kg</span>
              <span className="font-black text-emerald-400">₹{p.fare_amount}</span>
            </div>
            <p className="text-slate-300">{p.goods_description}</p>
            <p className="text-slate-400">{p.pickup_address} → {p.drop_address}</p>
            <button type="button" onClick={() => void acceptParcel(p)} className="w-full rounded-xl bg-sky-400 py-2 font-black text-slate-950">
              Accept Parcel
            </button>
          </div>
        ))}
      </div>

      {/* 2-Category Rating Modal (Customer + Merchant) */}
      {ratingTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-amber-500/35 bg-slate-900 p-6 text-center space-y-4">
            <h3 className="text-base font-black text-white">Rate Customer &amp; Merchant</h3>
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-slate-300">Customer Rating</p>
              <div className="flex justify-center gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" onClick={() => setCustStars(n)} className={`h-9 w-9 rounded-xl border font-black ${custStars >= n ? "border-amber-400 bg-amber-400 text-slate-950" : "border-slate-700 bg-slate-950 text-slate-400"}`}>★</button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-slate-300">Merchant / Shop Rating</p>
              <div className="flex justify-center gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" onClick={() => setMerchStars(n)} className={`h-9 w-9 rounded-xl border font-black ${merchStars >= n ? "border-amber-400 bg-amber-400 text-slate-950" : "border-slate-700 bg-slate-950 text-slate-400"}`}>★</button>
                ))}
              </div>
            </div>
            <button type="button" onClick={() => void submitTwoRatings()} className="w-full rounded-xl bg-emerald-500 py-3 text-xs font-black text-slate-950">
              Submit Ratings
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
