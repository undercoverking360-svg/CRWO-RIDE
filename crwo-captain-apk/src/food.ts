import type { SupabaseClient } from "@supabase/supabase-js";
import QRCode from "qrcode";

const RAZORPAY_API_BASE = "https://crwo-ride.vercel.app";

export function maxFoodWaveKm(createdAt: string): number {
  const m = (Date.now() - new Date(createdAt).getTime()) / 60000;
  if (!Number.isFinite(m) || m < 1) return 5.0;
  if (m < 2) return 10.0;
  if (m < 3) return 15.0;
  if (m < 4) return 20.0;
  if (m < 5) return 25.0;
  return 30.0;
}

async function autoDetectUtr12(file: File): Promise<string | null> {
  const match12 = (text: string): string | null => {
    const labeled = text.match(/(?:utr|ref|upi|txn|transaction|rrn)[^\d]{0,20}(\d{12})\b/i);
    if (labeled?.[1]) return labeled[1];
    const any12 = text.match(/\b(\d{12})\b/);
    return any12?.[1] || null;
  };
  try {
    const TD = (window as any).TextDetector;
    if (typeof TD === "function") {
      const bmp = await createImageBitmap(file);
      const det = new TD();
      const blocks = await det.detect(bmp);
      const full = (blocks || []).map((b: any) => b.rawValue || "").join(" ");
      const hit = match12(full);
      if (hit) return hit;
    }
  } catch {}
  try {
    if (!(window as any).Tesseract) {
      await new Promise<void>((res, rej) => {
        const s = document.createElement("script");
        s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
        s.onload = () => res();
        s.onerror = () => rej(new Error("OCR unavailable"));
        document.head.appendChild(s);
      });
    }
    const T = (window as any).Tesseract;
    if (T?.recognize) {
      const r = await T.recognize(file, "eng");
      return match12(String(r?.data?.text || ""));
    }
  } catch {}
  return null;
}

export function foodOrderCode(order: any, merchantPhone?: string | null): string {
  if (order?.order_code) return String(order.order_code);
  const digits = String(merchantPhone || "").replace(/\D/g, "");
  const last4 = digits.length >= 4 ? digits.slice(-4) : "0000";
  const seq = Number(order?.food_order_num || 1);
  return `CF${last4}${String(seq).padStart(3, "0")}`;
}

export const riderFoodState = {
  incoming: [] as any[],
  active: null as any | null,
  activeMerchant: null as any | null,
  activeCustomer: null as any | null,
  outgoingTransfer: null as any | null,
  transferNewRider: null as any | null,
  cancelTransferBusy: false,
  chatMessages: [] as any[],
  reachedRestIds: new Set<string>(),
  fullViewOpen: false,
  history: [] as any[],
  ledgerRows: [] as any[],
  merchantNames: {} as Record<string, string>,
  merchantPhones: {} as Record<string, string>,
  payoutModalOrderId: "",
  finishingBusy: false,
  rejectedIds: [] as string[],
  rungIds: new Set<string>(),
  floatingSummary: {
    balance: 0,
    limit: 500,
    has_overdue: false,
    max_overdue_days: 0,
    food_cod_blocked: false,
    food_id_blocked: false,
    food_blocked_reason: null as string | null,
    by_merchant: [] as Array<{
      merchant_id: string;
      shop_name: string;
      due_amount: number;
      earliest_due_at?: string | null;
    }>,
  },
  qrDataUrl: null as string | null,
  doorstepUtr: "",
  doorstepProofFile: null as File | null,
  pickupOtp: "",
  dropOtp: "",
  depositMerchantId: "",
  depositAmount: "",
  depositBusy: false,
  kiranaDepositMerchantId: "",
  kiranaDepositAmount: "",
  kiranaDepositBusy: false,
  rtLive: false,
  rtPanelOpen: { food: false, grocery: false } as Record<"food" | "grocery", boolean>,
  rtSyncing: { food: false, grocery: false } as Record<"food" | "grocery", boolean>,
  rtLastUpdatedAt: null as number | null,
  rtPrevBalance: { food: null, grocery: null } as Record<"food" | "grocery", number | null>,
  rtDisplayBalance: { food: null, grocery: null } as Record<"food" | "grocery", number | null>,
  rtSettledFlash: { food: null, grocery: null } as Record<"food" | "grocery", { diff: number; until: number } | null>,
  rtAnimTimers: { food: null, grocery: null } as Record<"food" | "grocery", number | null>,
  issueModalOpen: false,
  issueType: "customer_no_call" as "customer_no_call" | "customer_no_chat" | "accident" | "vehicle_transfer",
  issueBusy: false,
  accidentFile: null as File | null,
  accidentLat: null as number | null,
  accidentLng: null as number | null,
  accidentGpsBusy: false,
  settings: {
    floating_cash_limit: 500,
    pickup_per_km: 5,
    drop_per_km: 10,
    cod_deadline_days: 3,
  },
  grocerySettings: {
    floating_cash_limit: 500,
    pickup_per_km: 5,
    drop_per_km: 10,
    base_delivery_fee: 15,
    min_delivery_fee: 25,
    cod_deadline_days: 3,
    max_radius_km: 10,
  },
};

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c)
  );
}

function hKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

