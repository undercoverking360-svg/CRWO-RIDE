"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  DEFAULT_FOOD_SETTINGS,
  type FloatingCashLedgerRow,
  type FoodCodAutoscanRow,
  type FoodSettings,
  type MerchantRow,
} from "@/lib/food";

interface Props {
  adminId: string;
  onToast: (msg: string) => void;
}

interface RiderAdminRow {
  id: string;
  full_name: string;
  phone: string;
  food_floating_cash_limit?: number | null;
  food_cod_blocked?: boolean;
  food_id_blocked?: boolean;
  food_blocked_reason?: string | null;
}

function fmtDateTime(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

function settledLabel(v?: string | null): string {
  if (v === "company") return "Company (Floating Cash)";
  if (v === "customer") return "By Customer";
  if (v === "rider_hand_cash") return "By Rider (In-Hand Cash)";
  return "Unpaid";
}

interface FoodOrderAdminRow {
  id: string;
  order_code?: string | null;
  food_order_num?: number | null;
  merchant_id?: string | null;
  rider_id?: string | null;
  status: string;
  total_amount?: number | null;
  payment_mode?: string | null;
  pickup_otp?: string | null;
  drop_otp?: string | null;
  created_at?: string | null;
  picked_up_at?: string | null;
  delivered_at?: string | null;
  expected_prep_min?: number | null;
  estimated_delivery_min?: number | null;
  distance_km?: number | null;
  cancel_reason?: string | null;
  cancelled_by?: string | null;
  rider_issue_type?: string | null;
  transfer_count?: number | null;
  accident_lat?: number | null;
  accident_lng?: number | null;
}

export default function FoodAdminSection({ adminId, onToast }: Props) {
  const [merchants, setMerchants] = useState<MerchantRow[]>([]);
  const [ledger, setLedger] = useState<FloatingCashLedgerRow[]>([]);
  const [autoscan, setAutoscan] = useState<FoodCodAutoscanRow[]>([]);
  const [foodOrders, setFoodOrders] = useState<FoodOrderAdminRow[]>([]);
  const [orderFilter, setOrderFilter] = useState<"all" | "live" | "delivered" | "cancelled">("all");
  const [orderSearch, setOrderSearch] = useState("");
  const [settings, setSettings] = useState<FoodSettings>(DEFAULT_FOOD_SETTINGS);
  const [ridersList, setRidersList] = useState<RiderAdminRow[]>([]);

  // Section 1: Auto-Scan by Order ID
  const [scanQuery, setScanQuery] = useState("");
  const [scanFilter, setScanFilter] = useState<"all" | "unpaid" | "paid" | "overdue3" | "overdue6">("all");
  const [busyOrderId, setBusyOrderId] = useState("");
  const [busyRiderId, setBusyRiderId] = useState("");

  // Section 2: Restaurant COD Floating Cash
  const [restDropdownId, setRestDropdownId] = useState("all");
  const [restSearch, setRestSearch] = useState("");
  const [restPendingOnly, setRestPendingOnly] = useState(true);

  // Section 3: Rider Food Floating Cash Record
  const [riderDropdownId, setRiderDropdownId] = useState("all");
  const [riderSearch, setRiderSearch] = useState("");

  // Weekly Company -> Restaurant Payout form (UTR + UPI Screenshot)
  const [clearMerchantId, setClearMerchantId] = useState("");
  const [clearRiderId, setClearRiderId] = useState("");
  const [clearCompany, setClearCompany] = useState("CRWO");
  const [clearAmount, setClearAmount] = useState("");
  const [clearUtr, setClearUtr] = useState("");
  const [clearProofFile, setClearProofFile] = useState<File | null>(null);
  const [clearBusy, setClearBusy] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadAll = useCallback(async () => {
    const [mRes, lRes, sRes, rRes, scanRes, ordRes] = await Promise.all([
      supabase.from("merchants").select("*").order("shop_name", { ascending: true }),
      supabase
        .from("food_floating_cash_ledger")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500),
      supabase.from("food_settings").select("*").eq("id", "default").maybeSingle(),
      supabase
        .from("profiles")
        .select("id, full_name, phone, food_floating_cash_limit, food_cod_blocked, food_id_blocked, food_blocked_reason")
        .eq("role", "rider")
        .order("full_name", { ascending: true }),
      supabase.rpc("admin_get_food_cod_autoscan", {
        p_merchant_id: null,
        p_rider_id: null,
      }),
      supabase
        .from("commerce_orders")
        .select("id, order_code, food_order_num, merchant_id, rider_id, status, total_amount, payment_mode, pickup_otp, drop_otp, created_at, picked_up_at, delivered_at, expected_prep_min, estimated_delivery_min, distance_km, cancel_reason, cancelled_by, rider_issue_type, transfer_count, accident_lat, accident_lng")
        .eq("order_type", "food")
        .order("created_at", { ascending: false })
        .limit(200),
    ]);
    if (mRes.data) setMerchants(mRes.data as MerchantRow[]);
    if (lRes.data) setLedger(lRes.data as FloatingCashLedgerRow[]);
    if (sRes.data) setSettings(sRes.data as FoodSettings);
    if (rRes.data) setRidersList(rRes.data as RiderAdminRow[]);
    if (!scanRes.error && Array.isArray(scanRes.data)) {
      setAutoscan(scanRes.data as FoodCodAutoscanRow[]);
    }
    if (ordRes.data) setFoodOrders(ordRes.data as FoodOrderAdminRow[]);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const merchantMap = useMemo(() => {
    const m: Record<string, MerchantRow> = {};
    merchants.forEach((x) => {
      m[x.id] = x;
    });
    return m;
  }, [merchants]);

  const riderMap = useMemo(() => {
    const m: Record<string, RiderAdminRow> = {};
    ridersList.forEach((x) => {
      m[x.id] = x;
    });
    return m;
  }, [ridersList]);

  const netDueByMerchant = useMemo(() => {
    const totals: Record<string, number> = {};
    autoscan.forEach((r) => {
      if (r.merchant_id) totals[r.merchant_id] = (totals[r.merchant_id] || 0) + Number(r.rest_remaining_due ?? r.remaining_due ?? 0);
    });
    return totals;
  }, [autoscan]);

  const netDueByRider = useMemo(() => {
    const totals: Record<string, number> = {};
    ledger.forEach((r) => {
      if (!r.rider_id || r.entry_type === "company_merchant_payout") return;
      const delta = r.entry_type === "cod_collected" ? Number(r.amount) : -Number(r.amount);
      totals[r.rider_id] = (totals[r.rider_id] || 0) + delta;
    });
    return totals;
  }, [ledger]);

  // Top KPI Metrics
  const kpis = useMemo(() => {
    const totalOutstanding = autoscan.reduce((s, r) => s + Number(r.remaining_due || 0), 0);
    const unpaidRows = autoscan.filter((r) => r.payment_status === "unpaid" && Number(r.remaining_due || 0) > 0);
    const overdue3 = unpaidRows.filter((r) => Number(r.passed_days || 0) >= 3);
    const overdue6 = unpaidRows.filter((r) => Number(r.passed_days || 0) >= 6);
    const paidCount = autoscan.filter((r) => r.payment_status === "paid").length;
    return { totalOutstanding, unpaidCount: unpaidRows.length, overdue3: overdue3.length, overdue6: overdue6.length, paidCount };
  }, [autoscan]);

  // Filtered Autoscan rows
  const filteredAutoscan = useMemo(() => {
    const q = scanQuery.trim().toLowerCase();
    return autoscan.filter((r) => {
      const isUnpaid = r.payment_status === "unpaid" && Number(r.remaining_due || 0) > 0;
      if (scanFilter === "unpaid" && !isUnpaid) return false;
      if (scanFilter === "paid" && r.payment_status !== "paid") return false;
      if (scanFilter === "overdue3" && !(isUnpaid && r.passed_days >= 3)) return false;
      if (scanFilter === "overdue6" && !(isUnpaid && r.passed_days >= 6)) return false;
      if (!q) return true;
      return (
        String(r.order_code || "").toLowerCase().includes(q) ||
        String(r.order_id || "").toLowerCase().includes(q) ||
        String(r.rider_name || "").toLowerCase().includes(q) ||
        String(r.rider_phone || "").toLowerCase().includes(q) ||
        String(r.merchant_name || "").toLowerCase().includes(q) ||
        String(r.merchant_phone || "").toLowerCase().includes(q) ||
        String(r.utr_no || "").toLowerCase().includes(q)
      );
    });
  }, [autoscan, scanQuery, scanFilter]);

  // Filtered Restaurant Dropdown & History
  const matchingMerchants = useMemo(() => {
    const q = restSearch.trim().toLowerCase();
    if (!q) return merchants;
    return merchants.filter(
      (m) =>
        m.shop_name.toLowerCase().includes(q) ||
        (m.phone || "").toLowerCase().includes(q) ||
        (m.owner_name || "").toLowerCase().includes(q)
    );
  }, [merchants, restSearch]);

  const restaurantCodRows = useMemo(() => {
    const q = restSearch.trim().toLowerCase();
    return autoscan.filter((r) => {
      if (restDropdownId !== "all" && r.merchant_id !== restDropdownId) return false;
      if (restPendingOnly && !((r.rest_payment_status || r.payment_status) === "unpaid" && Number(r.rest_remaining_due ?? r.remaining_due ?? 0) > 0)) return false;
      if (!q) return true;
      return (
        r.merchant_name.toLowerCase().includes(q) ||
        r.merchant_phone.toLowerCase().includes(q) ||
        String(r.order_code || "").toLowerCase().includes(q) ||
        r.rider_name.toLowerCase().includes(q)
      );
    });
  }, [autoscan, restDropdownId, restSearch, restPendingOnly]);

  // Filtered Rider Dropdown & Ledger History
  const matchingRiders = useMemo(() => {
    const q = riderSearch.trim().toLowerCase();
    if (!q) return ridersList;
    return ridersList.filter(
      (r) =>
        (r.full_name || "").toLowerCase().includes(q) ||
        (r.phone || "").toLowerCase().includes(q)
    );
  }, [ridersList, riderSearch]);

  const riderLedgerRows = useMemo(() => {
    const q = riderSearch.trim().toLowerCase();
    return ledger.filter((row) => {
      if (riderDropdownId !== "all" && row.rider_id !== riderDropdownId) return false;
      if (!q) return true;
      const rd = row.rider_id ? riderMap[row.rider_id] : null;
      const mc = merchantMap[row.merchant_id];
      return (
        String(rd?.full_name || "").toLowerCase().includes(q) ||
        String(rd?.phone || "").toLowerCase().includes(q) ||
        String(mc?.shop_name || "").toLowerCase().includes(q) ||
        String(row.utr_no || "").toLowerCase().includes(q) ||
        String(row.note || "").toLowerCase().includes(q)
      );
    });
  }, [ledger, riderDropdownId, riderSearch, riderMap, merchantMap]);

  const selectedRiderObj = riderDropdownId !== "all" ? riderMap[riderDropdownId] : null;

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const { error } = await supabase.from("food_settings").upsert({
        id: "default",
        floating_cash_limit: Number(settings.floating_cash_limit) || 500,
        pickup_per_km: Number(settings.pickup_per_km) || 5,
        drop_per_km: Number(settings.drop_per_km) || 10,
        cod_deadline_days: Number(settings.cod_deadline_days) || 3,
        updated_at: new Date().toISOString(),
      });
      if (error) {
        onToast(error.message);
        return;
      }
      onToast("Food Floating Cash & Rate settings saved!");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleToggleApprove = async (m: MerchantRow) => {
    const { error } = await supabase
      .from("merchants")
      .update({ is_approved: !m.is_approved, updated_at: new Date().toISOString() })
      .eq("id", m.id);
    if (error) {
      onToast(error.message);
      return;
    }
    onToast(`${m.shop_name} ${!m.is_approved ? "APPROVED" : "BLOCKED"}`);
    void loadAll();
  };

  const handleSetRiderBlock = async (
    riderId: string,
    codBlocked: boolean,
    idBlocked: boolean,
    reason?: string
  ) => {
    if (!riderId) return;
    setBusyRiderId(riderId);
    try {
      const { error } = await supabase.rpc("admin_set_rider_food_block", {
        p_rider_id: riderId,
        p_cod_blocked: codBlocked,
        p_id_blocked: idBlocked,
        p_reason:
          reason ||
          (idBlocked
            ? "Food ID blocked due to unpaid COD floating cash (6+ days)"
            : codBlocked
            ? "COD orders blocked until overdue floating cash (3+ days) is cleared"
            : null),
      });
      if (error) throw error;
      const rName = riderMap[riderId]?.full_name || "Rider";
      onToast(
        idBlocked
          ? `${rName}: Food ID BLOCKED`
          : codBlocked
          ? `${rName}: COD BLOCKED until cleared`
          : `${rName}: Blocks cleared — active!`
      );
      await loadAll();
    } catch (e: unknown) {
      onToast(e instanceof Error ? e.message : "Failed to update block status.");
    } finally {
      setBusyRiderId("");
    }
  };

  const handleAdminClearOrder = async (row: FoodCodAutoscanRow) => {
    if (!window.confirm(`Mark ${row.order_code || "order"} PAID via Company (₹${Number(row.remaining_due).toFixed(0)})?`)) {
      return;
    }
    setBusyOrderId(row.order_id);
    try {
      const { error } = await supabase.rpc("merchant_confirm_cod_settlement", {
        p_order_id: row.order_id,
        p_collected_by: "company",
        p_utr_no: "ADMIN COMPANY CLEAR",
      });
      if (error) throw error;
      onToast(`${row.order_code || "Order"} marked PAID BY FLOATING CASH!`);
      await loadAll();
    } catch (e: unknown) {
      onToast(e instanceof Error ? e.message : "Failed to clear order.");
    } finally {
      setBusyOrderId("");
    }
  };

  const handleManualClear = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(clearAmount);
    const utr = clearUtr.trim();
    if (!clearMerchantId || !Number.isFinite(amt) || amt <= 0) {
      onToast("Select restaurant and enter valid paid amount.");
      return;
    }
    if (!utr) {
      onToast("UTR number is mandatory.");
      return;
    }
    setClearBusy(true);
    try {
      let proofUrl: string | null = null;
      if (clearProofFile) {
        const path = `admin-payouts/${clearMerchantId}-${Date.now()}.jpg`;
        const up = await supabase.storage
          .from("food-images")
          .upload(path, clearProofFile, { contentType: clearProofFile.type || "image/jpeg", upsert: true });
        if (up.error) throw up.error;
        proofUrl = supabase.storage.from("food-images").getPublicUrl(path).data.publicUrl;
      }
      const { data, error } = await supabase.rpc("admin_record_company_merchant_payment", {
        p_merchant_id: clearMerchantId,
        p_amount: amt,
        p_utr_no: utr,
        p_proof_url: proofUrl,
        p_rider_id: clearRiderId || null,
        p_company_name: clearCompany.trim() || "CRWO",
      });
      if (error) throw error;
      const rem = Number((data as { remaining_restaurant_due?: number } | null)?.remaining_restaurant_due ?? 0);
      setClearAmount("");
      setClearUtr("");
      setClearProofFile(null);
      onToast(`Paid ₹${amt} (UTR: ${utr}) to ${merchantMap[clearMerchantId]?.shop_name || "Restaurant"}! Remaining due: ₹${rem.toFixed(0)}`);
      await loadAll();
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : "Failed to record company payout.");
    } finally {
      setClearBusy(false);
    }
  };

  const filteredFoodOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return foodOrders.filter((o) => {
      const isDel = o.status === "delivered" || o.status === "completed";
      const isCanc = o.status === "cancelled";
      if (orderFilter === "delivered" && !isDel) return false;
      if (orderFilter === "cancelled" && !isCanc) return false;
      if (orderFilter === "live" && (isDel || isCanc)) return false;
      if (!q) return true;
      const mc = o.merchant_id ? merchantMap[o.merchant_id] : null;
      const rd = o.rider_id ? riderMap[o.rider_id] : null;
      const code = o.order_code || `CF${String(o.food_order_num || "").padStart(3, "0")}`;
      return (
        code.toLowerCase().includes(q) ||
        String(mc?.shop_name || "").toLowerCase().includes(q) ||
        String(mc?.phone || "").toLowerCase().includes(q) ||
        String(rd?.full_name || "").toLowerCase().includes(q) ||
        String(rd?.phone || "").toLowerCase().includes(q) ||
        String(o.cancel_reason || "").toLowerCase().includes(q)
      );
    });
  }, [foodOrders, orderFilter, orderSearch, merchantMap, riderMap]);

  return (
    <section className="space-y-6 rounded-3xl border border-amber-500/30 bg-slate-900/80 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-black text-white">
            CRWO Food — Live Orders, Floating Cash Control &amp; COD Verification
          </h2>
          <p className="text-xs text-slate-400">
            Order ID Autoscan • 3-Day COD Block • 6-Day Food ID Block • Restaurant &amp; Rider COD Records
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-300"
        >
          Refresh Food Data
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-amber-500/35 bg-slate-950/80 p-4">
          <p className="text-[10px] font-bold uppercase text-amber-300">Total Unpaid Floating Cash</p>
          <p className="mt-1 font-mono text-2xl font-black text-white">₹{kpis.totalOutstanding.toFixed(0)}</p>
          <p className="text-[11px] text-slate-400">{kpis.unpaidCount} unpaid COD orders</p>
        </div>
        <div className="rounded-2xl border border-orange-500/35 bg-orange-950/20 p-4">
          <p className="text-[10px] font-bold uppercase text-orange-300">3+ Days Overdue (COD Block)</p>
          <p className="mt-1 font-mono text-2xl font-black text-orange-400">{kpis.overdue3}</p>
          <p className="text-[11px] text-orange-200/70">Block COD until cleared</p>
        </div>
        <div className="rounded-2xl border border-red-500/45 bg-red-950/25 p-4">
          <p className="text-[10px] font-bold uppercase text-red-300">6+ Days Critical (Food ID Block)</p>
          <p className="mt-1 font-mono text-2xl font-black text-red-400">{kpis.overdue6}</p>
          <p className="text-[11px] text-red-200/70">Block Food ID until cleared</p>
        </div>
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-950/20 p-4">
          <p className="text-[10px] font-bold uppercase text-emerald-300">Paid / Settled COD Orders</p>
          <p className="mt-1 font-mono text-2xl font-black text-emerald-400">{kpis.paidCount}</p>
          <p className="text-[11px] text-emerald-200/70">{merchants.length} Restaurants • {ridersList.length} Riders</p>
        </div>
      </div>

      {/* Live & All Food Orders Table */}
      <div className="space-y-3 rounded-2xl border border-emerald-500/30 bg-slate-950/75 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-emerald-300">🍔 Live &amp; All Food Orders ({filteredFoodOrders.length})</h3>
            <p className="text-[11px] text-slate-400">Order ID • Rider • Status • Amount • Phones • Order/Pickup/Delivered/Est. Time • OTPs • Cancellation Reason</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(["all", "live", "delivered", "cancelled"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setOrderFilter(f)}
                className={`rounded-xl px-3 py-1.5 text-[11px] font-black uppercase ${
                  orderFilter === f
                    ? f === "cancelled"
                      ? "bg-red-500 text-white"
                      : f === "delivered"
                        ? "bg-emerald-500 text-slate-950"
                        : "bg-amber-400 text-slate-950"
                    : "border border-slate-700 bg-slate-900 text-slate-300"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        <input
          value={orderSearch}
          onChange={(e) => setOrderSearch(e.target.value)}
          placeholder="Search Order ID, Restaurant, Rider, Phone, Reason..."
          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
        />
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full min-w-[1200px] text-left text-[11px]">
            <thead className="bg-slate-900 text-[10px] uppercase text-slate-400">
              <tr>
                <th className="px-3 py-2.5">Order ID</th>
                <th className="px-3 py-2.5">Rider Name</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Amount</th>
                <th className="px-3 py-2.5">Rest. Phone</th>
                <th className="px-3 py-2.5">Rider Phone</th>
                <th className="px-3 py-2.5">Order Time</th>
                <th className="px-3 py-2.5">Pickup Time</th>
                <th className="px-3 py-2.5">Delivered Time</th>
                <th className="px-3 py-2.5">Est. Time</th>
                <th className="px-3 py-2.5">Pickup OTP</th>
                <th className="px-3 py-2.5">Drop OTP</th>
                <th className="px-3 py-2.5">Cancel Reason / Issue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredFoodOrders.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-4 py-8 text-center text-slate-500">No food orders found.</td>
                </tr>
              ) : (
                filteredFoodOrders.map((o) => {
                  const mc = o.merchant_id ? merchantMap[o.merchant_id] : null;
                  const rd = o.rider_id ? riderMap[o.rider_id] : null;
                  const digits = String(mc?.phone || "").replace(/\D/g, "");
                  const last4 = digits.length >= 4 ? digits.slice(-4) : "0000";
                  const code = o.order_code || `CF${last4}${String(o.food_order_num || 1).padStart(3, "0")}`;
                  const isDel = o.status === "delivered" || o.status === "completed";
                  const isCanc = o.status === "cancelled";
                  const estMin =
                    Number(o.estimated_delivery_min || 0) ||
                    Number(o.expected_prep_min || 25) + Math.max(10, Math.ceil(Number(o.distance_km || 2) * 4));
                  return (
                    <tr key={o.id} className="bg-slate-950/60 hover:bg-slate-900/70">
                      <td className="px-3 py-2.5 font-mono font-black text-amber-300 whitespace-nowrap">{code}</td>
                      <td className="px-3 py-2.5 text-white whitespace-nowrap">
                        {rd?.full_name || "Unassigned"}
                        {Number(o.transfer_count || 0) > 0 && (
                          <span className="ml-1 rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-bold text-sky-300">
                            🔄 {o.transfer_count}×
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[9px] font-black uppercase ${
                            isDel
                              ? "border-emerald-500/40 bg-emerald-500/20 text-emerald-300"
                              : isCanc
                                ? "border-red-500/40 bg-red-500/20 text-red-300"
                                : "border-amber-500/40 bg-amber-500/20 text-amber-300"
                          }`}
                        >
                          {isDel ? "DELIVERED" : isCanc ? "CANCELLED" : o.status.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="font-mono font-black text-white">₹{Number(o.total_amount || 0).toFixed(0)}</span>
                        <span className="ml-1 text-[9px] text-slate-400">{o.payment_mode === "online_paid" ? "UPI" : "COD"}</span>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-300 whitespace-nowrap">{mc?.phone || "—"}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-300 whitespace-nowrap">{rd?.phone || "—"}</td>
                      <td className="px-3 py-2.5 text-slate-300 whitespace-nowrap">{fmtDateTime(o.created_at)}</td>
                      <td className="px-3 py-2.5 text-slate-300 whitespace-nowrap">{fmtDateTime(o.picked_up_at)}</td>
                      <td className="px-3 py-2.5 text-slate-300 whitespace-nowrap">{fmtDateTime(o.delivered_at)}</td>
                      <td className="px-3 py-2.5 font-mono text-sky-300 whitespace-nowrap">{estMin} min</td>
                      <td className="px-3 py-2.5 font-mono font-bold text-amber-200 whitespace-nowrap">{o.pickup_otp || "—"}</td>
                      <td className="px-3 py-2.5 font-mono font-bold text-emerald-300 whitespace-nowrap">{o.drop_otp || "—"}</td>
                      <td className="px-3 py-2.5 text-slate-300 max-w-[220px]">
                        {o.cancel_reason ? (
                          <span className="text-red-300 font-semibold">
                            {o.cancel_reason}
                            {o.cancelled_by ? ` (${o.cancelled_by})` : ""}
                          </span>
                        ) : o.rider_issue_type ? (
                          <span className="text-amber-300">{o.rider_issue_type}</span>
                        ) : (
                          "—"
                        )}
                        {o.accident_lat && o.accident_lng && (
                          <a
                            href={`https://www.google.com/maps?q=${o.accident_lat},${o.accident_lng}`}
                            target="_blank"
                            rel="noreferrer"
                            className="ml-1 inline-block text-[10px] font-bold text-sky-400 underline"
                          >
                            GPS ↗
                          </a>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Global Food Settings */}
      <div className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-950/70 p-4 sm:grid-cols-5">
        <label className="text-xs text-slate-300">
          <span className="mb-1 block text-[10px] font-bold uppercase text-amber-300">Floating Cash Limit (₹)</span>
          <input
            type="number"
            value={settings.floating_cash_limit}
            onChange={(e) => setSettings((s) => ({ ...s, floating_cash_limit: Number(e.target.value) }))}
            className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          />
        </label>
        <label className="text-xs text-slate-300">
          <span className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Pickup ₹/km (Rest.)</span>
          <input
            type="number"
            value={settings.pickup_per_km}
            onChange={(e) => setSettings((s) => ({ ...s, pickup_per_km: Number(e.target.value) }))}
            className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          />
        </label>
        <label className="text-xs text-slate-300">
          <span className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Drop ₹/km (Cust.)</span>
          <input
            type="number"
            value={settings.drop_per_km}
            onChange={(e) => setSettings((s) => ({ ...s, drop_per_km: Number(e.target.value) }))}
            className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          />
        </label>
        <label className="text-xs text-slate-300">
          <span className="mb-1 block text-[10px] font-bold uppercase text-red-300">COD Deadline (Days)</span>
          <input
            type="number"
            value={settings.cod_deadline_days}
            onChange={(e) => setSettings((s) => ({ ...s, cod_deadline_days: Number(e.target.value) }))}
            className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
          />
        </label>
        <div className="flex items-end">
          <button
            type="button"
            disabled={savingSettings}
            onClick={() => void handleSaveSettings()}
            className="w-full rounded-xl bg-amber-400 py-2 text-xs font-black text-slate-950 disabled:opacity-60"
          >
            {savingSettings ? "Saving..." : "Save Food Rules"}
          </button>
        </div>
      </div>

      {/* SECTION 1: AUTOSCAN BY ORDER ID */}
      <div className="space-y-3 rounded-2xl border-2 border-sky-500/40 bg-slate-950/80 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black uppercase tracking-wider text-sky-300">
              Auto-Scan by Order ID — COD Floating Cash Tracker ({filteredAutoscan.length})
            </h3>
            <p className="text-[11px] text-slate-400">
              Same-row Order ID status: RED = Not Paid by Floating Cash • GREEN = Paid by Floating Cash / Direct to Restaurant • 3+ Days COD Block • 6+ Days Food ID Block
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            value={scanQuery}
            onChange={(e) => setScanQuery(e.target.value)}
            placeholder="Auto-scan Order ID (e.g. CF0957002), rider name/phone, restaurant name/phone..."
            className="min-w-[260px] flex-1 rounded-xl border border-sky-500/40 bg-slate-900 px-3.5 py-2 text-xs text-white placeholder-slate-400"
          />
          <div className="flex flex-wrap gap-1.5 text-[10px] font-black">
            {(
              [
                ["all", "All"],
                ["unpaid", "Not Paid (Red)"],
                ["paid", "Paid"],
                ["overdue3", "3+ Days"],
                ["overdue6", "6+ Days"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setScanFilter(k)}
                className={`rounded-xl px-3 py-2 ${
                  scanFilter === k
                    ? "bg-sky-400 text-slate-950"
                    : "border border-slate-700 bg-slate-900 text-slate-300"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/60">
          <table className="w-full min-w-[1160px] text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-[10px] font-black uppercase text-slate-400">
              <tr>
                <th className="px-3 py-2.5">Sl</th>
                <th className="px-3 py-2.5">Order ID</th>
                <th className="px-3 py-2.5">Cash Collected Time</th>
                <th className="px-3 py-2.5">Rider Name</th>
                <th className="px-3 py-2.5">Restaurant Name</th>
                <th className="px-3 py-2.5">Amount (Net COD)</th>
                <th className="px-3 py-2.5">Passed Days</th>
                <th className="px-3 py-2.5">Status of Payment</th>
                <th className="px-3 py-2.5">Payment Date</th>
                <th className="px-3 py-2.5">Overdue Controls &amp; Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredAutoscan.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    No matching COD food orders found.
                  </td>
                </tr>
              ) : (
                filteredAutoscan.map((r, idx) => {
                  const isUnpaid = r.payment_status === "unpaid" && Number(r.remaining_due || 0) > 0;
                  const isPaid = r.payment_status === "paid";
                  const isDirect = r.settled_via === "customer" || r.settled_via === "rider_hand_cash";
                  const riderBlockedCod = Boolean(r.rider_food_cod_blocked);
                  const riderBlockedId = Boolean(r.rider_food_id_blocked);
                  const dCls =
                    !isUnpaid
                      ? "bg-emerald-500/15 text-emerald-300"
                      : r.passed_days >= 6
                      ? "bg-red-600 text-white"
                      : r.passed_days >= 3
                      ? "bg-amber-500/25 text-amber-300"
                      : "bg-slate-800 text-slate-300";
                  return (
                    <tr key={r.order_id} className={isUnpaid && r.passed_days >= 6 ? "bg-red-950/20" : ""}>
                      <td className="px-3 py-2.5 font-mono text-slate-400">{idx + 1}</td>
                      <td className="px-3 py-2.5 font-mono font-black text-amber-300 whitespace-nowrap">
                        {r.order_code || r.order_id.slice(0, 8)}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-[11px] text-slate-300">
                        {fmtDateTime(r.cod_collected_at)}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-bold text-white whitespace-nowrap">{r.rider_name}</p>
                        <p className="text-[10px] text-slate-400">{r.rider_phone || "—"}</p>
                        {(riderBlockedCod || riderBlockedId) && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {riderBlockedCod && (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-black text-amber-300">COD BLOCKED</span>
                            )}
                            {riderBlockedId && (
                              <span className="rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-black text-white">FOOD ID BLOCKED</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-bold text-white whitespace-nowrap">{r.merchant_name}</p>
                        <p className="text-[10px] text-slate-400">{r.merchant_phone || "—"}</p>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <p className="font-mono font-black text-white">₹{Number(r.cod_net_amount || 0).toFixed(0)}</p>
                        <p className="text-[10px] text-slate-400">
                          Bill ₹{Number(r.total_amount).toFixed(0)} • Fee ₹{Number(r.delivery_fee).toFixed(0)}
                        </p>
                        {isUnpaid && Number(r.company_allocated_amount || 0) > 0 && (
                          <p className="text-[10px] font-bold text-amber-300">
                            Rem Due: ₹{Number(r.remaining_due).toFixed(0)} (₹{Number(r.company_allocated_amount).toFixed(0)} paid)
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className={`rounded-full px-2.5 py-1 font-mono text-[10px] font-black ${dCls}`}>
                          {isUnpaid ? `${r.passed_days}d` : `${r.passed_days}d`}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        {isPaid ? (
                          <div className="space-y-0.5">
                            <span className="inline-block rounded-full bg-emerald-500/20 px-2.5 py-1 text-[10px] font-black text-emerald-300">
                              {isDirect ? `PAID TO RESTAURANT` : "PAID BY FLOATING CASH"}
                            </span>
                            <p className="text-[10px] text-slate-400">
                              {settledLabel(r.settled_via)}{r.utr_no ? ` • ${r.utr_no}` : ""}
                            </p>
                          </div>
                        ) : isUnpaid ? (
                          <span className="inline-block rounded-full bg-red-600/90 px-2.5 py-1 text-[10px] font-black text-white">
                            NOT PAID BY FLOATING CASH
                          </span>
                        ) : (
                          <span className="rounded-full bg-sky-500/20 px-2.5 py-1 text-[10px] font-bold text-sky-300">
                            IN PROGRESS
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-[11px] text-slate-300">
                        {r.payment_date ? fmtDateTime(r.payment_date) : <span className="text-red-400 font-bold">Pending</span>}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          {isUnpaid && (
                            <button
                              type="button"
                              disabled={busyOrderId === r.order_id}
                              onClick={() => void handleAdminClearOrder(r)}
                              className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[10px] font-black text-slate-950 disabled:opacity-50"
                            >
                              {busyOrderId === r.order_id ? "..." : "Clear Paid"}
                            </button>
                          )}
                          {r.rider_id && (r.passed_days >= 3 || riderBlockedCod) && (
                            <button
                              type="button"
                              disabled={busyRiderId === r.rider_id}
                              onClick={() =>
                                void handleSetRiderBlock(
                                  r.rider_id!,
                                  !riderBlockedCod,
                                  riderBlockedId
                                )
                              }
                              className={`rounded-lg px-2.5 py-1 text-[10px] font-black disabled:opacity-50 ${
                                riderBlockedCod
                                  ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                                  : "bg-amber-400 text-slate-950"
                              }`}
                            >
                              {riderBlockedCod ? "Unblock COD" : "Block COD (3d+)"}
                            </button>
                          )}
                          {r.rider_id && (r.passed_days >= 6 || riderBlockedId) && (
                            <button
                              type="button"
                              disabled={busyRiderId === r.rider_id}
                              onClick={() =>
                                void handleSetRiderBlock(
                                  r.rider_id!,
                                  riderBlockedCod,
                                  !riderBlockedId
                                )
                              }
                              className={`rounded-lg px-2.5 py-1 text-[10px] font-black disabled:opacity-50 ${
                                riderBlockedId
                                  ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                                  : "bg-red-600 text-white"
                              }`}
                            >
                              {riderBlockedId ? "Unblock Food ID" : "Block Food ID (6d+)"}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* SECTION 2: RESTAURANT COD FLOATING CASH (Dropdown + Search by Name / Mobile No) */}
      <div className="space-y-3 rounded-2xl border border-amber-500/40 bg-slate-950/75 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-black uppercase tracking-wider text-amber-300">
            Restaurant COD Floating Cash ({restaurantCodRows.length})
          </h3>
          <label className="flex items-center gap-2 text-xs font-bold text-slate-300">
            <input
              type="checkbox"
              checked={restPendingOnly}
              onChange={(e) => setRestPendingOnly(e.target.checked)}
              className="accent-amber-400"
            />
            Pending COD Only
          </label>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <select
            value={restDropdownId}
            onChange={(e) => setRestDropdownId(e.target.value)}
            className="rounded-xl border border-amber-500/40 bg-slate-900 px-3 py-2.5 text-xs font-bold text-white"
          >
            <option value="all">All Registered Restaurants ({merchants.length})</option>
            {matchingMerchants.map((m) => (
              <option key={m.id} value={m.id}>
                {m.shop_name} • {m.phone} (Due ₹{Math.max(0, netDueByMerchant[m.id] || 0).toFixed(0)})
              </option>
            ))}
          </select>
          <input
            value={restSearch}
            onChange={(e) => setRestSearch(e.target.value)}
            placeholder="Search restaurant by name or mobile number..."
            className="rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs text-white placeholder-slate-400"
          />
        </div>
        <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/60">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-[10px] font-black uppercase text-slate-400">
              <tr>
                <th className="px-3 py-2.5">Sl</th>
                <th className="px-3 py-2.5">Timestamp</th>
                <th className="px-3 py-2.5">Order ID</th>
                <th className="px-3 py-2.5">Restaurant</th>
                <th className="px-3 py-2.5">Rider</th>
                <th className="px-3 py-2.5">Pending / Net COD</th>
                <th className="px-3 py-2.5">Days</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5">Payment Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {restaurantCodRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-6 text-center text-slate-500">
                    No matching restaurant COD records.
                  </td>
                </tr>
              ) : (
                restaurantCodRows.map((r, idx) => {
                  const isPaid = r.payment_status === "paid";
                  return (
                    <tr key={r.order_id}>
                      <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-[11px] text-slate-300">{fmtDateTime(r.cod_collected_at)}</td>
                      <td className="px-3 py-2 font-mono font-bold text-amber-300">{r.order_code || r.order_id.slice(0, 8)}</td>
                      <td className="px-3 py-2">
                        <p className="font-bold text-white">{r.merchant_name}</p>
                        <p className="text-[10px] text-slate-400">{r.merchant_phone}</p>
                      </td>
                      <td className="px-3 py-2 text-slate-300">{r.rider_name} ({r.rider_phone || "—"})</td>
                      <td className="px-3 py-2 font-mono font-black text-amber-300">
                        ₹{Number(isPaid ? r.cod_net_amount : r.remaining_due).toFixed(0)}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-300">{r.passed_days}d</td>
                      <td className="px-3 py-2">
                        {isPaid ? (
                          <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-black text-emerald-300">
                            PAID ({settledLabel(r.settled_via)})
                          </span>
                        ) : (
                          <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-black text-white">
                            NOT PAID
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-slate-300">{fmtDateTime(r.payment_date)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* SECTION 3: RIDER FOOD FLOATING CASH RECORD (Dropdown + Search by Name / Mobile + Timestamp) */}
      <div className="space-y-3 rounded-2xl border border-emerald-500/35 bg-slate-950/75 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-black uppercase tracking-wider text-emerald-300">
            Rider Food Floating Cash Record ({riderLedgerRows.length})
          </h3>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <select
            value={riderDropdownId}
            onChange={(e) => setRiderDropdownId(e.target.value)}
            className="rounded-xl border border-emerald-500/40 bg-slate-900 px-3 py-2.5 text-xs font-bold text-white"
          >
            <option value="all">All Registered Riders ({ridersList.length})</option>
            {matchingRiders.map((r) => (
              <option key={r.id} value={r.id}>
                {r.full_name} • {r.phone} (Floating ₹{Math.max(0, netDueByRider[r.id] || 0).toFixed(0)})
              </option>
            ))}
          </select>
          <input
            value={riderSearch}
            onChange={(e) => setRiderSearch(e.target.value)}
            placeholder="Search rider by name, mobile number, restaurant, or UTR..."
            className="rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs text-white placeholder-slate-400"
          />
        </div>

        {selectedRiderObj && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-700 bg-slate-900 p-3.5 text-xs">
            <div>
              <p className="font-black text-white">
                {selectedRiderObj.full_name} • <span className="text-sky-400">{selectedRiderObj.phone}</span>
              </p>
              <p className="text-amber-300 font-mono font-bold">
                Current Floating Cash Balance: ₹{Math.max(0, netDueByRider[selectedRiderObj.id] || 0).toFixed(2)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyRiderId === selectedRiderObj.id}
                onClick={() =>
                  void handleSetRiderBlock(
                    selectedRiderObj.id,
                    !selectedRiderObj.food_cod_blocked,
                    Boolean(selectedRiderObj.food_id_blocked)
                  )
                }
                className={`rounded-xl px-3 py-1.5 text-[11px] font-black ${
                  selectedRiderObj.food_cod_blocked
                    ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : "bg-amber-400 text-slate-950"
                }`}
              >
                {selectedRiderObj.food_cod_blocked ? "Unblock COD" : "Block COD (3d+)"}
              </button>
              <button
                type="button"
                disabled={busyRiderId === selectedRiderObj.id}
                onClick={() =>
                  void handleSetRiderBlock(
                    selectedRiderObj.id,
                    Boolean(selectedRiderObj.food_cod_blocked),
                    !selectedRiderObj.food_id_blocked
                  )
                }
                className={`rounded-xl px-3 py-1.5 text-[11px] font-black ${
                  selectedRiderObj.food_id_blocked
                    ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : "bg-red-600 text-white"
                }`}
              >
                {selectedRiderObj.food_id_blocked ? "Unblock Food ID" : "Block Food ID (6d+)"}
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/60">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-[10px] font-black uppercase text-slate-400">
              <tr>
                <th className="px-3 py-2.5">Sl</th>
                <th className="px-3 py-2.5">Collected / Entry Timestamp</th>
                <th className="px-3 py-2.5">Rider</th>
                <th className="px-3 py-2.5">Restaurant</th>
                <th className="px-3 py-2.5">Entry Type</th>
                <th className="px-3 py-2.5">Amount</th>
                <th className="px-3 py-2.5">UTR / Ref</th>
                <th className="px-3 py-2.5">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {riderLedgerRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                    No floating cash entries match.
                  </td>
                </tr>
              ) : (
                riderLedgerRows.map((row, idx) => {
                  const rd = row.rider_id ? riderMap[row.rider_id] : null;
                  const mc = merchantMap[row.merchant_id];
                  const isAdd = row.entry_type === "cod_collected";
                  const badgeTxt =
                    row.entry_type === "cod_collected"
                      ? "COD Collected"
                      : row.entry_type === "company_merchant_payout"
                      ? "Company → Restaurant"
                      : row.entry_type === "merchant_direct_settle"
                      ? "Direct to Restaurant"
                      : row.entry_type === "delivery_auto_settle"
                      ? "Auto Delivery Settle"
                      : row.entry_type === "overdue_delivery_deduct"
                      ? "Overdue Deduct"
                      : "Rider Clear / Razorpay";
                  return (
                    <tr key={row.id}>
                      <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-[11px] text-slate-300">
                        {fmtDateTime(row.created_at)}
                      </td>
                      <td className="px-3 py-2">
                        <p className="font-bold text-white">{rd?.full_name || "Rider"}</p>
                        <p className="text-[10px] text-slate-400">{rd?.phone || "—"}</p>
                      </td>
                      <td className="px-3 py-2 font-semibold text-white">
                        {mc?.shop_name || "Restaurant"}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            isAdd
                              ? "bg-amber-500/15 text-amber-300"
                              : row.entry_type === "merchant_direct_settle"
                              ? "bg-sky-500/15 text-sky-300"
                              : "bg-emerald-500/15 text-emerald-300"
                          }`}
                        >
                          {badgeTxt}
                        </span>
                      </td>
                      <td className={`px-3 py-2 font-mono font-black ${isAdd ? "text-amber-300" : "text-emerald-400"}`}>
                        {isAdd ? "+" : "-"}₹{Number(row.amount).toFixed(2)}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-300">
                        {row.utr_no || "—"}
                        {row.proof_url && (
                          <a href={row.proof_url} target="_blank" rel="noreferrer" className="ml-1.5 font-sans text-[10px] font-bold text-sky-400 underline">
                            Proof ↗
                          </a>
                        )}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-slate-400 max-w-[240px] truncate">
                        {row.note || "—"}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Admin Weekly Company -> Restaurant Payout (UTR + UPI Screenshot) */}
      <form
        onSubmit={handleManualClear}
        className="space-y-3 rounded-2xl border-2 border-emerald-500/45 bg-slate-950/80 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-black text-emerald-300">
              Weekly Company → Restaurant Payout (UTR + UPI Screenshot)
            </p>
            <p className="text-[11px] text-slate-400">
              Automatically subtracts from Restaurant COD Floating Cash (FIFO). When remaining hits ₹0, all COD orders auto-mark PAID with your UTR, UPI Photo &amp; Company Name.
            </p>
          </div>
          {clearMerchantId && (
            <span className="rounded-full bg-amber-500/20 px-3 py-1 font-mono text-[11px] font-black text-amber-300">
              Due: ₹{Math.max(0, netDueByMerchant[clearMerchantId] || 0).toFixed(0)}
              {Number(clearAmount) > 0 && ` → Rem: ₹${Math.max(0, (netDueByMerchant[clearMerchantId] || 0) - Number(clearAmount)).toFixed(0)}`}
            </span>
          )}
        </div>
        <div className="grid gap-2.5 sm:grid-cols-3">
          <select
            required
            value={clearMerchantId}
            onChange={(e) => setClearMerchantId(e.target.value)}
            className="rounded-xl border border-emerald-500/40 bg-slate-900 px-3 py-2.5 text-xs font-bold text-white"
          >
            <option value="">Select Restaurant (A–Z) *</option>
            {merchants.map((m) => (
              <option key={m.id} value={m.id}>
                {m.shop_name} • {m.phone} (Due ₹{Math.max(0, netDueByMerchant[m.id] || 0).toFixed(0)})
              </option>
            ))}
          </select>
          <select
            value={clearRiderId}
            onChange={(e) => setClearRiderId(e.target.value)}
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs text-white"
          >
            <option value="">All Riders (Company → Restaurant Only)</option>
            {ridersList.map((r) => (
              <option key={r.id} value={r.id}>
                {r.full_name} ({r.phone})
              </option>
            ))}
          </select>
          <input
            value={clearCompany}
            onChange={(e) => setClearCompany(e.target.value)}
            placeholder="Company Name (e.g. CRWO)"
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs font-bold text-white"
          />
        </div>
        <div className="grid gap-2.5 sm:grid-cols-4">
          <input
            type="number"
            min="1"
            step="0.01"
            required
            value={clearAmount}
            onChange={(e) => setClearAmount(e.target.value)}
            placeholder="Paid Amount (₹) *"
            className="rounded-xl border border-emerald-500/40 bg-slate-900 px-3 py-2.5 font-mono text-xs font-bold text-white"
          />
          <input
            required
            value={clearUtr}
            onChange={(e) => setClearUtr(e.target.value)}
            placeholder="UTR No (Mandatory) *"
            className="rounded-xl border border-emerald-500/40 bg-slate-900 px-3 py-2.5 font-mono text-xs font-bold text-white"
          />
          <label className="flex cursor-pointer items-center justify-center rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-[11px] font-bold text-sky-300">
            <span className="truncate">{clearProofFile ? `✓ ${clearProofFile.name}` : "Upload UPI Photo"}</span>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => setClearProofFile(e.target.files?.[0] || null)}
              className="hidden"
            />
          </label>
          <button
            type="submit"
            disabled={clearBusy}
            className="rounded-xl bg-emerald-500 py-2.5 text-xs font-black text-slate-950 disabled:opacity-60"
          >
            {clearBusy ? "Uploading & Saving..." : "Record Company Payment"}
          </button>
        </div>
      </form>

      {/* Registered Restaurants Approvals */}
      <div className="space-y-2">
        <h3 className="text-xs font-black uppercase tracking-wider text-emerald-300">
          Registered Restaurants ({merchants.length})
        </h3>
        {merchants.length === 0 ? (
          <p className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
            No restaurants registered yet.
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {merchants.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950/70 p-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-black text-white">
                    {m.shop_name}{" "}
                    <span className={m.is_online ? "text-emerald-400" : "text-slate-500"}>
                      ● {m.is_online ? "ONLINE" : "OFFLINE"}
                    </span>
                  </p>
                  <p className="truncate text-[11px] text-slate-400">
                    {m.owner_name} • {m.phone} • {m.city_village}
                  </p>
                  <p className="text-[10px] text-amber-300">
                    UPI: {m.upi_id} • GST: {m.gstin || "Optional / Not set"} • COD Due: ₹
                    {Math.max(0, netDueByMerchant[m.id] || 0).toFixed(0)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleToggleApprove(m)}
                  className={`shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-black ${
                    m.is_approved
                      ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                      : "bg-emerald-500 text-slate-950"
                  }`}
                >
                  {m.is_approved ? "Approved ✓" : "Approve"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
