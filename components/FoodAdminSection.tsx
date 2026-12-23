"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  DEFAULT_FOOD_SETTINGS,
  type FloatingCashLedgerRow,
  type FoodSettings,
  type MerchantRow,
} from "@/lib/food";

interface Props {
  adminId: string;
  onToast: (msg: string) => void;
}

export default function FoodAdminSection({ adminId, onToast }: Props) {
  const [merchants, setMerchants] = useState<MerchantRow[]>([]);
  const [ledger, setLedger] = useState<FloatingCashLedgerRow[]>([]);
  const [settings, setSettings] = useState<FoodSettings>(DEFAULT_FOOD_SETTINGS);
  const [selectedMerchantId, setSelectedMerchantId] = useState<string>("all");
  const [riderNames, setRiderNames] = useState<Record<string, string>>({});
  const [ridersList, setRidersList] = useState<Array<{ id: string; full_name: string }>>([]);

  // Weekly manual clear form
  const [clearMerchantId, setClearMerchantId] = useState("");
  const [clearRiderId, setClearRiderId] = useState("");
  const [clearAmount, setClearAmount] = useState("");
  const [clearUtr, setClearUtr] = useState("");
  const [clearBusy, setClearBusy] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadAll = useCallback(async () => {
    const [mRes, lRes, sRes, rRes] = await Promise.all([
      supabase
        .from("merchants")
        .select("*")
        .order("shop_name", { ascending: true }),
      supabase
        .from("food_floating_cash_ledger")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200),
      supabase.from("food_settings").select("*").eq("id", "default").maybeSingle(),
      supabase
        .from("profiles")
        .select("id, full_name")
        .eq("role", "rider")
        .order("full_name", { ascending: true }),
    ]);
    if (mRes.data) setMerchants(mRes.data as MerchantRow[]);
    if (lRes.data) setLedger(lRes.data as FloatingCashLedgerRow[]);
    if (sRes.data) setSettings(sRes.data as FoodSettings);
    if (rRes.data) {
      const list = rRes.data as Array<{ id: string; full_name: string }>;
      setRidersList(list);
      const map: Record<string, string> = {};
      list.forEach((r) => {
        map[r.id] = r.full_name || "Rider";
      });
      setRiderNames(map);
    }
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

  const filteredLedger = useMemo(() => {
    if (selectedMerchantId === "all") return ledger;
    return ledger.filter((row) => row.merchant_id === selectedMerchantId);
  }, [ledger, selectedMerchantId]);

  const netDueByMerchant = useMemo(() => {
    const totals: Record<string, number> = {};
    ledger.forEach((r) => {
      const delta = r.entry_type === "cod_collected" ? Number(r.amount) : -Number(r.amount);
      totals[r.merchant_id] = (totals[r.merchant_id] || 0) + delta;
    });
    return totals;
  }, [ledger]);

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

  const handleManualClear = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(clearAmount);
    if (!clearMerchantId || !Number.isFinite(amt) || amt <= 0) {
      onToast("Select restaurant and enter valid paid amount.");
      return;
    }
    setClearBusy(true);
    try {
      const { error } = await supabase.from("food_floating_cash_ledger").insert({
        merchant_id: clearMerchantId,
        rider_id: clearRiderId || null,
        entry_type: "admin_manual_clear",
        amount: amt,
        utr_no: clearUtr.trim() || null,
        note: "Weekly manual clear by Admin",
        created_by: adminId,
      });
      if (error) {
        onToast(error.message);
        return;
      }
      setClearAmount("");
      setClearUtr("");
      onToast(`Cleared ₹${amt} COD due for ${merchantMap[clearMerchantId]?.shop_name || "Restaurant"}!`);
      await loadAll();
    } finally {
      setClearBusy(false);
    }
  };

  return (
    <section className="space-y-5 rounded-3xl border border-amber-500/30 bg-slate-900/80 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-black text-white">🍔 CRWO Food — Admin Control &amp; Due COD History</h2>
          <p className="text-xs text-slate-400">
            Floating Cash Limit (default ₹500) • 3-Day Deadline • Auto Delivery Settle • Weekly Manual Clear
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

      {/* Global Food Settings */}
      <div className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-950/70 p-4 sm:grid-cols-5">
        <label className="text-xs text-slate-300">
          <span className="mb-1 block text-[10px] font-bold uppercase text-amber-300">Floating Cash Limit (₹)</span>
          <input
            type="number"
            value={settings.floating_cash_limit}
            onChange={(e) =>
              setSettings((s) => ({ ...s, floating_cash_limit: Number(e.target.value) }))
            }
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
            onChange={(e) =>
              setSettings((s) => ({ ...s, cod_deadline_days: Number(e.target.value) }))
            }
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

      {/* Restaurant Approvals */}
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

      {/* Admin Weekly Manual Clear Form */}
      <form
        onSubmit={handleManualClear}
        className="grid gap-2 rounded-2xl border border-emerald-500/30 bg-slate-950/70 p-4 sm:grid-cols-5"
      >
        <div className="sm:col-span-5 text-xs font-black text-emerald-300">
          ✅ Weekly Manual Clear — Due COD Settlement (Admin Terminal)
        </div>
        <select
          required
          value={clearMerchantId}
          onChange={(e) => setClearMerchantId(e.target.value)}
          className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
        >
          <option value="">Select Restaurant (A–Z)</option>
          {merchants.map((m) => (
            <option key={m.id} value={m.id}>
              {m.shop_name} (Due ₹{Math.max(0, netDueByMerchant[m.id] || 0).toFixed(0)})
            </option>
          ))}
        </select>
        <select
          value={clearRiderId}
          onChange={(e) => setClearRiderId(e.target.value)}
          className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
        >
          <option value="">All / Optional Rider</option>
          {ridersList.map((r) => (
            <option key={r.id} value={r.id}>
              {r.full_name}
            </option>
          ))}
        </select>
        <input
          type="number"
          min="1"
          step="0.01"
          required
          value={clearAmount}
          onChange={(e) => setClearAmount(e.target.value)}
          placeholder="Paid Amount (₹)"
          className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
        />
        <input
          value={clearUtr}
          onChange={(e) => setClearUtr(e.target.value)}
          placeholder="UTR / Ref No"
          className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
        />
        <button
          type="submit"
          disabled={clearBusy}
          className="rounded-xl bg-emerald-500 py-2 text-xs font-black text-slate-950 disabled:opacity-60"
        >
          {clearBusy ? "Clearing..." : "Record Clear"}
        </button>
      </form>

      {/* Due COD Amount History Table */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-black uppercase tracking-wider text-amber-300">
            Due COD Amount History ({filteredLedger.length})
          </h3>
          <select
            value={selectedMerchantId}
            onChange={(e) => setSelectedMerchantId(e.target.value)}
            className="rounded-xl border border-amber-500/40 bg-slate-950 px-3 py-1.5 text-xs font-bold text-white"
          >
            <option value="all">All Registered Restaurants (A–Z)</option>
            {merchants.map((m) => (
              <option key={m.id} value={m.id}>
                {m.shop_name}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950/70">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900 text-[10px] font-bold uppercase text-slate-400">
              <tr>
                <th className="px-3 py-2.5">Sl No</th>
                <th className="px-3 py-2.5">Date &amp; Time</th>
                <th className="px-3 py-2.5">Restaurant Name</th>
                <th className="px-3 py-2.5">Payment / Type</th>
                <th className="px-3 py-2.5">Rider</th>
                <th className="px-3 py-2.5">Paid / Due Amt</th>
                <th className="px-3 py-2.5">UTR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-200">
              {filteredLedger.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-slate-500">
                    No COD floating cash entries yet.
                  </td>
                </tr>
              ) : (
                filteredLedger.map((row, idx) => (
                  <tr key={row.id}>
                    <td className="px-3 py-2 font-mono text-slate-400">{idx + 1}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-[11px] text-slate-300">
                      {new Date(row.created_at).toLocaleString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className="px-3 py-2 font-bold text-white">
                      {merchantMap[row.merchant_id]?.shop_name || "Restaurant"}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          row.entry_type === "cod_collected"
                            ? "bg-amber-500/15 text-amber-300"
                            : row.entry_type === "delivery_auto_settle"
                            ? "bg-sky-500/15 text-sky-300"
                            : row.entry_type === "overdue_delivery_deduct"
                            ? "bg-red-500/15 text-red-300"
                            : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {row.entry_type === "cod_collected"
                          ? "COD Held"
                          : row.entry_type === "delivery_auto_settle"
                          ? "Auto Delivery Settle"
                          : row.entry_type === "overdue_delivery_deduct"
                          ? "3-Day Overdue Deduct"
                          : "Admin Manual Clear"}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-300">
                      {row.rider_id ? riderNames[row.rider_id] || "Rider" : "—"}
                    </td>
                    <td
                      className={`px-3 py-2 font-mono font-black ${
                        row.entry_type === "cod_collected" ? "text-amber-300" : "text-emerald-400"
                      }`}
                    >
                      {row.entry_type === "cod_collected" ? "+" : "-"}₹{Number(row.amount).toFixed(2)}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-300">
                      {row.utr_no || "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