export async function refreshRiderFood(sb: SupabaseClient, profile: any) {
  if (!profile?.id) return;
  const [sRes, gsRes, sumRes, actRes, incRes, legRes, histRes, outRes] = await Promise.all([
    sb.from("food_settings").select("*").eq("id", "default").maybeSingle(),
    sb.from("grocery_settings").select("*").eq("id", "default").maybeSingle(),
    sb.rpc("get_rider_food_floating_summary", { p_rider_id: profile.id }),
    sb
      .from("commerce_orders")
      .select("*")
      .in("order_type", ["food", "grocery"])
      .eq("rider_id", profile.id)
      .in("status", ["assigned", "rider_assigned", "picked_up", "out_for_delivery", "reached_drop"])
      .limit(1)
      .maybeSingle(),
    sb
      .from("commerce_orders")
      .select("*")
      .in("order_type", ["food", "grocery"])
      .eq("status", "ready")
      .is("rider_id", null)
      .order("marked_ready_at", { ascending: false })
      .limit(20),
    sb
      .from("food_floating_cash_ledger")
      .select("*")
      .eq("rider_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(500),
    sb
      .from("commerce_orders")
      .select("*")
      .in("order_type", ["food", "grocery"])
      .eq("rider_id", profile.id)
      .in("status", ["delivered", "completed", "cancelled"])
      .order("created_at", { ascending: false })
      .limit(30),
    sb
      .from("commerce_orders")
      .select("*")
      .in("order_type", ["food", "grocery"])
      .eq("transferred_from_rider_id", profile.id)
      .in("transfer_status", ["searching", "accepted"])
      .order("transfer_requested_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (sRes.data) riderFoodState.settings = sRes.data;
  if (gsRes?.data) riderFoodState.grocerySettings = { ...riderFoodState.grocerySettings, ...gsRes.data };
  if (!sumRes.error && sumRes.data) riderFoodState.floatingSummary = sumRes.data;
  riderFoodState.active = actRes.data || null;
  // Show outgoingTransfer card whenever this rider transferred an order that is still searching or awaiting OTP handover
  const outRow = !outRes.error && outRes.data && outRes.data.rider_id !== profile.id ? outRes.data : null;
  riderFoodState.outgoingTransfer = outRow;
  if (outRow && outRow.transfer_status === "accepted" && outRow.transfer_to_rider_id) {
    try {
      const infoRes = await sb.rpc("get_food_transfer_rider_info", { p_order_id: outRow.id });
      riderFoodState.transferNewRider = !infoRes.error && infoRes.data?.ok ? infoRes.data.rider || null : null;
    } catch {
      riderFoodState.transferNewRider = null;
    }
  } else {
    riderFoodState.transferNewRider = null;
  }
  const _prevFoodBal = riderFoodState.rtPrevBalance.food;
  const _prevKiranaBal = riderFoodState.rtPrevBalance.grocery;
  riderFoodState.ledgerRows = legRes.data || [];
  riderFoodState.rtLastUpdatedAt = Date.now();
  const _nextFoodBal = computeFloatingBucket("food").balance;
  const _nextKiranaBal = computeFloatingBucket("grocery").balance;
  if (_prevFoodBal !== null && _nextFoodBal < _prevFoodBal) {
    animateFloatingCountdown("food", _prevFoodBal, _nextFoodBal);
  } else if (riderFoodState.rtAnimTimers.food === null) {
    riderFoodState.rtDisplayBalance.food = _nextFoodBal;
  }
  if (_prevKiranaBal !== null && _nextKiranaBal < _prevKiranaBal) {
    animateFloatingCountdown("grocery", _prevKiranaBal, _nextKiranaBal);
  } else if (riderFoodState.rtAnimTimers.grocery === null) {
    riderFoodState.rtDisplayBalance.grocery = _nextKiranaBal;
  }
  riderFoodState.rtPrevBalance.food = _nextFoodBal;
  riderFoodState.rtPrevBalance.grocery = _nextKiranaBal;
  riderFoodState.history = (histRes.data || [])
    .filter((o: any) => o.transferred_from_rider_id !== profile.id)
    .sort(
      (a: any, b: any) =>
        new Date(b.delivered_at || b.created_at).getTime() -
        new Date(a.delivered_at || a.created_at).getTime()
    );

  const mIds = Array.from(
    new Set(
      [
        ...(legRes.data || []).map((x: any) => x.merchant_id),
        ...(histRes.data || []).map((x: any) => x.merchant_id),
        ...(incRes.data || []).map((x: any) => x.merchant_id),
        ...(actRes.data ? [actRes.data.merchant_id] : []),
        ...(outRow ? [outRow.merchant_id] : []),
      ].filter(Boolean)
    )
  );
  if (mIds.length > 0) {
    const mRes = await sb.from("merchants").select("id, shop_name, phone, upi_id, shop_image_url, area_locality, city_village, district, state, pin_code").in("id", mIds);
    (mRes.data || []).forEach((m: any) => {
      riderFoodState.merchantNames[m.id] = m.shop_name || "Restaurant";
      riderFoodState.merchantPhones[m.id] = m.phone || "";
    });
    if (actRes.data) {
      riderFoodState.activeMerchant = (mRes.data || []).find((m: any) => m.id === actRes.data.merchant_id) || null;
    }
  } else {
    riderFoodState.activeMerchant = null;
  }

  if (actRes.data?.customer_id) {
    const [cp, cm] = await Promise.all([
      sb.from("profiles").select("id, full_name, phone").eq("id", actRes.data.customer_id).maybeSingle(),
      sb.from("food_messages").select("*").eq("order_id", actRes.data.id).order("created_at", { ascending: true }),
    ]);
    riderFoodState.activeCustomer = cp.data || null;
    riderFoodState.chatMessages = cm.data || [];
  } else {
    riderFoodState.activeCustomer = null;
    riderFoodState.chatMessages = [];
  }

  if (
    actRes.data &&
    actRes.data.payment_mode !== "online_paid" &&
    actRes.data.status === "reached_drop" &&
    riderFoodState.activeMerchant?.upi_id
  ) {
    const uri = `upi://pay?pa=${encodeURIComponent(riderFoodState.activeMerchant.upi_id)}&pn=${encodeURIComponent(
      riderFoodState.activeMerchant.shop_name || "Restaurant"
    )}&am=${Number(actRes.data.total_amount).toFixed(2)}&cu=INR&tn=CRWO+Food`;
    riderFoodState.qrDataUrl = await QRCode.toDataURL(uri, { width: 220, margin: 1 });
  } else {
    riderFoodState.qrDataUrl = null;
  }
  // Exclude the rider's own still-searching transferred order so they do not get rung for it
  riderFoodState.incoming = (incRes.data || []).filter(
    (o: any) => !(o.transferred_from_rider_id === profile.id && o.transfer_status === "searching")
  );
}

let _floatingRtCh: any = null;
let _floatingRtUserId: string | null = null;
let _floatingRtBusy = false;
let _floatingRtQueued = false;

function animateFloatingCountdown(kind: "food" | "grocery", fromVal: number, toVal: number) {
  const diff = Math.max(0, fromVal - toVal);
  if (diff <= 0) {
    riderFoodState.rtDisplayBalance[kind] = toVal;
    return;
  }
  const prevTimer = riderFoodState.rtAnimTimers[kind];
  if (prevTimer !== null) {
    window.clearInterval(prevTimer);
    riderFoodState.rtAnimTimers[kind] = null;
  }
  riderFoodState.rtSettledFlash[kind] = { diff, until: Date.now() + 6500 };
  const pfx = kind === "grocery" ? "kf" : "rf";
  const steps = 20;
  let step = 0;
  riderFoodState.rtDisplayBalance[kind] = fromVal;
  const timer = window.setInterval(() => {
    step += 1;
    const t = Math.min(1, step / steps);
    // Ease-out cubic countdown so numbers visibly roll down smoothly to ₹0
    const eased = 1 - (1 - t) ** 3;
    const cur = Math.max(toVal, fromVal - diff * eased);
    riderFoodState.rtDisplayBalance[kind] = cur;
    const txt = `₹${cur.toFixed(0)}`;
    const btnBalEl = document.getElementById(`${pfx}-rt-btn-bal`);
    if (btnBalEl) btnBalEl.textContent = cur <= 0.5 ? "₹0 Pending" : `${txt} Pending`;
    const panelBalEl = document.getElementById(`${pfx}-rt-panel-bal`);
    if (panelBalEl) panelBalEl.textContent = cur <= 0.5 ? "₹0" : txt;
    const hdrBalEl = document.getElementById(`${pfx}-hdr-bal`);
    if (hdrBalEl) hdrBalEl.textContent = cur <= 0.5 ? "₹0" : txt;
    if (t >= 1) {
      window.clearInterval(timer);
      riderFoodState.rtAnimTimers[kind] = null;
      riderFoodState.rtDisplayBalance[kind] = toVal;
    }
  }, 45);
  riderFoodState.rtAnimTimers[kind] = timer;
}

export function stopFloatingCashRealtime(sb: SupabaseClient) {
  if (_floatingRtCh) {
    try {
      sb.removeChannel(_floatingRtCh);
    } catch {}
    _floatingRtCh = null;
  }
  _floatingRtUserId = null;
  riderFoodState.rtLive = false;
  (["food", "grocery"] as const).forEach((k) => {
    const t = riderFoodState.rtAnimTimers[k];
    if (t !== null) {
      window.clearInterval(t);
      riderFoodState.rtAnimTimers[k] = null;
    }
  });
}

export function syncFloatingCashRealtime(
  sb: SupabaseClient,
  profile: any,
  toast: (m: string) => void,
  render: () => void
) {
  if (!profile?.id) return;
  if (_floatingRtCh && _floatingRtUserId === profile.id) return;
  stopFloatingCashRealtime(sb);
  _floatingRtUserId = profile.id;

  const triggerRefresh = async (sourceLabel?: string) => {
    if (_floatingRtBusy) {
      _floatingRtQueued = true;
      return;
    }
    _floatingRtBusy = true;
    try {
      const beforeF = riderFoodState.rtPrevBalance.food;
      const beforeK = riderFoodState.rtPrevBalance.grocery;
      await refreshRiderFood(sb, profile);
      const afterF = riderFoodState.rtPrevBalance.food ?? 0;
      const afterK = riderFoodState.rtPrevBalance.grocery ?? 0;
      if (beforeF !== null && afterF < beforeF) {
        const d = beforeF - afterF;
        toast(`✓ Food Floating Cash settled -₹${d.toFixed(0)} (${afterF <= 0 ? "₹0 Pending" : `₹${afterF.toFixed(0)} left`})`);
      } else if (beforeK !== null && afterK < beforeK) {
        const d = beforeK - afterK;
        toast(`✓ Kirana Floating Cash settled -₹${d.toFixed(0)} (${afterK <= 0 ? "₹0 Pending" : `₹${afterK.toFixed(0)} left`})`);
      } else if (sourceLabel) {
        toast(sourceLabel);
      }
      render();
    } finally {
      _floatingRtBusy = false;
      if (_floatingRtQueued) {
        _floatingRtQueued = false;
        void triggerRefresh();
      }
    }
  };

  _floatingRtCh = sb
    .channel(`rider-floating-rt-${profile.id}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "food_floating_cash_ledger",
        filter: `rider_id=eq.${profile.id}`,
      },
      () => {
        void triggerRefresh();
      }
    )
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "commerce_orders",
        filter: `rider_id=eq.${profile.id}`,
      },
      () => {
        void triggerRefresh();
      }
    )
    .subscribe((status: string) => {
      riderFoodState.rtLive = status === "SUBSCRIBED";
      render();
    });
}

function computeFloatingBucket(kind: "food" | "grocery") {
  const isG = kind === "grocery";
  const rows = riderFoodState.ledgerRows.filter((r) =>
    isG ? r.order_type === "grocery" : r.order_type !== "grocery"
  );
  const hist = riderFoodState.history.filter((o) =>
    isG ? o.order_type === "grocery" : o.order_type !== "grocery"
  );
  const byMap: Record<string, { merchant_id: string; shop_name: string; due_amount: number }> = {};
  let balance = 0;
  let totalCollected = 0;
  let totalSettled = 0;
  const byMedium = { razorpay: 0, direct: 0, company: 0, auto: 0 };
  for (const r of rows) {
    if (r.entry_type === "company_merchant_payout") continue;
    const amt = Number(r.amount || 0);
    const isAdd = r.entry_type === "cod_collected";
    const delta = isAdd ? amt : -amt;
    balance += delta;
    if (isAdd) {
      totalCollected += amt;
    } else {
      totalSettled += amt;
      const utrStr = String(r.utr_no || "").toLowerCase();
      const noteStr = String(r.note || "").toLowerCase();
      if (utrStr.startsWith("pay_") || utrStr.startsWith("cf_") || noteStr.includes("razorpay") || noteStr.includes("cashfree") || r.entry_type === "razorpay_deposit") {
        byMedium.razorpay += amt;
      } else if (r.entry_type === "merchant_direct_settle") {
        byMedium.direct += amt;
      } else if (r.entry_type === "delivery_auto_settle" || r.entry_type === "overdue_delivery_deduct") {
        byMedium.auto += amt;
      } else {
        byMedium.company += amt;
      }
    }
    const mid = r.merchant_id || "";
    if (!mid) continue;
    if (!byMap[mid]) {
      byMap[mid] = {
        merchant_id: mid,
        shop_name: riderFoodState.merchantNames[mid] || (isG ? "Kirana Store" : "Restaurant"),
        due_amount: 0,
      };
    }
    byMap[mid].due_amount += delta;
  }
  const by_merchant = Object.values(byMap)
    .map((m) => ({ ...m, due_amount: Math.max(0, m.due_amount) }))
    .filter((m) => m.due_amount > 0);
  const limit = Number(
    isG
      ? riderFoodState.grocerySettings.floating_cash_limit || 500
      : riderFoodState.floatingSummary.limit || riderFoodState.settings.floating_cash_limit || 500
  );
  const safeBalance = Math.max(0, balance);
  const clearedPct = totalCollected > 0 ? Math.min(100, Math.round(((totalCollected - safeBalance) / totalCollected) * 100)) : 100;
  return {
    rows,
    hist,
    by_merchant,
    balance: safeBalance,
    totalCollected,
    totalSettled,
    clearedPct,
    byMedium,
    limit,
  };
}

function renderSingleFloatingWalletCard(kind: "food" | "grocery"): string {
  const isG = kind === "grocery";
  const fs = riderFoodState.floatingSummary;
  const bucket = computeFloatingBucket(kind);
  const pct = Math.min(100, Math.round((bucket.balance / Math.max(1, bucket.limit)) * 100));
  const dueMerchants = bucket.by_merchant;
  const selMercId = isG ? riderFoodState.kiranaDepositMerchantId : riderFoodState.depositMerchantId;
  const selAmt = isG ? riderFoodState.kiranaDepositAmount : riderFoodState.depositAmount;
  const busy = isG ? riderFoodState.kiranaDepositBusy : riderFoodState.depositBusy;
  if (!selMercId && dueMerchants.length > 0) {
    if (isG) {
      riderFoodState.kiranaDepositMerchantId = dueMerchants[0].merchant_id;
      if (!riderFoodState.kiranaDepositAmount) riderFoodState.kiranaDepositAmount = String(Math.ceil(dueMerchants[0].due_amount));
    } else {
      riderFoodState.depositMerchantId = dueMerchants[0].merchant_id;
      if (!riderFoodState.depositAmount) riderFoodState.depositAmount = String(Math.ceil(dueMerchants[0].due_amount));
    }
  }
  const pfx = isG ? "kf" : "rf";
  const accentText = isG ? "text-red-400" : "text-amber-300";
  const accentBorder = isG ? "border-red-500/40" : "border-amber-500/35";
  const barCol = isG ? "bg-red-500" : "bg-amber-400";
  const icon = isG ? "🛒" : "🍔";
  const label = isG ? "Kirana" : "Food";
  const shopFallback = isG ? "Kirana Store" : "Restaurant";
  const overdueFlag = fs.has_overdue && bucket.balance > 0;
  const idBlk = !isG && fs.food_id_blocked;
  const codBlk = !isG && fs.food_cod_blocked;

  return `
    <div class="surface-card rounded-3xl border ${overdueFlag ? "border-red-500/65" : accentBorder} bg-slate-900 p-4 space-y-3">
      <div class="flex items-center justify-between">
        <div>
          <p class="text-[10px] font-black uppercase tracking-wider ${accentText}">${icon} ${label} Floating Cash Wallet</p>
          <p class="text-xl font-black text-white"><span id="${pfx}-hdr-bal">₹${(riderFoodState.rtDisplayBalance[kind] ?? bucket.balance).toFixed(0)}</span> <span class="text-xs font-semibold text-slate-400">/ ₹${bucket.limit.toFixed(0)} limit</span></p>
        </div>
        ${
          idBlk
            ? `<span class="rounded-full bg-red-600 px-2.5 py-1 text-[10px] font-black text-white">FOOD ID BLOCKED</span>`
            : codBlk
            ? `<span class="rounded-full bg-amber-500/25 px-2.5 py-1 text-[10px] font-black text-amber-300">COD BLOCKED</span>`
            : overdueFlag
            ? `<span class="rounded-full bg-red-500/20 px-2.5 py-1 text-[10px] font-black text-red-300">OVERDUE (${fs.max_overdue_days || 3}d+)</span>`
            : `<span class="rounded-full bg-emerald-500/15 px-2.5 py-1 text-[10px] font-bold text-emerald-300">Active</span>`
        }
      </div>
      ${
        idBlk
          ? `<div class="rounded-xl border border-red-500/60 bg-red-950/60 px-3 py-2 text-[11px] font-bold text-red-200">Food ID Blocked: ${esc(fs.food_blocked_reason || "Clear unpaid COD floating cash (6+ days overdue) to reactivate food orders.")}</div>`
          : codBlk
          ? `<div class="rounded-xl border border-amber-500/60 bg-amber-950/50 px-3 py-2 text-[11px] font-bold text-amber-200">COD Orders Blocked: ${esc(fs.food_blocked_reason || "Clear overdue floating cash (3+ days) to receive COD orders again.")}</div>`
          : ""
      }
      <div class="h-2 w-full overflow-hidden rounded-full bg-slate-950">
        <div class="h-full rounded-full ${overdueFlag || pct >= 100 ? "bg-red-500" : barCol}" style="width:${pct}%"></div>
      </div>

      <!-- Realtime Floating Cash Settlement Button & Live Tracker (${label}) -->
      ${(() => {
        const displayBal = Math.max(0, riderFoodState.rtDisplayBalance[kind] ?? bucket.balance);
        const isPending = displayBal > 0;
        const flash = riderFoodState.rtSettledFlash[kind];
        const showFlash = Boolean(flash && flash.until > Date.now());
        const isOpen = Boolean(riderFoodState.rtPanelOpen[kind]);
        const isSyncing = Boolean(riderFoodState.rtSyncing[kind]);
        const btnCls = isPending
          ? isG
            ? "border-red-400/70 bg-gradient-to-r from-red-600/25 via-rose-500/20 to-slate-950 hover:from-red-600/35"
            : "border-amber-400/70 bg-gradient-to-r from-amber-500/25 via-orange-500/20 to-slate-950 hover:from-amber-500/35"
          : "border-emerald-500/55 bg-gradient-to-r from-emerald-600/20 via-emerald-500/10 to-slate-950";
        const pillCls = isPending
          ? isG
            ? "bg-red-500 text-white"
            : "bg-amber-400 text-slate-950"
          : "bg-emerald-500 text-slate-950";
        const lastTime = riderFoodState.rtLastUpdatedAt
          ? new Date(riderFoodState.rtLastUpdatedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
          : "—";
        return `
          <div class="space-y-2">
            <button id="${pfx}-rt-settle-btn" type="button" class="w-full flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-left transition-all active:scale-[0.99] ${btnCls}">
              <div class="min-w-0 flex items-center gap-2">
                <span class="relative flex h-2.5 w-2.5 shrink-0">
                  <span class="absolute inline-flex h-full w-full animate-ping rounded-full ${riderFoodState.rtLive ? (isPending ? (isG ? "bg-red-400" : "bg-amber-400") : "bg-emerald-400") : "bg-slate-400"} opacity-75"></span>
                  <span class="relative inline-flex h-2.5 w-2.5 rounded-full ${riderFoodState.rtLive ? (isPending ? (isG ? "bg-red-500" : "bg-amber-400") : "bg-emerald-400") : "bg-slate-500"}"></span>
                </span>
                <div class="min-w-0">
                  <p class="truncate text-[11px] font-black text-white">${isPending ? "⚡" : "✅"} ${label} Realtime Settlement</p>
                  <p class="text-[9px] font-semibold text-slate-300">${riderFoodState.rtLive ? "LIVE · Auto-drains to ₹0" : "Syncing realtime..."} · ${isOpen ? "Hide details ▲" : "Tap to view ▼"}</p>
                </div>
              </div>
              <span id="${pfx}-rt-btn-bal" class="shrink-0 whitespace-nowrap rounded-xl px-2.5 py-1 font-mono text-[11px] font-black ${pillCls}">${isPending ? `₹${displayBal.toFixed(0)} Pending` : "₹0 Pending"}</span>
            </button>

            ${showFlash ? `<div class="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/50 bg-emerald-950/60 px-3 py-1.5 text-[10px] font-black text-emerald-300 animate-pulse">✓ Live Settlement Applied: -₹${flash!.diff.toFixed(0)} · ${bucket.balance <= 0 ? "Cleared to ₹0!" : `₹${bucket.balance.toFixed(0)} remaining`}</div>` : ""}

            ${
              isOpen
                ? `<div class="rounded-2xl border ${isG ? "border-red-500/35" : "border-amber-500/35"} bg-slate-950/95 p-3 space-y-2.5 text-[11px]">
                    <div class="flex items-center justify-between gap-2">
                      <div>
                        <p class="text-[9px] font-bold uppercase tracking-wider text-slate-400">Live Pending COD (${label})</p>
                        <p id="${pfx}-rt-panel-bal" class="font-mono text-2xl font-black ${isPending ? accentText : "text-emerald-400"}">₹${displayBal.toFixed(0)}</p>
                      </div>
                      <div class="text-right">
                        <span class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9px] font-black text-emerald-300">${bucket.clearedPct}% Cleared</span>
                        <p class="mt-0.5 text-[9px] text-slate-400">Updated ${esc(lastTime)}</p>
                      </div>
                    </div>

                    <div class="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div class="h-full rounded-full transition-all duration-500 ${bucket.clearedPct >= 100 ? "bg-emerald-500" : isG ? "bg-red-500" : "bg-amber-400"}" style="width:${bucket.clearedPct}%"></div>
                    </div>

                    <div class="grid grid-cols-2 gap-1.5 text-[10px]">
                      <div class="rounded-xl bg-slate-900 px-2.5 py-1.5">
                        <p class="text-slate-400">Total COD Collected</p>
                        <p class="font-mono font-black text-white">₹${bucket.totalCollected.toFixed(0)}</p>
                      </div>
                      <div class="rounded-xl bg-slate-900 px-2.5 py-1.5">
                        <p class="text-slate-400">Total Settled</p>
                        <p class="font-mono font-black text-emerald-400">-₹${bucket.totalSettled.toFixed(0)}</p>
                      </div>
                      <div class="rounded-xl bg-slate-900 px-2.5 py-1.5">
                        <p class="text-slate-400">Online Payment</p>
                        <p class="font-mono font-bold text-sky-300">₹${bucket.byMedium.razorpay.toFixed(0)}</p>
                      </div>
                      <div class="rounded-xl bg-slate-900 px-2.5 py-1.5">
                        <p class="text-slate-400">Direct / Hand Cash</p>
                        <p class="font-mono font-bold text-amber-300">₹${bucket.byMedium.direct.toFixed(0)}</p>
                      </div>
                      <div class="rounded-xl bg-slate-900 px-2.5 py-1.5">
                        <p class="text-slate-400">Company / Admin</p>
                        <p class="font-mono font-bold text-purple-300">₹${bucket.byMedium.company.toFixed(0)}</p>
                      </div>
                      <div class="rounded-xl bg-slate-900 px-2.5 py-1.5">
                        <p class="text-slate-400">Auto-Settle / Deduct</p>
                        <p class="font-mono font-bold text-emerald-300">₹${bucket.byMedium.auto.toFixed(0)}</p>
                      </div>
                    </div>

                    <p class="text-[9px] leading-relaxed text-slate-400">Auto-updates in realtime whenever pending COD is settled via Company, Admin, Store, or Online — automatically counting down to ₹0.</p>

                    <div class="flex items-center gap-2">
                      <button id="${pfx}-rt-sync" type="button" ${isSyncing ? "disabled" : ""} class="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[10px] font-black text-slate-200 disabled:opacity-50">${isSyncing ? "Syncing..." : "↻ Sync Now"}</button>
                      ${
                        bucket.balance > 0
                          ? `<button id="${pfx}-rt-payfull" type="button" ${busy ? "disabled" : ""} class="flex-1 rounded-xl bg-emerald-500 px-3 py-2 text-[10px] font-black text-slate-950 disabled:opacity-50">${busy ? "Opening..." : `⚡ Settle Full Pending (₹${Math.ceil(bucket.balance)}) `}</button>`
                          : `<div class="flex-1 rounded-xl bg-emerald-500/15 px-3 py-2 text-center text-[10px] font-black text-emerald-300">✓ All ${label} COD Cleared (₹0)</div>`
                      }
                    </div>
                  </div>`
                : ""
            }
          </div>`;
      })()}

      ${
        dueMerchants.length > 0
          ? `<div class="space-y-1.5 text-[11px]">${dueMerchants
              .map(
                (m) =>
                  `<div class="flex justify-between rounded-xl bg-slate-950 px-3 py-1.5"><span class="text-slate-200 font-semibold truncate">${esc(m.shop_name)}</span><span class="font-mono font-bold ${accentText}">Due ₹${Number(m.due_amount).toFixed(0)}</span></div>`
              )
              .join("")}</div>`
          : `<p class="text-[11px] text-slate-400">No pending COD ${label.toLowerCase()} cash held.</p>`
      }

      <!-- Deposit ${label} Floating Cash Online -->
      <div class="rounded-2xl border border-emerald-500/30 bg-slate-950 p-3 space-y-2 text-xs">
        <p class="text-[11px] font-black text-emerald-300">💳 Deposit ${label} Floating Cash (Online)</p>
        ${
          dueMerchants.length > 0
            ? `<select id="${pfx}-dep-merc" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white">
                ${dueMerchants
                  .map(
                    (m) =>
                      `<option value="${esc(m.merchant_id)}"${
                        (isG ? riderFoodState.kiranaDepositMerchantId : riderFoodState.depositMerchantId) === m.merchant_id ? " selected" : ""
                      }>${esc(m.shop_name)} (Due ₹${Number(m.due_amount).toFixed(0)})</option>`
                  )
                  .join("")}
              </select>`
            : ""
        }
        <div class="flex items-center gap-2">
          <input id="${pfx}-dep-amt" type="number" min="1" value="${esc(isG ? riderFoodState.kiranaDepositAmount : riderFoodState.depositAmount)}" placeholder="Enter Amount (₹)" class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-white"/>
          <button id="${pfx}-dep-pay" type="button" ${busy ? "disabled" : ""} class="shrink-0 whitespace-nowrap rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-black text-slate-950 disabled:opacity-50">
            ${busy ? "Opening..." : "Pay Online"}
          </button>
        </div>
      </div>

      <!-- ${label} COD Orders & Deposit History -->
      <div class="rounded-2xl border border-slate-800 bg-slate-950 p-3 space-y-2">
        <div class="flex items-center justify-between">
          <p class="text-[10px] font-black uppercase tracking-wider text-slate-300">📜 ${label} COD &amp; Deposit History (${bucket.rows.length})</p>
          <button id="${pfx}-dep-ref" type="button" class="text-[10px] font-bold text-emerald-400">Refresh</button>
        </div>
        <div class="max-h-44 overflow-y-auto space-y-1.5 text-[11px]">
          ${
            bucket.rows.length === 0
              ? `<p class="py-3 text-center text-slate-500">No COD ${label.toLowerCase()} transactions yet.</p>`
              : bucket.rows
                  .map((row) => {
                    const isAdd = row.entry_type === "cod_collected";
                    const mName = riderFoodState.merchantNames[row.merchant_id] || shopFallback;
                    const mPhone = riderFoodState.merchantPhones[row.merchant_id] || "";
                    const lbl =
                      row.entry_type === "cod_collected"
                        ? "COD PAYMENT RECEIVED"
                        : row.entry_type === "merchant_direct_settle"
                        ? `Direct to ${shopFallback} (Zeroed)`
                        : row.entry_type === "delivery_auto_settle"
                        ? "Online Auto-Settle"
                        : row.entry_type === "overdue_delivery_deduct"
                        ? "3d Overdue Deduct"
                        : "Online Deposit";
                    return `
                      <div class="flex items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-900 px-3 py-2">
                        <div class="min-w-0">
                          <p class="truncate font-bold text-white">${esc(mName)}${mPhone ? ` · <a href="tel:${esc(mPhone)}" class="text-sky-400">${esc(mPhone)}</a>` : ""}</p>
                          <p class="truncate text-[10px] text-slate-400">${esc(lbl)}${row.utr_no && row.utr_no !== lbl ? ` · ${esc(row.utr_no)}` : ""} · ${new Date(row.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</p>
                        </div>
                        <span class="shrink-0 font-mono font-black ${isAdd ? accentText : "text-emerald-400"}">${isAdd ? "+" : "-"}₹${Number(row.amount).toFixed(0)}</span>
                      </div>`;
                  })
                  .join("")
          }
        </div>
      </div>

      <!-- ${label} Order Delivery Fee Payout History -->
      <div class="rounded-2xl border ${accentBorder} bg-slate-950 p-3 space-y-2">
        <p class="text-[10px] font-black uppercase tracking-wider ${accentText}">${icon} ${label} Delivery Payouts (${bucket.hist.length})</p>
        <div class="max-h-56 overflow-y-auto space-y-2 text-[11px]">
          ${
            bucket.hist.length === 0
              ? `<p class="py-3 text-center text-slate-500">No delivered ${label.toLowerCase()} orders yet.</p>`
              : bucket.hist
                  .map((o) => {
                    const mName = riderFoodState.merchantNames[o.merchant_id] || shopFallback;
                    const mPhone = riderFoodState.merchantPhones[o.merchant_id] || "";
                    const oCode = foodOrderCode(o, mPhone);
                    const totalKm = (Number(o.distance_km || 0) + Number(o.pickup_distance_km || 0)).toFixed(1);
                    const dFee = Number(o.delivery_fee || 0) + Number(o.pickup_fee || 0);
                    const isCod = o.payment_mode === "cod";
                    const isPaid = isCod || o.rider_pay_status === "paid";
                    const isConf = Boolean(o.rider_pay_confirmed);
                    const utrDisp = isCod ? "COD PAYMENT RECEIVED" : String(o.rider_pay_utr || "-");
                    return `
                      <div class="rounded-2xl border ${isPaid ? "border-emerald-500/40" : accentBorder} bg-slate-900 p-2.5 space-y-1.5">
                        <div class="flex items-center justify-between gap-2">
                          <span class="font-mono font-black ${accentText}">${esc(oCode)}</span>
                          <span class="rounded-full px-2 py-0.5 text-[9px] font-black ${isConf ? "bg-emerald-500 text-slate-950" : isPaid ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"}">${isConf ? "CONFIRMED ✓" : isPaid ? (isG ? "PAID BY STORE" : "PAID BY REST") : (isG ? "PENDING BY STORE" : "PENDING BY REST")}</span>
                        </div>
                        <div class="flex items-center justify-between gap-2">
                          <span class="truncate font-bold text-white">${esc(mName)}</span>
                          ${mPhone ? `<a href="tel:${esc(mPhone)}" class="shrink-0 rounded-lg bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-300">📞 ${esc(mPhone)}</a>` : ""}
                        </div>
                        <div class="flex items-center justify-between text-slate-300">
                          <span>Distance: <b class="text-white">${totalKm} km</b></span>
                          <span class="font-mono font-black text-emerald-400">Fee: ₹${dFee}</span>
                        </div>
                        ${
                          isPaid
                            ? `<div class="flex items-center justify-between gap-2 rounded-xl bg-slate-950 px-2.5 py-2">
                                <p class="truncate text-[10px] text-emerald-300">UTR: <b class="font-mono text-white">${esc(utrDisp)}</b></p>
                                <button type="button" data-rf-openproof="${esc(o.id)}" class="shrink-0 rounded-lg bg-sky-500 px-2.5 py-1 text-[10px] font-black text-slate-950">${isConf ? "View Proof" : "View & Confirm"}</button>
                              </div>`
                            : `<p class="text-[10px] ${accentText}/90">Waiting for ${shopFallback.toLowerCase()} UPI payment...</p>`
                        }
                        <div class="flex flex-wrap items-center justify-between gap-1 border-t border-slate-800/80 pt-1.5 text-[9px] text-slate-400">
                          <span>Delivered: ${o.delivered_at ? esc(new Date(o.delivered_at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })) : "—"}</span>
                          <span>${isPaid ? `Paid: ${o.rider_paid_at || o.cod_payment_date ? esc(new Date(o.rider_paid_at || o.cod_payment_date).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })) : "—"}` : "Pending"}</span>
                        </div>
                      </div>`;
                  })
                  .join("")
          }
        </div>
      </div>
    </div>`;
}

export function renderRiderFoodFloatingWalletHtml(): string {
  const proofModal = (() => {
    if (!riderFoodState.payoutModalOrderId) return "";
    const o = riderFoodState.history.find((x) => x.id === riderFoodState.payoutModalOrderId);
    if (!o) return "";
    const isG = o.order_type === "grocery";
    const mName = riderFoodState.merchantNames[o.merchant_id] || (isG ? "Kirana Store" : "Restaurant");
    const mPhone = riderFoodState.merchantPhones[o.merchant_id] || "";
    const oCode = foodOrderCode(o, mPhone);
    const totalKm = (Number(o.distance_km || 0) + Number(o.pickup_distance_km || 0)).toFixed(1);
    const dFee = Number(o.delivery_fee || 0) + Number(o.pickup_fee || 0);
    const isCod = o.payment_mode === "cod";
    const isConf = Boolean(o.rider_pay_confirmed);
    const utrDisp = isCod ? "COD PAYMENT RECEIVED" : String(o.rider_pay_utr || "-");
    return `
      <div class="fixed inset-0 z-[9998] flex items-center justify-center bg-slate-950/92 p-4 backdrop-blur-md">
        <div class="w-full max-w-sm rounded-3xl border border-emerald-500/45 bg-slate-900 p-5 space-y-3 shadow-2xl">
          <div class="flex items-center justify-between">
            <div>
              <p class="font-mono text-sm font-black ${isG ? "text-red-300" : "text-amber-300"}">${esc(oCode)}</p>
              <p class="text-[11px] font-bold text-emerald-400">${isG ? "Kirana Store" : "Restaurant"} Delivery Fee Proof</p>
            </div>
            <button id="rf-proof-x" type="button" class="rounded-xl border border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-300">Close</button>
          </div>
          <div class="rounded-2xl bg-slate-950 p-3 text-xs space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="font-black text-white">${esc(mName)}</span>
              ${mPhone ? `<a href="tel:${esc(mPhone)}" class="shrink-0 rounded-lg bg-sky-500 px-2.5 py-1 text-[10px] font-black text-slate-950">📞 ${esc(mPhone)}</a>` : ""}
            </div>
            <div class="flex justify-between text-slate-300"><span>Total Distance</span><b class="text-white">${totalKm} km</b></div>
            <div class="flex justify-between text-slate-300"><span>Delivery Fee</span><b class="font-mono text-emerald-400">₹${dFee}</b></div>
            <div class="flex justify-between text-slate-300"><span>UTR / Mode</span><b class="font-mono text-amber-300">${esc(utrDisp)}</b></div>
          </div>
          ${
            o.rider_pay_proof_url
              ? `<a href="${esc(o.rider_pay_proof_url)}" target="_blank" class="block overflow-hidden rounded-2xl border border-sky-500/40 bg-slate-950">
                  <img src="${esc(o.rider_pay_proof_url)}" alt="Proof" class="max-h-64 w-full object-contain"/>
                </a>`
              : `<p class="rounded-2xl bg-slate-950 p-4 text-center text-xs text-slate-400">No screenshot uploaded (${isCod ? "Direct Cash / COD" : "UPI UTR"}).</p>`
          }
          ${
            !isConf
              ? `<button type="button" data-rf-confirm="${esc(o.id)}" class="w-full rounded-2xl bg-emerald-500 py-3 text-xs font-black text-slate-950">✓ Confirm Payment Received</button>`
              : `<p class="text-center text-xs font-black text-emerald-400">✓ Confirmed Received</p>`
          }
        </div>
      </div>`;
  })();

  return `
    <div class="space-y-3">
      ${renderSingleFloatingWalletCard("food")}
      ${renderSingleFloatingWalletCard("grocery")}
      ${proofModal}
    </div>`;
}

export function renderRiderFoodSectionHtml(
  profile: any,
  gps: { lat: number; lng: number } | null
): string {
  const af = riderFoodState.active;
  if (af) {
    const isPicked = ["picked_up", "out_for_delivery", "reached_drop"].includes(af.status);
    const isDrop = af.status === "reached_drop";
    const isOnlinePaid = af.payment_mode === "online_paid";
    const isTransferHandover = af.transfer_status === "accepted" && !isPicked;
    const reachedRest = riderFoodState.reachedRestIds.has(af.id) || isTransferHandover;
    const merc = riderFoodState.activeMerchant;
    const cust = riderFoodState.activeCustomer;
    const oCode = foodOrderCode(af, merc?.phone || riderFoodState.merchantPhones[af.merchant_id]);
    const gUrl = (la: number, ln: number) => `https://www.google.com/maps/dir/?api=1&destination=${la},${ln}`;
    const mapLat = isPicked ? Number(af.drop_lat || af.pickup_lat || 28.36) : Number(af.pickup_lat || 28.36);
    const mapLng = isPicked ? Number(af.drop_lng || af.pickup_lng || 76.91) : Number(af.pickup_lng || 76.91);
    const pad = 0.008;
    const bbox = `${mapLng - pad},${mapLat - pad},${mapLng + pad},${mapLat + pad}`;
    const mapSrc = `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${mapLat},${mapLng}`;
    const itemsHtml = (af.items_json || []).map((i: any) => `<span class="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1 text-[11px] font-bold text-white">${esc(i.name)} × ${esc(i.qty)}</span>`).join("");

    const wrapClass = riderFoodState.fullViewOpen
      ? `fixed inset-0 z-[9990] overflow-y-auto bg-slate-950 p-3 pb-10`
      : `space-y-3`;
    const wrapStyle = riderFoodState.fullViewOpen
      ? ` style="padding-top:max(env(safe-area-inset-top,0px),36px)"`
      : ``;

    return `
      <div class="${wrapClass}"${wrapStyle}>
        <div class="${riderFoodState.fullViewOpen ? "mx-auto max-w-md " : ""}space-y-3">
          <!-- Header (compact inline by default, tap Full View to expand) -->
          <div class="flex items-center justify-between gap-2 rounded-3xl border ${af.order_type === "grocery" ? "border-red-500/50" : "border-amber-400/40"} bg-slate-900 p-3.5 shadow-xl">
            <div class="min-w-0 space-y-0.5">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="rounded-full ${af.order_type === "grocery" ? "bg-red-600 text-white" : "bg-amber-400 text-slate-950"} px-2.5 py-0.5 text-[10px] font-black uppercase">${isTransferHandover ? (af.order_type === "grocery" ? "🤝 TRANSFER KIRANA" : "🤝 TRANSFER FOOD") : (af.order_type === "grocery" ? "🛒 KIRANA" : "🍔 FOOD")}</span>
                <span class="font-mono text-xs font-black ${af.order_type === "grocery" ? "text-red-300" : "text-amber-300"}">${esc(oCode)}</span>
              </div>
              <p class="truncate text-[11px] font-bold text-emerald-400">${!isPicked ? (isTransferHandover ? "Handover: Verify Transfer OTP" : !reachedRest ? (af.order_type === "grocery" ? "Step 1: Go to Kirana" : "Step 1: Go to Restaurant") : "Step 2: Verify Pickup OTP") : !isDrop ? "Step 3: Deliver to Customer" : "Step 4: Complete Payment & Drop"}</p>
            </div>
            <div class="flex shrink-0 items-center gap-2">
              <div class="text-right">
                <p class="text-[9px] font-bold text-slate-400">EARN</p>
                <p class="font-mono text-lg font-black text-emerald-400 leading-none">₹${Number(af.delivery_fee || 0) + Number(af.pickup_fee || 0)}</p>
              </div>
              <button id="btn-rf-fullview" type="button" class="rounded-xl border border-sky-400/50 bg-sky-500/15 px-2.5 py-2 text-[10px] font-black text-sky-300">${riderFoodState.fullViewOpen ? "↙ Exit" : "⤢ Full View"}</button>
            </div>
          </div>

          <!-- Embedded Live Map -->
          <div class="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-lg">
            <iframe src="${mapSrc}" class="h-44 w-full border-0" loading="lazy"></iframe>
            <div class="flex items-center justify-between px-3 py-2 text-[11px]">
              <span class="truncate font-bold text-white">${!isPicked ? `📍 Pickup: ${esc(merc?.shop_name || af.pickup_address)}` : `📍 Drop: ${esc(af.drop_address)}`}</span>
              ${
                !isPicked
                  ? `<a href="${gUrl(af.pickup_lat, af.pickup_lng)}" class="shrink-0 rounded-xl bg-emerald-500 px-3 py-1.5 text-[11px] font-black text-slate-950">🧭 NAV Pickup</a>`
                  : `<a href="${gUrl(af.drop_lat, af.drop_lng)}" class="shrink-0 rounded-xl bg-sky-400 px-3 py-1.5 text-[11px] font-black text-slate-950">🧭 NAV Drop</a>`
              }
            </div>
          </div>

          <!-- Step 1: Restaurant Details -> Reached Restaurant -->
          ${
            !isPicked && !reachedRest
              ? `<div class="rounded-3xl border ${af.order_type === "grocery" ? "border-red-500/50" : "border-amber-500/40"} bg-slate-900 p-4 space-y-3 shadow-lg">
                  <div class="flex items-center justify-between gap-3">
                    <div class="flex min-w-0 items-center gap-3">
                      ${merc?.shop_image_url ? `<img src="${esc(merc.shop_image_url)}" class="h-14 w-14 shrink-0 rounded-2xl object-cover border ${af.order_type === "grocery" ? "border-red-500/50" : "border-amber-400/40"}"/>` : `<div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-slate-800 text-2xl">${af.order_type === "grocery" ? "🛒" : "🏪"}</div>`}
                      <div class="min-w-0">
                        <p class="text-[10px] font-bold uppercase ${af.order_type === "grocery" ? "text-red-400" : "text-amber-300"}">${af.order_type === "grocery" ? "Pickup Kirana Store" : "Pickup Restaurant"}</p>
                        <p class="truncate text-base font-black text-white">${esc(merc?.shop_name || (af.order_type === "grocery" ? "Kirana Store" : "Restaurant"))}</p>
                        <p class="text-xs text-slate-400">${esc([merc?.area_locality, merc?.city_village].filter(Boolean).join(", ") || af.pickup_address)}</p>
                      </div>
                    </div>
                    ${merc?.phone ? `<a href="tel:${esc(merc.phone)}" class="shrink-0 rounded-xl ${af.order_type === "grocery" ? "bg-red-600 text-white" : "bg-amber-400 text-slate-950"} px-3.5 py-2 text-xs font-black">📞 Call</a>` : ""}
                  </div>
                  <button id="btn-rf-reachrest" type="button" class="w-full rounded-2xl ${af.order_type === "grocery" ? "bg-gradient-to-r from-red-600 to-emerald-400 text-white" : "bg-gradient-to-r from-amber-400 to-emerald-400 text-slate-950"} py-3.5 text-sm font-black shadow-lg">${af.order_type === "grocery" ? "✓ Reached Kirana" : "✓ Reached Restaurant"}</button>
                </div>`
              : !isPicked && reachedRest
              ? `<!-- Step 2: Reached Restaurant -> Show Order + Customer + Pickup OTP -->
                <div class="rounded-3xl border border-emerald-500/40 bg-slate-900 p-4 space-y-3 shadow-lg">
                  <div class="flex items-center justify-between">
                    <p class="text-xs font-black uppercase ${isTransferHandover ? "text-amber-300" : "text-emerald-300"}">${isTransferHandover ? "🤝 Transfer Handover OTP" : "📦 Order &amp; Customer Details"}</p>
                    <span class="rounded-full px-2.5 py-0.5 text-[10px] font-black ${isOnlinePaid ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-400/20 text-amber-300"}">${isOnlinePaid ? "PAID ONLINE" : `COD ₹${esc(af.total_amount)}`}</span>
                  </div>
                  ${isTransferHandover ? `<p class="rounded-xl border border-amber-400/35 bg-amber-950/35 px-3 py-2 text-[11px] font-semibold text-amber-100">Ask the previous rider for the 4-digit <b>Transfer OTP</b> — that is your new Pickup OTP. Customer Drop OTP stays unchanged.</p>` : ""}
                  <div class="flex flex-wrap gap-1.5">${itemsHtml}</div>
                  <div class="flex items-center justify-between rounded-2xl bg-slate-950 p-3 text-xs">
                    <div class="min-w-0">
                      <p class="font-black text-white">${esc(cust?.full_name || "Customer")}</p>
                      <p class="truncate text-[11px] text-slate-400">${esc(af.drop_address)}</p>
                    </div>
                    ${cust?.phone ? `<a href="tel:${esc(cust.phone)}" class="shrink-0 rounded-xl bg-sky-500 px-3 py-1.5 font-black text-slate-950">📞 Call</a>` : ""}
                  </div>
                  ${isTransferHandover && merc?.phone ? `<div class="flex items-center justify-between rounded-xl bg-slate-950 px-3 py-2 text-[11px]"><span class="truncate text-slate-300">${af.order_type === "grocery" ? "🛒" : "🏪"} ${esc(merc?.shop_name || (af.order_type === "grocery" ? "Kirana Store" : "Restaurant"))}</span><a href="tel:${esc(merc.phone)}" class="shrink-0 font-bold ${af.order_type === "grocery" ? "text-red-300" : "text-amber-300"}">${af.order_type === "grocery" ? "📞 Call Kirana" : "📞 Call Rest."}</a></div>` : ""}
                  <div class="space-y-2">
                    <input id="inp-rf-potp" maxlength="4" value="${esc(riderFoodState.pickupOtp)}" placeholder="${isTransferHandover ? "Transfer OTP (4-digit)" : "Pickup OTP (4-digit)"}" class="w-full rounded-xl border ${isTransferHandover ? "border-amber-400/70" : "border-emerald-500/50"} bg-slate-950 py-2 text-center font-mono text-sm font-black tracking-[0.2em] text-white"/>
                    <button id="btn-rf-pickup" type="button" class="w-full rounded-2xl bg-emerald-500 py-3.5 text-sm font-black text-slate-950 shadow-lg">${isTransferHandover ? "Verify Transfer OTP & Start Delivery" : "Pick Up Order &amp; Start Delivery"}</button>
                  </div>
                </div>`
              : !isDrop
              ? `<!-- Step 3: Heading to Customer Drop -->
                <div class="rounded-3xl border border-sky-500/40 bg-slate-900 p-4 space-y-3 shadow-lg">
                  <div class="flex items-center justify-between">
                    <p class="text-xs font-black uppercase text-sky-300">🛵 Deliver to Customer</p>
                    <span class="rounded-full px-2.5 py-0.5 text-[10px] font-black ${isOnlinePaid ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-400/20 text-amber-300"}">${isOnlinePaid ? "PAID ✓" : `Collect ₹${esc(af.total_amount)}`}</span>
                  </div>
                  <div class="flex items-center justify-between rounded-2xl bg-slate-950 p-3 text-xs">
                    <div class="min-w-0">
                      <p class="font-black text-white">${esc(cust?.full_name || "Customer")}</p>
                      <p class="text-[11px] text-slate-300">${esc(af.drop_address)}</p>
                    </div>
                    ${cust?.phone ? `<a href="tel:${esc(cust.phone)}" class="shrink-0 rounded-xl bg-emerald-500 px-3.5 py-2 font-black text-slate-950">📞 Call</a>` : ""}
                  </div>
                  <div class="flex flex-wrap gap-1.5">${itemsHtml}</div>
                  <div class="rounded-2xl border border-slate-800 bg-slate-950 p-2.5 space-y-2">
                    <p class="text-[10px] font-black uppercase text-slate-400">🔒 In-App Privacy Chat (Customer)</p>
                    <div class="max-h-28 overflow-y-auto space-y-1">
                      ${
                        riderFoodState.chatMessages.length === 0
                          ? `<p class="py-1.5 text-center text-[10px] text-slate-500">No messages yet</p>`
                          : riderFoodState.chatMessages
                              .map((msg: any) => {
                                const mine = msg.sender_id === profile?.id;
                                return `<div class="flex ${mine ? "justify-end" : "justify-start"}"><span class="rounded-xl px-2.5 py-1 text-[11px] ${mine ? "bg-emerald-500 text-slate-950 font-bold" : "bg-slate-800 text-white"}">${esc(msg.message)}</span></div>`;
                              })
                              .join("")
                      }
                    </div>
                    <form id="rf-chat-form" class="flex gap-1.5">
                      <input id="rf-chat-inp" placeholder="Message customer..." class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"/>
                      <button type="submit" class="shrink-0 rounded-xl bg-emerald-500 px-3.5 text-xs font-black text-slate-950">Send</button>
                    </form>
                  </div>
                  <button id="btn-rf-reachdrop" type="button" class="w-full rounded-2xl bg-sky-400 py-3.5 text-sm font-black text-slate-950 shadow-lg">📍 Reached Drop Location</button>
                </div>`
              : isOnlinePaid
              ? `<div class="rounded-3xl border border-emerald-500/40 bg-emerald-950/30 p-4 text-center space-y-3">
                  <p class="text-sm font-black text-emerald-300">✓ Already Online Paid — Verify Drop OTP</p>
                  <input id="inp-rf-dotp" maxlength="4" value="${esc(riderFoodState.dropOtp)}" placeholder="Drop OTP (4-digit)" class="w-full rounded-xl border border-emerald-500/50 bg-slate-950 py-2 text-center font-mono text-sm font-black tracking-wider text-white"/>
                  <button id="btn-rf-complete-online" type="button" class="w-full rounded-2xl bg-emerald-500 py-3.5 text-sm font-black text-slate-950">Complete Delivery</button>
                </div>`
              : `<div class="rounded-3xl border border-amber-500/40 bg-slate-900 p-4 text-center space-y-2.5">
                  <p class="text-xs font-black text-amber-300">Collect ₹${esc(af.total_amount)} — Merchant QR (${esc(merc?.shop_name || (af.order_type === "grocery" ? "Kirana Store" : "Restaurant"))})</p>
                  ${riderFoodState.qrDataUrl ? `<div class="mx-auto inline-block rounded-2xl bg-white p-2"><img src="${riderFoodState.qrDataUrl}" class="h-44 w-44 rounded-lg"/></div>` : ""}
                  <input id="inp-rf-dotp" maxlength="4" value="${esc(riderFoodState.dropOtp)}" placeholder="Drop OTP (4-digit)" class="w-full rounded-xl border border-emerald-500/50 bg-slate-950 py-2 text-center font-mono text-sm font-black tracking-wider text-white"/>
                  <input id="inp-rf-utr" value="${esc(riderFoodState.doorstepUtr)}" placeholder="If paid via QR: enter UTR No" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"/>
                  <label class="flex cursor-pointer items-center justify-between rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-[11px]"><span class="truncate text-slate-300">${riderFoodState.doorstepProofFile ? `✓ ${esc(riderFoodState.doorstepProofFile.name)}` : "Payment Proof Photo (optional for QR)"}</span><span class="rounded-lg bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-amber-300">Browse</span><input id="inp-rf-proof" type="file" accept="image/*" class="hidden"/></label>
                  <div class="grid grid-cols-2 gap-2">
                    <button id="btn-rf-complete-qr" type="button" class="rounded-xl bg-sky-400 py-3 text-xs font-black text-slate-950">QR Paid (UTR)</button>
                    <button id="btn-rf-complete-cash" type="button" class="rounded-xl bg-amber-400 py-3 text-xs font-black text-slate-950">Collected Cash</button>
                  </div>
                </div>`
          }
          ${
            af.return_to_restaurant
              ? `<div class="rounded-2xl border border-amber-400/50 bg-amber-950/35 p-3 text-xs space-y-2">
                  <p class="font-black text-amber-300">↩ Return Order to ${af.order_type === "grocery" ? "Kirana Store" : "Restaurant"} (${esc(String(af.rider_issue_type || "issue").replace(/_/g, " ").toUpperCase())})</p>
                  <p class="text-[11px] text-amber-100/90">${af.order_type === "grocery" ? "Please return the order to the Kirana store and enter the Return OTP to complete." : "Please return the order to the restaurant and enter the Return/Drop OTP to complete."}</p>
                  <div class="flex gap-2">
                    <a href="${gUrl(af.pickup_lat, af.pickup_lng)}" class="flex-1 rounded-xl bg-sky-500 py-2 text-center font-black text-slate-950">${af.order_type === "grocery" ? "🧭 NAV Kirana" : "🧭 NAV Restaurant"}</a>
                    ${merc?.phone ? `<a href="tel:${esc(merc.phone)}" class="rounded-xl bg-amber-400 px-3 py-2 font-black text-slate-950">📞 Call</a>` : ""}
                  </div>
                  <div class="flex gap-2">
                    <input id="inp-rf-ret-otp" maxlength="4" value="${esc(riderFoodState.dropOtp)}" placeholder="${af.order_type === "grocery" ? "Return OTP" : "Drop OTP"}" class="w-28 rounded-xl border ${af.order_type === "grocery" ? "border-red-500/55" : "border-emerald-500/50"} bg-slate-950 py-2 text-center font-mono text-sm font-black text-white"/>
                    <button id="btn-rf-ret-done" type="button" class="flex-1 rounded-xl bg-emerald-500 py-2 font-black text-slate-950">Complete Return</button>
                  </div>
                </div>`
              : `<button id="btn-rf-open-issue" type="button" class="w-full rounded-2xl border border-red-500/40 bg-red-950/25 py-2.5 text-xs font-black text-red-300">⚠️ Delivery Issue / Transfer / Cancel</button>`
          }
          ${
            riderFoodState.issueModalOpen
              ? `<div class="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm">
                  <div class="w-full max-w-sm rounded-3xl border border-red-500/40 bg-slate-900 p-5 space-y-3 text-xs shadow-2xl">
                    <div class="flex items-center justify-between">
                      <h3 class="text-sm font-black text-white">Delivery Issue / Cancel</h3>
                      <button id="rf-iss-x" type="button" class="text-xs font-bold text-slate-400">Close</button>
                    </div>
                    <div class="space-y-1.5">
                      ${([
                        ["customer_no_call", "📞 Customer is not responding the call"],
                        ["customer_no_chat", "💬 Not answering in chat"],
                        ["accident", "🚑 Met an accident (Camera + GPS proof)"],
                        ["vehicle_transfer", "🛵 Vehicle issue — Transfer Order"],
                      ] as const)
                        .map(
                          ([val, lbl]) =>
                            `<button type="button" data-rf-isstype="${val}" class="w-full rounded-xl border px-3 py-2.5 text-left font-bold ${riderFoodState.issueType === val ? "border-amber-400 bg-amber-500/20 text-amber-200" : "border-slate-700 bg-slate-950 text-slate-300"}">${lbl}</button>`
                        )
                        .join("")}
                    </div>
                    ${
                      riderFoodState.issueType === "accident"
                        ? `<div class="rounded-2xl border border-red-500/35 bg-red-950/30 p-3 space-y-2">
                            <p class="text-[11px] font-bold text-red-200">Only a live camera photo and current GPS location are accepted:</p>
                            <label class="flex cursor-pointer items-center justify-between rounded-xl border border-red-400/50 bg-slate-950 px-3 py-2.5">
                              <span class="truncate ${riderFoodState.accidentFile ? "font-bold text-emerald-300" : "text-slate-300"}">${riderFoodState.accidentFile ? `✓ ${esc(riderFoodState.accidentFile.name)}` : "📷 Open Live Camera (Mandatory)"}</span>
                              <span class="rounded-lg bg-red-500 px-2 py-0.5 text-[10px] font-black text-white">Camera</span>
                              <input id="rf-acc-cam" type="file" accept="image/*" capture="environment" class="hidden"/>
                            </label>
                            <p class="text-[10px] text-sky-300">${riderFoodState.accidentGpsBusy ? "Fetching live GPS location..." : riderFoodState.accidentLat ? `✓ GPS Captured: ${riderFoodState.accidentLat.toFixed(5)}, ${riderFoodState.accidentLng?.toFixed(5)}` : "Live GPS will auto-lock when submitted."}</p>
                          </div>`
                        : riderFoodState.issueType === "vehicle_transfer"
                          ? `<p class="rounded-xl border border-sky-500/35 bg-sky-950/30 px-3 py-2 text-[11px] text-sky-200">The order stays on this screen with a <b>Searching animation</b>. Once another rider accepts, a <b>Transfer OTP</b> will appear — share it as their Pickup OTP. Customer Drop OTP stays unchanged.</p>`
                          : `<p class="rounded-xl border border-amber-500/35 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200">This order must be returned to the store/restaurant and completed using the Return/Drop OTP.</p>`
                    }
                    <button id="rf-iss-submit" type="button" ${riderFoodState.issueBusy ? "disabled" : ""} class="w-full rounded-xl bg-amber-400 py-3 text-sm font-black text-slate-950 disabled:opacity-50">${riderFoodState.issueBusy ? "Processing..." : riderFoodState.issueType === "vehicle_transfer" ? "Transfer Order Now" : "Submit Issue"}</button>
                  </div>
                </div>`
              : ""
          }
        </div>
      </div>`;
  }

  // Outgoing Transfer Handover Card (remains on old rider screen until new rider verifies Transfer OTP)
  const ot = riderFoodState.outgoingTransfer;
  if (ot) {
    const isAccepted = ot.transfer_status === "accepted";
    const mName = riderFoodState.merchantNames[ot.merchant_id] || "Restaurant";
    const mPhone = riderFoodState.merchantPhones[ot.merchant_id] || "";
    const oCode = foodOrderCode(ot, mPhone);
    const nr = riderFoodState.transferNewRider;
    const otpDigits = String(ot.transfer_otp || ot.pickup_otp || "----");
    return `
      <div class="rounded-3xl border ${isAccepted ? "border-emerald-400/70 bg-gradient-to-b from-emerald-950/55 to-slate-900" : "border-amber-400/65 bg-gradient-to-b from-amber-950/45 to-slate-900"} p-5 space-y-4 shadow-2xl">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="rounded-full ${isAccepted ? "bg-emerald-500 text-slate-950" : "bg-amber-400 text-slate-950"} px-2.5 py-0.5 text-[10px] font-black uppercase">${isAccepted ? "🤝 RIDER ACCEPTED" : "🔄 TRANSFERRING"}</span>
            <span class="font-mono text-xs font-black text-amber-300">${esc(oCode)}</span>
          </div>
          <span class="font-mono text-sm font-black text-emerald-400">₹${Number(ot.delivery_fee || 0) + Number(ot.pickup_fee || 0)}</span>
        </div>

        ${!isAccepted
          ? `<div class="rounded-2xl border border-amber-400/35 bg-slate-950/80 p-5 text-center space-y-3">
              <div class="relative mx-auto flex h-16 w-16 items-center justify-center">
                <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400/35"></span>
                <span class="absolute inline-flex h-12 w-12 animate-pulse rounded-full bg-amber-400/25"></span>
                <span class="relative flex h-10 w-10 items-center justify-center rounded-full bg-amber-400 text-xl text-slate-950 font-black">🛵</span>
              </div>
              <div class="space-y-1">
                <p class="text-sm font-black text-amber-200">Searching nearby replacement rider...</p>
                <p class="text-[11px] text-slate-400">Your order remains on this screen. Once another rider accepts, the <b>Transfer OTP</b> will appear here.</p>
              </div>
            </div>`
          : `<div class="rounded-2xl border border-emerald-400/50 bg-slate-950/90 p-4 text-center space-y-2.5">
              <p class="text-[10px] font-black uppercase tracking-widest text-emerald-300">TRANSFER OTP (NEW PICKUP OTP)</p>
              <div class="mx-auto inline-flex items-center justify-center rounded-xl border-2 border-emerald-400/70 bg-emerald-500/15 px-4 py-1.5 font-mono text-xl font-black tracking-[0.25em] text-white shadow-inner">${esc(otpDigits)}</div>
              <p class="text-[11px] text-emerald-100/90">Share this <b>Transfer OTP</b> with the incoming rider. Once entered, their delivery starts immediately.</p>
              <p class="text-[10px] font-bold text-amber-300">🔒 Customer's Drop OTP remains unchanged.</p>
            </div>
            ${nr ? `<div class="flex items-center justify-between gap-2 rounded-2xl border border-slate-700 bg-slate-950 p-3 text-xs">
              <div class="min-w-0">
                <p class="text-[10px] font-bold uppercase text-sky-300">New Assigned Rider</p>
                <p class="truncate text-sm font-black text-white">${esc(nr.full_name || "Rider")}</p>
                <p class="text-[10px] text-slate-400">${esc(nr.vehicle_type || "Bike")} ${nr.vehicle_number ? "· " + esc(nr.vehicle_number) : ""}</p>
              </div>
              ${nr.phone ? `<a href="tel:${esc(nr.phone)}" class="shrink-0 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-black text-slate-950">📞 Call</a>` : ""}
            </div>` : `<p class="text-center text-[11px] text-slate-400">Replacement rider details loading...</p>`}`
        }

        <div class="rounded-2xl bg-slate-950/75 border border-slate-800 p-3 text-[11px] space-y-1">
          <p class="truncate font-bold text-amber-200">🏪 ${esc(mName)}</p>
          <p class="truncate text-slate-300">● Pickup: ${esc(ot.pickup_address)}</p>
          <p class="truncate text-white">● Drop: ${esc(ot.drop_address)}</p>
        </div>

        ${!isAccepted
          ? `<button id="btn-rf-cancel-transfer" type="button" ${riderFoodState.cancelTransferBusy ? "disabled" : ""} class="w-full rounded-2xl border border-red-500/45 bg-red-950/35 py-2.5 text-xs font-black text-red-200 disabled:opacity-50">${riderFoodState.cancelTransferBusy ? "Cancelling..." : "✕ Cancel Transfer (Keep Order)"}</button>`
          : `<p class="text-center text-[10px] text-slate-400">This card will disappear automatically once the new rider verifies the OTP.</p>`
        }
      </div>`;
  }

  if (!profile?.is_online) return "";
  if (riderFoodState.floatingSummary.food_id_blocked) {
    return `<div class="rounded-3xl border border-red-500/60 bg-red-950/40 p-4 text-center text-xs font-bold text-red-200">
      Food ID Blocked — Clear pending COD floating cash in Wallet to receive food orders again.
    </div>`;
  }
  const cLat = gps ? gps.lat : profile?.current_lat;
  const cLng = gps ? gps.lng : profile?.current_lng;
  const list = riderFoodState.incoming.filter((o) => {
    if (riderFoodState.rejectedIds.includes(o.id)) return false;
    if (o.order_type === "grocery" && !profile?.mode_grocery) return false;
    if (o.order_type !== "grocery" && !profile?.mode_food) return false;
    if (cLat != null && cLng != null && o.pickup_lat && o.pickup_lng) {
      return hKm(cLat, cLng, Number(o.pickup_lat), Number(o.pickup_lng)) <= maxFoodWaveKm(o.marked_ready_at || o.created_at);
    }
    return true;
  });
  if (list.length === 0) return "";

  return `
    <div class="space-y-2.5">
      ${list
        .map((o) => {
          const pKm = cLat != null && cLng != null && o.pickup_lat && o.pickup_lng ? hKm(cLat, cLng, o.pickup_lat, o.pickup_lng) : 1;
          const activeRate = o.order_type === "grocery" ? riderFoodState.grocerySettings : riderFoodState.settings;
          const pFee = Math.round(pKm * Number(activeRate.pickup_per_km || 5));
          const dFee = Number(o.delivery_fee || Math.round(Number(o.distance_km || 1) * Number(activeRate.drop_per_km || 10)));
          const totalEarn = pFee + dFee;
          const isCodBlockedOrder = riderFoodState.floatingSummary.food_cod_blocked && o.payment_mode !== "online_paid";
          return `
            <div class="surface-card rounded-3xl border border-rose-500/45 bg-slate-900 p-4 space-y-2.5 shadow-xl">
              <div class="flex items-center justify-between gap-1.5">
                <span class="shrink-0 text-lg font-black text-emerald-400">₹${totalEarn}</span>
                <div class="flex min-w-0 items-center gap-1 whitespace-nowrap text-[9.5px] font-bold">
                  <span class="shrink-0 rounded-full ${o.order_type === "grocery" ? "border border-red-400/60 bg-red-600/25 text-red-300" : "border border-amber-400/50 bg-amber-400/20 text-amber-300"} px-2.5 py-0.5 font-black uppercase">${o.order_type === "grocery" ? (o.transfer_status === "searching" ? "🤝 TRANSFER KIRANA" : "🛒 KIRANA") : (o.transfer_status === "searching" ? "🤝 TRANSFER FOOD" : "🍔 FOOD")}</span>
                  <span class="shrink-0 rounded-full bg-sky-500/15 px-2 py-0.5 text-sky-300">P: ${pKm}km (₹${pFee})</span>
                  <span class="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-emerald-300">D: ${Number(o.distance_km || 0).toFixed(1)}km (₹${dFee})</span>
                </div>
              </div>
              <p class="text-xs font-semibold text-emerald-300">● ${esc(o.pickup_address)}</p>
              <p class="text-xs font-semibold text-red-300">● ${esc(o.drop_address)}</p>
              <div class="grid grid-cols-3 gap-2">
                <button data-rf-rej="${esc(o.id)}" type="button" class="rounded-xl border border-red-500/35 bg-red-500/10 py-2.5 text-xs font-bold text-red-300">Reject</button>
                <button data-rf-acc="${esc(o.id)}" type="button" ${isCodBlockedOrder ? "disabled" : ""} class="col-span-2 rounded-xl ${isCodBlockedOrder ? "bg-slate-800 text-amber-300" : o.order_type === "grocery" ? "bg-red-600 text-white" : "bg-rose-500 text-white"} py-2.5 text-xs font-black disabled:opacity-70">${isCodBlockedOrder ? "COD Blocked — Clear Floating" : o.order_type === "grocery" ? "Accept Kirana Order" : "Accept Food Order"}</button>
              </div>
            </div>`;
        })
        .join("")}
    </div>`;
}

