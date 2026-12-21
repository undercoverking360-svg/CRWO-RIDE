"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Heart,
  History,
  IndianRupee,
  Loader2,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";
import {
  supabase,
  type PaymentHistoryRow,
  type PaymentPurpose,
  type PlanType,
  type Profile,
} from "@/lib/supabase";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
    };
  }
}

interface Props {
  tab: "support" | "payments";
  profile: Profile;
  onProfileUpdated: (p: Profile) => void;
}

type BreakdownPeriod = "daily" | "monthly" | "yearly" | "lifetime";
type HistoryFilter = "all" | PaymentPurpose;

interface CompletedTripRow {
  amount: number;
  ts: number;
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener("error", () => resolve(false));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function CaptainSupportBilling({
  tab,
  profile,
  onProfileUpdated,
}: Props) {
  const [donateAmt, setDonateAmt] = useState<string>("51");
  const [payBusy, setPayBusy] = useState(false);
  const [switchingPlan, setSwitchingPlan] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // Clearance modal
  const [showClearModal, setShowClearModal] = useState(false);
  const [clearInput, setClearInput] = useState("");

  // 2% breakdown calculator
  const [period, setPeriod] = useState<BreakdownPeriod>("daily");
  const [trips, setTrips] = useState<CompletedTripRow[]>([]);
  const [tripsLoading, setTripsLoading] = useState(false);

  // Payment history
  const [payments, setPayments] = useState<PaymentHistoryRow[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(true);
  const [histFilter, setHistFilter] = useState<HistoryFilter>("all");

  const billingEnabled = Boolean(profile.billing_enabled);
  const planType: PlanType = profile.plan_type ?? "commission_2pct";
  const dueBalance = Number(profile.maintenance_due_balance ?? 0);
  const subActive =
    planType === "subscription_99" &&
    Boolean(profile.subscription_expires_at) &&
    new Date(profile.subscription_expires_at as string).getTime() > Date.now();

  const refreshProfile = useCallback(async () => {
    const { data } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", profile.id)
      .maybeSingle();
    if (data) onProfileUpdated(data as Profile);
  }, [onProfileUpdated, profile.id]);

  const loadPaymentHistory = useCallback(async () => {
    setPaymentsLoading(true);
    const { data } = await supabase
      .from("payment_history")
      .select("*")
      .eq("user_id", profile.id)
      .order("paid_at", { ascending: false })
      .limit(100);
    setPayments((data as PaymentHistoryRow[]) ?? []);
    setPaymentsLoading(false);
  }, [profile.id]);

  const loadCompletedEarnings = useCallback(async () => {
    setTripsLoading(true);
    const collected: CompletedTripRow[] = [];

    const { data: ridesData } = await supabase
      .from("rides")
      .select("fare_amount, completed_at, created_at")
      .eq("rider_id", profile.id)
      .eq("status", "completed")
      .limit(1000);

    (ridesData ?? []).forEach(
      (r: { fare_amount: number; completed_at?: string | null; created_at: string }) => {
        const ts = new Date(r.completed_at || r.created_at).getTime();
        if (Number.isFinite(ts)) {
          collected.push({ amount: Number(r.fare_amount || 0), ts });
        }
      }
    );

    // Optional Super-App tables if present in Supabase
    try {
      const { data: pData } = await supabase
        .from("parcel_orders")
        .select("fare_amount, delivered_at, created_at")
        .eq("rider_id", profile.id)
        .in("status", ["completed", "delivered"])
        .limit(1000);
      (pData ?? []).forEach(
        (p: { fare_amount: number; delivered_at?: string | null; created_at: string }) => {
          const ts = new Date(p.delivered_at || p.created_at).getTime();
          if (Number.isFinite(ts)) {
            collected.push({ amount: Number(p.fare_amount || 0), ts });
          }
        }
      );
    } catch {
      // Optional table not installed
    }

    try {
      const { data: mData } = await supabase
        .from("marketplace_orders")
        .select("delivery_fee, created_at")
        .eq("rider_id", profile.id)
        .eq("status", "completed")
        .limit(1000);
      (mData ?? []).forEach((m: { delivery_fee: number; created_at: string }) => {
        const ts = new Date(m.created_at).getTime();
        if (Number.isFinite(ts)) {
          collected.push({ amount: Number(m.delivery_fee || 0), ts });
        }
      });
    } catch {
      // Optional table not installed
    }

    setTrips(collected);
    setTripsLoading(false);
  }, [profile.id]);

  useEffect(() => {
    void loadPaymentHistory();
    if (billingEnabled) {
      void loadCompletedEarnings();
    }
    const ch = supabase
      .channel(`cap-payments-${profile.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "payment_history",
          filter: `user_id=eq.${profile.id}`,
        },
        () => {
          void loadPaymentHistory();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
  }, [billingEnabled, loadCompletedEarnings, loadPaymentHistory, profile.id]);

  const breakdown = useMemo(() => {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const startOfYear = new Date(now.getFullYear(), 0, 1).getTime();

    const filtered = trips.filter((t) => {
      if (period === "daily") return t.ts >= startOfDay;
      if (period === "monthly") return t.ts >= startOfMonth;
      if (period === "yearly") return t.ts >= startOfYear;
      return true;
    });

    const totalEarned = filtered.reduce((sum, t) => sum + t.amount, 0);
    const twoPct = Math.round(totalEarned * 0.02 * 100) / 100;
    return { count: filtered.length, totalEarned, twoPct };
  }, [period, trips]);

  async function launchRazorpay(purpose: PaymentPurpose, amountInr: number) {
    if (payBusy) return;
    setStatusMsg(null);
    setPayBusy(true);

    try {
      const { data: sessData } = await supabase.auth.getSession();
      const accessToken = sessData.session?.access_token;
      if (!accessToken) {
        throw new Error("Please sign in again before making a payment.");
      }

      const loaded = await loadRazorpayCheckoutScript();
      if (!loaded || !window.Razorpay) {
        throw new Error("Unable to load Razorpay Checkout. Check internet connection.");
      }

      const orderRes = await fetch("/api/razorpay/create-order", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ purpose, amountInr }),
      });

      const orderJson = (await orderRes.json()) as {
        orderId?: string;
        amountPaise?: number;
        keyId?: string;
        error?: string;
      };

      if (!orderRes.ok || !orderJson.orderId || !orderJson.keyId) {
        throw new Error(orderJson.error || "Failed to initialize Razorpay order.");
      }

      const rzp = new window.Razorpay({
        key: orderJson.keyId,
        amount: orderJson.amountPaise,
        currency: "INR",
        name: "CRWO",
        description:
          purpose === "donation"
            ? "Support CRWO (0% Commission Mission)"
            : purpose === "subscription_99"
              ? "Monthly Subscription (₹99/mo)"
              : "2% Maintenance Cash Clearance",
        order_id: orderJson.orderId,
        prefill: {
          name: profile.full_name,
          contact: profile.phone,
        },
        theme: { color: "#10b981" },
        handler: async (resp: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verRes = await fetch("/api/razorpay/verify", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${accessToken}`,
              },
              body: JSON.stringify(resp),
            });
            const verJson = (await verRes.json()) as {
              verified?: boolean;
              error?: string;
            };
            if (!verRes.ok || !verJson.verified) {
              setStatusMsg({
                type: "err",
                text: verJson.error || "Payment verification failed.",
              });
            } else {
              setStatusMsg({
                type: "ok",
                text: "✅ Payment cryptographically verified and recorded!",
              });
              setShowClearModal(false);
              await Promise.all([refreshProfile(), loadPaymentHistory()]);
            }
          } catch (err) {
            setStatusMsg({
              type: "err",
              text: err instanceof Error ? err.message : "Verification error.",
            });
          } finally {
            setPayBusy(false);
          }
        },
        modal: {
          ondismiss: () => setPayBusy(false),
        },
      });

      rzp.open();
    } catch (err) {
      setStatusMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Payment failed to start.",
      });
      setPayBusy(false);
    }
  }

  async function handleSwitchPlan(nextPlan: PlanType) {
    if (switchingPlan || planType === nextPlan) return;
    setStatusMsg(null);
    if (dueBalance > 0 && nextPlan === "subscription_99") {
      await launchRazorpay("subscription_99", 99);
      return;
    }
    if (dueBalance > 0) {
      setStatusMsg({
        type: "err",
        text: `Please clear your ₹${dueBalance.toFixed(2)} maintenance balance before switching plans.`,
      });
      return;
    }
    setSwitchingPlan(true);
    const { data, error } = await supabase
      .from("profiles")
      .update({ plan_type: nextPlan })
      .eq("id", profile.id)
      .select("*")
      .single();
    if (error) {
      setStatusMsg({ type: "err", text: error.message });
    } else if (data) {
      onProfileUpdated(data as Profile);
      setStatusMsg({
        type: "ok",
        text:
          nextPlan === "subscription_99"
            ? "Switched to Monthly Subscription (₹99/mo)."
            : "Switched to 2% Per Order Maintenance Plan.",
      });
    }
    setSwitchingPlan(false);
  }

  if (tab === "payments") {
    const filteredPayments = payments.filter((p) =>
      histFilter === "all" ? true : p.purpose === histFilter
    );

    return (
      <div className="space-y-4">
        <div className="rounded-3xl border border-emerald-500/25 bg-slate-900/90 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-base font-black text-white">
                <History className="h-4 w-4 text-emerald-400" />
                Verified Payment History
              </h2>
              <p className="text-xs text-slate-400">
                Server-verified Razorpay transactions (HMAC-SHA256 secured)
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadPaymentHistory()}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-bold text-slate-300 hover:text-white"
            >
              Refresh
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "all", label: "All" },
                { id: "donation", label: "Donations" },
                { id: "subscription_99", label: "Subscriptions" },
                { id: "commission_clearance", label: "2% Cash Clearance" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setHistFilter(f.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  histFilter === f.id
                    ? "bg-emerald-500 text-slate-950"
                    : "border border-slate-800 bg-slate-950 text-slate-400 hover:text-white"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {paymentsLoading ? (
            <div className="flex items-center justify-center py-10 text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
            </div>
          ) : filteredPayments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">
              No verified payments recorded in this category yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredPayments.map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-emerald-300">
                      {item.display_label}
                    </span>
                    <span className="font-mono text-lg font-black text-white">
                      ₹{Number(item.amount_inr).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span>
                      {new Date(item.paid_at).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}{" "}
                      IST
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 font-bold text-emerald-400">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Cryptographically Verified
                    </span>
                  </div>
                  <p className="font-mono text-[10px] text-slate-500">
                    Payment ID: {item.razorpay_payment_id}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {statusMsg && (
        <div
          className={`flex items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-xs font-semibold ${
            statusMsg.type === "ok"
              ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-200"
              : "border-red-500/35 bg-red-500/15 text-red-200"
          }`}
        >
          <span>{statusMsg.text}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* SECTION A: ALWAYS VISIBLE DONATE CARD */}
      <div className="rounded-3xl border border-rose-500/30 bg-gradient-to-br from-rose-950/35 via-slate-900 to-slate-950 p-5 space-y-4 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/35 bg-rose-500/15 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-rose-300">
              <Heart className="h-3 w-3" /> Support CRWO Community
            </span>
            <h2 className="mt-2 text-lg font-black text-white">
              Donate to Keep CRWO 0% Commission
            </h2>
            <p className="mt-1 text-xs text-slate-300">
              Every rupee helps run servers, maps, and free Captain tools across India.
            </p>
          </div>
          <Sparkles className="h-6 w-6 shrink-0 text-amber-400" />
        </div>

        <div className="grid grid-cols-4 gap-2">
          {["11", "21", "51", "101"].map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => setDonateAmt(chip)}
              className={`rounded-xl border py-2 text-xs font-black transition ${
                donateAmt === chip
                  ? "border-emerald-400 bg-emerald-500 text-slate-950"
                  : "border-slate-700 bg-slate-950 text-slate-200 hover:border-emerald-500/40"
              }`}
            >
              ₹{chip}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <div className="relative flex-1">
            <IndianRupee className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="number"
              min="1"
              value={donateAmt}
              onChange={(e) => setDonateAmt(e.target.value)}
              placeholder="Custom amount"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm font-bold text-white outline-none focus:border-emerald-500"
            />
          </div>
          <button
            type="button"
            disabled={payBusy || Number(donateAmt) < 1}
            onClick={() => void launchRazorpay("donation", Number(donateAmt))}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {payBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Heart className="h-4 w-4" />}
            Donate Now via Razorpay
          </button>
        </div>
      </div>

      {/* SECTION B: PLAN & MAINTENANCE WALLET (ONLY WHEN billing_enabled === true) */}
      {billingEnabled && (
        <>
          {/* Wallet Due & Go-Online Limit Card */}
          <div
            className={`rounded-3xl border p-5 space-y-3 ${
              planType === "commission_2pct" && dueBalance > 99
                ? "border-red-500/45 bg-red-950/25"
                : "border-emerald-500/30 bg-slate-900/90"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Maintenance Wallet Due
                </p>
                <p
                  className={`font-mono text-3xl font-black ${
                    dueBalance > 99 ? "text-red-400" : "text-emerald-400"
                  }`}
                >
                  ₹{dueBalance.toFixed(2)}
                </p>
                <p className="text-[11px] text-slate-400">
                  Max Online Limit: <strong className="text-white">₹99</strong> •{" "}
                  Active Plan:{" "}
                  <strong className="text-emerald-300">
                    {planType === "subscription_99"
                      ? "Monthly Subscription (₹99/mo)"
                      : "2% Per Order Maintenance"}
                  </strong>
                </p>
              </div>

              <button
                type="button"
                disabled={payBusy || dueBalance < 1}
                onClick={() => {
                  setClearInput(dueBalance >= 1 ? String(Math.ceil(dueBalance)) : "");
                  setShowClearModal(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-black text-slate-950 hover:bg-amber-300 disabled:opacity-40"
              >
                <Wallet className="h-4 w-4" />
                Pay Maintenance
              </button>
            </div>

            {planType === "commission_2pct" && dueBalance > 99 && (
              <div className="flex items-start gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span>
                  ⚠️ Maintenance Wallet ₹99 की लिमिट से ऊपर (₹{dueBalance.toFixed(2)}) है।
                  ऑनलाइन जाने के लिए कम से कम ₹{Math.max(1, Math.ceil(dueBalance - 98))} पे करके
                  वॉलेट ₹98 या ₹0 तक क्लियर करें!
                </span>
              </div>
            )}

            {planType === "subscription_99" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/25 bg-slate-950 p-3 text-xs">
                <div>
                  <p className="font-bold text-white">
                    {subActive
                      ? `Subscription Active until ${new Date(profile.subscription_expires_at as string).toLocaleDateString("en-IN")}`
                      : "Monthly Subscription Inactive / Expired"}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Fixed ₹99 for 30 days • Zero per-order 2% deduction
                  </p>
                </div>
                <button
                  type="button"
                  disabled={payBusy}
                  onClick={() => void launchRazorpay("subscription_99", 99)}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400"
                >
                  {subActive ? "Extend +30 Days (₹99)" : "Activate ₹99/mo Now"}
                </button>
              </div>
            )}
          </div>

          {/* Plan Switcher & Side-by-Side Comparison */}
          <div className="rounded-3xl border border-slate-800 bg-slate-900/90 p-5 space-y-4">
            <div>
              <h3 className="text-base font-black text-white">
                Choose Your Maintenance Plan
              </h3>
              <p className="text-xs text-slate-400">
                Switch anytime when Maintenance Wallet Due is ₹0 (or upgrade to ₹99/mo directly).
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div
                className={`rounded-2xl border p-4 space-y-3 ${
                  planType === "subscription_99"
                    ? "border-emerald-500 bg-emerald-500/10"
                    : "border-slate-800 bg-slate-950"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-black text-white">
                    Monthly Subscription
                  </span>
                  <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-black text-emerald-300">
                    ₹99 / mo
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-300">
                  Best for <strong>regular / full-time Captains</strong>: if you earn{" "}
                  <strong>₹5,000+/month</strong>, 2% would cost ₹100+, whereas Subscription
                  stays fixed at <strong>₹99</strong>!
                </p>
                <button
                  type="button"
                  disabled={switchingPlan || payBusy}
                  onClick={() => void handleSwitchPlan("subscription_99")}
                  className={`w-full rounded-xl py-2.5 text-xs font-black transition ${
                    planType === "subscription_99"
                      ? "border border-emerald-400/40 bg-emerald-500/20 text-emerald-300"
                      : "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                  }`}
                >
                  {planType === "subscription_99" ? (
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Selected Plan
                    </span>
                  ) : (
                    "Switch to ₹99/mo Plan"
                  )}
                </button>
              </div>

              <div
                className={`rounded-2xl border p-4 space-y-3 ${
                  planType === "commission_2pct"
                    ? "border-emerald-500 bg-emerald-500/10"
                    : "border-slate-800 bg-slate-950"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-black text-white">
                    2% Per Order Support
                  </span>
                  <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-black text-amber-300">
                    Pay-As-You-Earn
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-300">
                  Best for <strong>part-time Captains</strong>: if you earn{" "}
                  <strong>₹2,000/month</strong>, 2% is only <strong>₹40</strong> — cheaper than
                  ₹99! Max wallet limit ₹99.
                </p>
                <button
                  type="button"
                  disabled={switchingPlan || planType === "commission_2pct"}
                  onClick={() => void handleSwitchPlan("commission_2pct")}
                  className={`w-full rounded-xl py-2.5 text-xs font-black transition ${
                    planType === "commission_2pct"
                      ? "border border-emerald-400/40 bg-emerald-500/20 text-emerald-300"
                      : "border border-slate-700 bg-slate-900 text-white hover:border-emerald-500"
                  }`}
                >
                  {planType === "commission_2pct" ? (
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Selected Plan
                    </span>
                  ) : (
                    "Switch to 2% Plan"
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* 2% Maintenance Breakdown Calculator */}
          <div className="rounded-3xl border border-slate-800 bg-slate-900/90 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-white">
                  2% Maintenance Breakdown Calculator
                </h3>
                <p className="text-[11px] text-slate-400">
                  Completed Rides, Parcels &amp; Food/Grocery Deliveries
                </p>
              </div>
              <div className="flex gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1">
                {(["daily", "monthly", "yearly", "lifetime"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPeriod(p)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold capitalize ${
                      period === p
                        ? "bg-emerald-500 text-slate-950"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {tripsLoading ? (
              <div className="flex justify-center py-6">
                <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-2xl border border-slate-800 bg-slate-950 p-3.5">
                  <p className="text-[10px] font-bold uppercase text-slate-400">
                    Completed Orders
                  </p>
                  <p className="mt-1 font-mono text-xl font-black text-white">
                    {breakdown.count}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-slate-950 p-3.5">
                  <p className="text-[10px] font-bold uppercase text-slate-400">
                    Total Earned
                  </p>
                  <p className="mt-1 font-mono text-xl font-black text-emerald-400">
                    ₹{breakdown.totalEarned.toFixed(0)}
                  </p>
                </div>
                <div className="rounded-2xl border border-amber-500/25 bg-slate-950 p-3.5">
                  <p className="text-[10px] font-bold uppercase text-amber-300">
                    2% Maint. Share
                  </p>
                  <p className="mt-1 font-mono text-xl font-black text-amber-300">
                    ₹{breakdown.twoPct.toFixed(2)}
                  </p>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* Partial / Full Clearance Modal */}
      {showClearModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-emerald-500/35 bg-slate-900 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-white">
                Clear 2% Maintenance Wallet
              </h3>
              <button
                type="button"
                onClick={() => setShowClearModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-slate-300">
              Current Due: <strong className="text-amber-300">₹{dueBalance.toFixed(2)}</strong>.
              Enter any partial or full amount (minimum ₹1):
            </p>
            <div className="flex flex-wrap gap-2">
              {[10, 50, 100]
                .filter((v) => v <= dueBalance)
                .map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setClearInput(String(v))}
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-bold text-white hover:border-emerald-500"
                  >
                    ₹{v}
                  </button>
                ))}
              <button
                type="button"
                onClick={() => setClearInput(String(dueBalance))}
                className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-300"
              >
                Full (₹{dueBalance.toFixed(2)})
              </button>
            </div>
            <input
              type="number"
              step="0.01"
              min="1"
              max={dueBalance}
              value={clearInput}
              onChange={(e) => setClearInput(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono text-sm font-bold text-white outline-none focus:border-emerald-500"
            />
            <button
              type="button"
              disabled={
                payBusy ||
                !Number.isFinite(Number(clearInput)) ||
                Number(clearInput) < 1 ||
                Number(clearInput) > dueBalance
              }
              onClick={() =>
                void launchRazorpay("commission_clearance", Number(clearInput))
              }
              className="w-full rounded-xl bg-emerald-500 py-3 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {payBusy ? "Opening Razorpay..." : `Pay ₹${clearInput || 0} via Razorpay`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