export function bindRiderFoodEvents(
  sb: SupabaseClient,
  profile: any,
  gps: { lat: number; lng: number } | null,
  toast: (m: string) => void,
  render: () => void,
  stopRing: () => void
) {
  document.getElementById("rf-dep-merc")?.addEventListener("change", (e) => {
    riderFoodState.depositMerchantId = (e.target as HTMLSelectElement).value;
    const f = riderFoodState.floatingSummary.by_merchant.find((m) => m.merchant_id === riderFoodState.depositMerchantId);
    if (f) riderFoodState.depositAmount = String(Math.ceil(Number(f.due_amount || 0)));
    render();
  });
  document.getElementById("rf-dep-amt")?.addEventListener("input", (e) => {
    riderFoodState.depositAmount = (e.target as HTMLInputElement).value;
  });
  document.getElementById("rf-dep-ref")?.addEventListener("click", () => {
    void refreshRiderFood(sb, profile).then(render);
  });
  (["food", "grocery"] as const).forEach((kind) => {
    const pfx = kind === "grocery" ? "kf" : "rf";
    document.getElementById(`${pfx}-rt-settle-btn`)?.addEventListener("click", () => {
      riderFoodState.rtPanelOpen[kind] = !riderFoodState.rtPanelOpen[kind];
      if (riderFoodState.rtPanelOpen[kind]) {
        const b = computeFloatingBucket(kind);
        if (b.balance > 0) {
          if (kind === "grocery") {
            riderFoodState.kiranaDepositAmount = String(Math.ceil(b.balance));
            if (b.by_merchant[0]) riderFoodState.kiranaDepositMerchantId = b.by_merchant[0].merchant_id;
          } else {
            riderFoodState.depositAmount = String(Math.ceil(b.balance));
            if (b.by_merchant[0]) riderFoodState.depositMerchantId = b.by_merchant[0].merchant_id;
          }
        }
        render();
        void refreshRiderFood(sb, profile).then(render);
      } else {
        render();
      }
    });
    document.getElementById(`${pfx}-rt-sync`)?.addEventListener("click", async () => {
      riderFoodState.rtSyncing[kind] = true;
      render();
      try {
        await refreshRiderFood(sb, profile);
        const cur = computeFloatingBucket(kind).balance;
        toast(`${kind === "grocery" ? "Kirana" : "Food"} synced live — Pending: ₹${cur.toFixed(0)}`);
      } finally {
        riderFoodState.rtSyncing[kind] = false;
        render();
      }
    });
    document.getElementById(`${pfx}-rt-payfull`)?.addEventListener("click", () => {
      const b = computeFloatingBucket(kind);
      if (b.balance < 1) {
        toast("All pending COD is already settled (₹0).");
        return;
      }
      if (kind === "grocery") {
        riderFoodState.kiranaDepositAmount = String(Math.ceil(b.balance));
        if (b.by_merchant[0]) riderFoodState.kiranaDepositMerchantId = b.by_merchant[0].merchant_id;
      } else {
        riderFoodState.depositAmount = String(Math.ceil(b.balance));
        if (b.by_merchant[0]) riderFoodState.depositMerchantId = b.by_merchant[0].merchant_id;
      }
      const payBtn = document.getElementById(`${pfx}-dep-pay`) as HTMLButtonElement | null;
      payBtn?.click();
    });
  });
  document.getElementById("kf-dep-merc")?.addEventListener("change", (e) => {
    riderFoodState.kiranaDepositMerchantId = (e.target as HTMLSelectElement).value;
    const kb = computeFloatingBucket("grocery");
    const f = kb.by_merchant.find((m) => m.merchant_id === riderFoodState.kiranaDepositMerchantId);
    if (f) riderFoodState.kiranaDepositAmount = String(Math.ceil(Number(f.due_amount || 0)));
    render();
  });
  document.getElementById("kf-dep-amt")?.addEventListener("input", (e) => {
    riderFoodState.kiranaDepositAmount = (e.target as HTMLInputElement).value;
  });
  document.getElementById("kf-dep-ref")?.addEventListener("click", () => {
    void refreshRiderFood(sb, profile).then(render);
  });
  document.getElementById("kf-dep-pay")?.addEventListener("click", async () => {
    const amt = Number(riderFoodState.kiranaDepositAmount || 0);
    if (!Number.isFinite(amt) || amt < 1) {
      toast("Enter deposit amount (min ₹1).");
      return;
    }
    riderFoodState.kiranaDepositBusy = true;
    render();
    try {
      const { data: sess } = await sb.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) throw new Error("Please sign in again.");
      const res = await fetch(`${RAZORPAY_API_BASE}/api/razorpay/create-payment-link`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          purpose: "food_floating_cash",
          amountInr: amt,
          merchantId: riderFoodState.kiranaDepositMerchantId || undefined,
          returnTo: "",
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.shortUrl) throw new Error(j.error || "Could not create payment link.");
      toast("Opening Secure Checkout...");
      const linkEl = document.createElement("a");
      linkEl.href = j.shortUrl;
      linkEl.target = "_blank";
      linkEl.rel = "noopener noreferrer";
      document.body.appendChild(linkEl);
      linkEl.click();
      linkEl.remove();
    } catch (err: any) {
      toast(err?.message || "Payment error");
    } finally {
      riderFoodState.kiranaDepositBusy = false;
      render();
    }
  });
  document.querySelectorAll<HTMLElement>("[data-rf-openproof]").forEach((b) => {
    b.onclick = () => {
      riderFoodState.payoutModalOrderId = b.dataset.rfOpenproof || "";
      render();
    };
  });
  document.getElementById("rf-proof-x")?.addEventListener("click", () => {
    riderFoodState.payoutModalOrderId = "";
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-rf-confirm]").forEach((b) => {
    b.onclick = async () => {
      const oid = b.dataset.rfConfirm || "";
      if (!oid) return;
      await sb.from("commerce_orders").update({ rider_pay_confirmed: true }).eq("id", oid);
      riderFoodState.payoutModalOrderId = "";
      toast("Payment received confirmed!");
      await refreshRiderFood(sb, profile);
      render();
    };
  });
  document.getElementById("rf-dep-pay")?.addEventListener("click", async () => {
    const amt = Number(riderFoodState.depositAmount || 0);
    if (!Number.isFinite(amt) || amt < 1) {
      toast("Enter deposit amount (min ₹1).");
      return;
    }
    riderFoodState.depositBusy = true;
    render();
    try {
      const { data: sess } = await sb.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) throw new Error("Please sign in again.");
      const res = await fetch(`${RAZORPAY_API_BASE}/api/razorpay/create-payment-link`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          purpose: "food_floating_cash",
          amountInr: amt,
          merchantId: riderFoodState.depositMerchantId || undefined,
          returnTo: "",
        }),
      });
      const j = await res.json();
      if (!res.ok || !j.shortUrl) throw new Error(j.error || "Could not create payment link.");
      toast("Opening Secure Checkout...");
      // Direct anchor click opens immediately in Android system browser (avoids WebView window.open block)
      const linkEl = document.createElement("a");
      linkEl.href = j.shortUrl;
      linkEl.target = "_blank";
      linkEl.rel = "noopener noreferrer";
      document.body.appendChild(linkEl);
      linkEl.click();
      linkEl.remove();
    } catch (err: any) {
      toast(err?.message || "Payment error");
    } finally {
      riderFoodState.depositBusy = false;
      render();
    }
  });

  document.querySelectorAll<HTMLElement>("[data-rf-rej]").forEach((b) => {
    b.onclick = () => {
      stopRing();
      riderFoodState.rejectedIds.push(b.dataset.rfRej || "");
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-rf-acc]").forEach((b) => {
    b.onclick = async () => {
      const btn = b as HTMLButtonElement;
      if (btn.disabled) return;
      btn.disabled = true;
      const prevTxt = btn.textContent || "Accept Food Order";
      btn.textContent = "Accepting...";
      stopRing();
      try {
        const oid = b.dataset.rfAcc || "";
        const target = riderFoodState.incoming.find((x) => x.id === oid);
        if (!target) return;
        if (riderFoodState.floatingSummary.food_id_blocked) {
          toast("Food ID is blocked. Clear pending COD floating cash first.");
          return;
        }
        if (riderFoodState.floatingSummary.food_cod_blocked && target.payment_mode !== "online_paid") {
          toast("COD orders are blocked until overdue floating cash is cleared.");
          return;
        }
        const cLat = gps ? gps.lat : profile?.current_lat;
        const cLng = gps ? gps.lng : profile?.current_lng;
        const pKm = cLat != null && cLng != null && target.pickup_lat && target.pickup_lng ? hKm(cLat, cLng, target.pickup_lat, target.pickup_lng) : 0;
        const accRate = target.order_type === "grocery" ? riderFoodState.grocerySettings : riderFoodState.settings;
        const pFee = Math.round(pKm * Number(accRate.pickup_per_km || 5));
        const isTransferReq = target.transfer_status === "searching";
        const acceptPatch: Record<string, unknown> = {
          rider_id: profile.id,
          status: "assigned",
          pickup_distance_km: pKm,
          pickup_fee: pFee,
        };
        if (isTransferReq) {
          acceptPatch.transfer_status = "accepted";
          acceptPatch.transfer_to_rider_id = profile.id;
          acceptPatch.transfer_accepted_at = new Date().toISOString();
          // Keep pickup_otp (= transfer_otp) and drop_otp strictly untouched!
        }
        const res = await sb
          .from("commerce_orders")
          .update(acceptPatch)
          .eq("id", oid)
          .eq("status", "ready")
          .is("rider_id", null)
          .select("*")
          .maybeSingle();
        if (res.error) { toast(res.error.message); return; }
        if (!res.data) { toast("Food order already accepted by another rider."); render(); return; }
        // Switch immediately to active food order; hydrate details in background
        riderFoodState.active = res.data;
        riderFoodState.incoming = [];
        toast(isTransferReq ? "Transfer Accepted! Collect Transfer OTP from previous rider." : "Hot Food Order Accepted!");
        render();
        void refreshRiderFood(sb, profile).then(render);
      } finally {
        btn.disabled = false;
        btn.textContent = prevTxt;
      }
    };
  });
  document.getElementById("btn-rf-fullview")?.addEventListener("click", () => {
    riderFoodState.fullViewOpen = !riderFoodState.fullViewOpen;
    render();
  });
  document.getElementById("btn-rf-reachrest")?.addEventListener("click", () => {
    const af = riderFoodState.active;
    if (!af) return;
    riderFoodState.reachedRestIds.add(af.id);
    toast(af.order_type === "grocery" ? "Reached Kirana store! Ask for Pickup OTP." : "Reached restaurant! Ask for Pickup OTP.");
    render();
  });
  document.getElementById("inp-rf-potp")?.addEventListener("input", (e) => {
    riderFoodState.pickupOtp = (e.target as HTMLInputElement).value;
  });
  document.getElementById("btn-rf-pickup")?.addEventListener("click", async () => {
    const af = riderFoodState.active;
    if (!af) return;
    const isTr = af.transfer_status === "accepted";
    const expectedOtp = isTr && af.transfer_otp ? String(af.transfer_otp) : String(af.pickup_otp);
    if (riderFoodState.pickupOtp.trim() !== expectedOtp) {
      toast(isTr ? "Invalid Transfer OTP! Ask previous rider for the 4-digit OTP." : "Invalid Pickup OTP!");
      return;
    }
    const startPatch: Record<string, unknown> = {
      status: "picked_up",
      picked_up_at: new Date().toISOString(),
    };
    if (isTr) {
      startPatch.transfer_status = "completed";
    }
    const upd = await sb.from("commerce_orders").update(startPatch).eq("id", af.id);
    if (upd.error) { toast(upd.error.message); return; }
    riderFoodState.pickupOtp = "";
    await refreshRiderFood(sb, profile);
    toast(isTr ? "Transfer OTP verified! Delivery started — Drop OTP stays same." : "Food collected! Navigate to customer.");
    render();
  });
  document.getElementById("btn-rf-reachdrop")?.addEventListener("click", async () => {
    const af = riderFoodState.active;
    if (!af) return;
    await sb.from("commerce_orders").update({ status: "reached_drop", reached_drop_at: new Date().toISOString() }).eq("id", af.id);
    await refreshRiderFood(sb, profile);
    render();
  });
  document.getElementById("inp-rf-dotp")?.addEventListener("input", (e) => {
    riderFoodState.dropOtp = (e.target as HTMLInputElement).value;
  });
  document.getElementById("rf-chat-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const af = riderFoodState.active;
    if (!af || !profile?.id) return;
    const inp = document.getElementById("rf-chat-inp") as HTMLInputElement | null;
    const txt = (inp?.value || "").trim();
    if (!txt) return;
    if (inp) inp.value = "";
    await sb.from("food_messages").insert({ order_id: af.id, sender_id: profile.id, message: txt });
    await refreshRiderFood(sb, profile);
    render();
  });
  document.getElementById("inp-rf-utr")?.addEventListener("input", (e) => {
    riderFoodState.doorstepUtr = (e.target as HTMLInputElement).value;
  });
  document.getElementById("inp-rf-proof")?.addEventListener("change", async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0] || null;
    riderFoodState.doorstepProofFile = file;
    render();
    if (file && !riderFoodState.doorstepUtr.trim()) {
      toast("Scanning screenshot for 12-digit UTR...");
      const utr = await autoDetectUtr12(file);
      if (utr) {
        riderFoodState.doorstepUtr = utr;
        toast(`UTR auto-detected: ${utr} ✓`);
        render();
      } else {
        toast("Could not detect UTR automatically — enter manually.");
      }
    }
  });

  const finishDelivery = async (mode: "online" | "qr" | "cash") => {
    const af = riderFoodState.active;
    if (!af || !profile || riderFoodState.finishingBusy) return;
    if (riderFoodState.dropOtp.trim() !== String(af.drop_otp)) {
      toast("Invalid Drop OTP! Ask customer for the 4-digit OTP.");
      return;
    }
    const totalFee = Number(af.delivery_fee || 0) + Number(af.pickup_fee || 0);
    if (mode === "qr" && !riderFoodState.doorstepUtr.trim()) {
      toast("Enter UTR number for QR payment.");
      return;
    }

    riderFoodState.finishingBusy = true;
    try {
      let dsProof: string | null = null;
      if (mode === "qr" && riderFoodState.doorstepProofFile) {
        const sp = `${profile.id}/doorstep-${Date.now()}.jpg`;
        const up = await sb.storage.from("payment-proofs").upload(sp, riderFoodState.doorstepProofFile, { upsert: true });
        if (!up.error) dsProof = sp;
      }

      const nowIso = new Date().toISOString();
      const patch: Record<string, unknown> = {
        status: "delivered",
        delivered_at: nowIso,
      };
      if (mode === "qr") {
        patch.doorstep_utr = riderFoodState.doorstepUtr.trim();
        if (dsProof) patch.doorstep_proof_path = dsProof;
        patch.delivery_fee_paid = false;
        patch.rider_pay_status = "pending";
      } else if (mode === "cash") {
        const dueDate = new Date(Date.now() + (riderFoodState.settings.cod_deadline_days || 3) * 86400000).toISOString();
        patch.cash_collected_by_rider = Number(af.total_amount || 0);
        patch.delivery_fee_paid = true;
        patch.rider_pay_status = "paid";
        patch.rider_pay_utr = "COD";
        patch.rider_paid_at = nowIso;
        patch.rider_pay_confirmed = true;
        patch.cod_due_at = dueDate;
      } else {
        patch.rider_pay_status = "pending";
      }

      // Atomic status transition BEFORE writing floating ledger (prevents duplicate entries!)
      const upd = await sb
        .from("commerce_orders")
        .update(patch)
        .eq("id", af.id)
        .neq("status", "delivered")
        .select("*")
        .maybeSingle();
      if (upd.error) {
        toast(upd.error.message);
        return;
      }
      if (!upd.data) {
        toast("Order already marked delivered.");
        await refreshRiderFood(sb, profile);
        render();
        return;
      }

      if (mode === "cash" && !upd.data.cod_confirmed_by_merchant) {
        const oCode = foodOrderCode(af, riderFoodState.merchantPhones[af.merchant_id]);
        const netCod = Math.max(0, Number(af.total_amount || 0) - totalFee);
        const dueDate = new Date(Date.now() + (riderFoodState.settings.cod_deadline_days || 3) * 86400000).toISOString();
        await sb.from("food_floating_cash_ledger").insert({
          order_id: af.id,
          merchant_id: af.merchant_id,
          rider_id: profile.id,
          entry_type: "cod_collected",
          amount: netCod,
          utr_no: "COD PAYMENT RECEIVED",
          due_at: dueDate,
          note: `COD Payment Received (${oCode} • ₹${Number(af.total_amount || 0)} - ₹${totalFee} delivery)`,
        });
      }

      riderFoodState.doorstepUtr = "";
      riderFoodState.dropOtp = "";
      riderFoodState.doorstepProofFile = null;
      riderFoodState.fullViewOpen = false;
      await refreshRiderFood(sb, profile);
      toast(mode === "cash" ? "Delivered! COD auto-marked PAID (Delivery Fee deducted)." : "Food order delivered! 🎉");
      render();
    } finally {
      riderFoodState.finishingBusy = false;
    }
  };

  document.getElementById("btn-rf-complete-online")?.addEventListener("click", () => void finishDelivery("online"));
  document.getElementById("btn-rf-complete-qr")?.addEventListener("click", () => void finishDelivery("qr"));
  document.getElementById("btn-rf-complete-cash")?.addEventListener("click", () => void finishDelivery("cash"));

  document.getElementById("btn-rf-cancel-transfer")?.addEventListener("click", async () => {
    const ot = riderFoodState.outgoingTransfer;
    if (!ot || riderFoodState.cancelTransferBusy) return;
    riderFoodState.cancelTransferBusy = true;
    render();
    try {
      const rpc = await sb.rpc("rider_cancel_food_transfer", { p_order_id: ot.id });
      if (rpc.error || !rpc.data?.ok) {
        toast(rpc.error?.message || rpc.data?.error || "Cancel transfer failed.");
      } else {
        riderFoodState.outgoingTransfer = null;
        riderFoodState.transferNewRider = null;
        toast("Transfer cancelled — order is back with you.");
      }
      await refreshRiderFood(sb, profile);
      render();
    } finally {
      riderFoodState.cancelTransferBusy = false;
      render();
    }
  });

  document.getElementById("btn-rf-open-issue")?.addEventListener("click", () => {
    riderFoodState.issueModalOpen = true;
    render();
  });
  document.getElementById("rf-iss-x")?.addEventListener("click", () => {
    riderFoodState.issueModalOpen = false;
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-rf-isstype]").forEach((btn) => {
    btn.onclick = () => {
      riderFoodState.issueType = btn.dataset.rfIsstype as any;
      if (riderFoodState.issueType === "accident" && !riderFoodState.accidentLat && navigator.geolocation) {
        riderFoodState.accidentGpsBusy = true;
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            riderFoodState.accidentLat = pos.coords.latitude;
            riderFoodState.accidentLng = pos.coords.longitude;
            riderFoodState.accidentGpsBusy = false;
            render();
          },
          () => {
            riderFoodState.accidentGpsBusy = false;
            render();
          },
          { enableHighAccuracy: true, timeout: 6000, maximumAge: 0 }
        );
      }
      render();
    };
  });
  document.getElementById("rf-acc-cam")?.addEventListener("change", (e) => {
    riderFoodState.accidentFile = (e.target as HTMLInputElement).files?.[0] || null;
    render();
  });
  document.getElementById("rf-iss-submit")?.addEventListener("click", async () => {
    const af = riderFoodState.active;
    if (!af || !profile || riderFoodState.issueBusy) return;
    const t = riderFoodState.issueType;
    if (t === "accident" && !riderFoodState.accidentFile) {
      toast("Please capture a live camera photo.");
      return;
    }
    riderFoodState.issueBusy = true;
    render();
    try {
      if (t === "vehicle_transfer") {
        const rpc = await sb.rpc("rider_transfer_food_order", {
          p_order_id: af.id,
          p_reason: "Vehicle issue - transferred to nearby rider",
        });
        if (rpc.error || !rpc.data?.ok) {
          toast(rpc.error?.message || rpc.data?.error || "Transfer failed.");
          return;
        }
        riderFoodState.issueModalOpen = false;
        riderFoodState.fullViewOpen = false;
        riderFoodState.active = null;
        riderFoodState.outgoingTransfer = {
          ...af,
          rider_id: null,
          status: "ready",
          transfer_status: "searching",
          transfer_otp: rpc.data?.transfer_otp || af.transfer_otp || null,
          transferred_from_rider_id: profile.id,
          transfer_requested_at: new Date().toISOString(),
        };
        riderFoodState.transferNewRider = null;
        toast("Searching nearby replacement rider...");
        await refreshRiderFood(sb, profile);
        render();
        return;
      }

      let proofPath: string | null = null;
      let accLat = riderFoodState.accidentLat ?? gps?.lat ?? profile?.current_lat ?? null;
      let accLng = riderFoodState.accidentLng ?? gps?.lng ?? profile?.current_lng ?? null;
      if (t === "accident" && riderFoodState.accidentFile) {
        proofPath = `${profile.id}/accident-${Date.now()}.jpg`;
        const up = await sb.storage.from("payment-proofs").upload(proofPath, riderFoodState.accidentFile, { upsert: true });
        if (up.error) {
          toast("Photo upload failed: " + up.error.message);
          return;
        }
      }
      const patch: Record<string, unknown> = {
        rider_issue_type: t,
        return_to_restaurant: true,
        cancel_reason:
          t === "customer_no_call"
            ? "Customer is not responding the call"
            : t === "customer_no_chat"
              ? "Not answering in chat"
              : "Met an accident",
      };
      if (t === "accident") {
        patch.accident_proof_path = proofPath;
        patch.accident_lat = accLat;
        patch.accident_lng = accLng;
        patch.accident_at = new Date().toISOString();
      }
      const upd = await sb.from("commerce_orders").update(patch).eq("id", af.id).select("*").maybeSingle();
      if (upd.error) {
        toast(upd.error.message);
        return;
      }
      if (upd.data) riderFoodState.active = upd.data;
      riderFoodState.issueModalOpen = false;
      riderFoodState.accidentFile = null;
      toast("Return the order to the store/restaurant and complete using the Return/Drop OTP.");
      render();
    } finally {
      riderFoodState.issueBusy = false;
    }
  });
  document.getElementById("inp-rf-ret-otp")?.addEventListener("input", (e) => {
    riderFoodState.dropOtp = (e.target as HTMLInputElement).value.trim();
  });
  document.getElementById("btn-rf-ret-done")?.addEventListener("click", async () => {
    const af = riderFoodState.active;
    if (!af) return;
    const expectedRetOtp = af.order_type === "grocery" && af.return_otp ? String(af.return_otp).trim() : String(af.drop_otp).trim();
    if (String(riderFoodState.dropOtp).trim() !== expectedRetOtp) {
      toast(af.order_type === "grocery" && af.return_otp ? "Enter the valid 4-digit Return OTP from the Kirana Store." : "Enter the valid 4-digit Drop OTP.");
      return;
    }
    const upd = await sb
      .from("commerce_orders")
      .update({
        status: "cancelled",
        cancelled_by: "rider",
        returned_at: new Date().toISOString(),
        goods_returned_at: af.order_type === "grocery" ? new Date().toISOString() : undefined,
        cancel_reason: af.cancel_reason || (af.order_type === "grocery" ? "Returned to Kirana store" : "Returned to restaurant"),
      })
      .eq("id", af.id)
      .select("*")
      .maybeSingle();
    if (upd.error) {
      toast(upd.error.message);
      return;
    }
    riderFoodState.dropOtp = "";
    riderFoodState.active = null;
    riderFoodState.fullViewOpen = false;
    toast(af.order_type === "grocery" ? "Return completed with Return OTP." : "Return completed with Drop OTP.");
    await refreshRiderFood(sb, profile);
    render();
  });
}
