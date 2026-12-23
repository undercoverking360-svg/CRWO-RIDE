import type { SupabaseClient } from "@supabase/supabase-js";

const RAZORPAY_API_BASE = "https://crwo-ride.vercel.app";

export type BillingTab = "support" | "payments";
export type CalcPeriod = "daily" | "monthly" | "yearly" | "lifetime";
export type PayFilter = "all" | "donation" | "subscription_99" | "commission_clearance";

export const billingState: {
  donateAmt: string;
  calcPeriod: CalcPeriod;
  payFilter: PayFilter;
  payments: any[];
  payBusy: boolean;
  showClearModal: boolean;
  clearInput: string;
} = {
  donateAmt: "51",
  calcPeriod: "daily",
  payFilter: "all",
  payments: [],
  payBusy: false,
  showClearModal: false,
  clearInput: "",
};

function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function getBillingGate(p: any): {
  blocked: boolean;
  blockedDue: boolean;
  blockedSub: boolean;
  due: number;
} {
  if (!p || !p.billing_enabled) {
    return { blocked: false, blockedDue: false, blockedSub: false, due: 0 };
  }
  const due = Number(p.maintenance_due_balance || 0);
  const plan = p.plan_type || "commission_2pct";
  const subActive =
    plan === "subscription_99" &&
    Boolean(p.subscription_expires_at) &&
    new Date(p.subscription_expires_at).getTime() > Date.now();
  const blockedDue = plan === "commission_2pct" && due > 99;
  const blockedSub = plan === "subscription_99" && !subActive;
  return {
    blocked: blockedDue || blockedSub,
    blockedDue,
    blockedSub,
    due,
  };
}

let warmedUp = false;

export async function loadCaptainPaymentHistory(sb: SupabaseClient, userId: string) {
  if (!warmedUp) {
    warmedUp = true;
    void fetch(`${RAZORPAY_API_BASE}/api/razorpay/create-payment-link`, {
      method: "OPTIONS",
    }).catch(() => {});
  }
  const { data } = await sb
    .from("payment_history")
    .select("*")
    .eq("user_id", userId)
    .order("paid_at", { ascending: false })
    .limit(100);
  billingState.payments = data ?? [];
}

let billingRtCh: any = null;
let billingPollTimer: number | null = null;

export function startBillingRealtimeSync(
  sb: SupabaseClient,
  userId: string,
  onSync: () => Promise<void>,
  render: () => void
) {
  if (billingRtCh) {
    sb.removeChannel(billingRtCh);
    billingRtCh = null;
  }
  billingRtCh = sb
    .channel(`apk-billing-rt-${userId}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "payment_history",
        filter: `user_id=eq.${userId}`,
      },
      () => {
        void onSync().then(render);
      }
    )
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "profiles",
        filter: `id=eq.${userId}`,
      },
      () => {
        void onSync().then(render);
      }
    )
    .subscribe();
}

function stopBillingPoll() {
  if (billingPollTimer !== null) {
    window.clearInterval(billingPollTimer);
    billingPollTimer = null;
  }
}

async function launchApkRazorpay(
  sb: SupabaseClient,
  profile: any,
  purpose: "donation" | "subscription_99" | "commission_clearance",
  amountInr: number,
  onDone: () => Promise<void>,
  toast: (m: string) => void,
  render: () => void
) {
  if (billingState.payBusy) return;
  const prevCount = billingState.payments.length;
  const prevDue = Number(profile?.maintenance_due_balance || 0);
  const prevSub = String(profile?.subscription_expires_at || "");
  billingState.payBusy = true;
  render();
  try {
    const { data: sessData } = await sb.auth.getSession();
    const token = sessData.session?.access_token;
    if (!token) throw new Error("Please sign in again.");

    const lRes = await fetch(`${RAZORPAY_API_BASE}/api/razorpay/create-payment-link`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ purpose, amountInr, returnTo: "" }),
    });
    const lJson = await lRes.json();
    if (!lRes.ok || !lJson.shortUrl) {
      throw new Error(lJson.error || "Payment link creation failed.");
    }

    billingState.showClearModal = false;
    toast("Opening Razorpay Payment Page...");
    // Direct anchor click opens immediately in Android system browser without WebView popup delay
    const linkEl = document.createElement("a");
    linkEl.href = lJson.shortUrl;
    linkEl.target = "_blank";
    linkEl.rel = "noopener noreferrer";
    document.body.appendChild(linkEl);
    linkEl.click();
    linkEl.remove();

    // Immediately poll for payment completion for up to 2 minutes (stops early once updated)
    stopBillingPoll();
    let tries = 0;
    billingPollTimer = window.setInterval(async () => {
      tries += 1;
      await onDone();
      const freshProf = await sb
        .from("profiles")
        .select("maintenance_due_balance, subscription_expires_at")
        .eq("id", profile.id)
        .maybeSingle();
      const changed =
        billingState.payments.length > prevCount ||
        (freshProf.data != null &&
          (Number(freshProf.data.maintenance_due_balance || 0) !== prevDue ||
            String(freshProf.data.subscription_expires_at || "") !== prevSub));
      render();
      if (changed || tries >= 12) {
        stopBillingPoll();
        if (changed) toast("Payment updated!");
      }
    }, 10000);
  } catch (err: any) {
    toast(err?.message || "Razorpay error");
  } finally {
    billingState.payBusy = false;
    render();
  }
}

const PAY_SPINNER_HTML = `<span style="display:inline-block;width:14px;height:14px;border:2px solid currentColor;border-top-color:transparent;border-radius:9999px;animation:crwo-spin 0.7s linear infinite;"></span>`;

export function renderBillingTabHtml(tab: BillingTab, p: any, rides: any[]): string {
  if (tab === "payments") {
    const filtered = billingState.payments.filter((x) =>
      billingState.payFilter === "all" ? true : x.purpose === billingState.payFilter
    );
    return `
      <div class="mx-auto max-w-xl px-3 py-3 space-y-3">
        <div class="surface-card rounded-3xl border border-emerald-500/25 bg-slate-900 p-4 space-y-3">
          <div class="flex items-center justify-between">
            <div>
              <h2 class="text-sm font-black text-white">🛡️ Verified Payment History</h2>
              <p class="text-[11px] text-slate-400">HMAC-SHA256 verified Razorpay transactions</p>
            </div>
            <button id="btn-apk-pay-ref" type="button" class="text-xs font-bold text-emerald-400">Refresh</button>
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${[
              { id: "all", l: "All" },
              { id: "donation", l: "Donations" },
              { id: "subscription_99", l: "Subscriptions" },
              { id: "commission_clearance", l: "2% Cash Clearance" },
            ]
              .map(
                (f) => `<button type="button" data-apk-pfilt="${f.id}" class="rounded-xl px-3 py-1.5 text-[11px] font-bold ${
                  billingState.payFilter === f.id
                    ? "bg-emerald-500 text-slate-950"
                    : "border border-slate-800 bg-slate-950 text-slate-400"
                }">${f.l}</button>`
              )
              .join("")}
          </div>
          ${
            filtered.length === 0
              ? `<p class="py-8 text-center text-xs text-slate-500">No verified payments yet.</p>`
              : filtered
                  .map(
                    (it) => `
                  <div class="surface-base rounded-2xl border border-slate-800 bg-slate-950 p-3.5 space-y-1.5">
                    <div class="flex items-center justify-between gap-2">
                      <span class="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-black text-emerald-300">${esc(it.display_label)}</span>
                      <span class="font-mono text-base font-black text-white">₹${Number(it.amount_inr).toFixed(2)}</span>
                    </div>
                    <div class="flex items-center justify-between text-[11px] text-slate-400">
                      <span>${new Date(it.paid_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST</span>
                      <span class="font-bold text-emerald-400">✓ Cryptographically Verified</span>
                    </div>
                    <p class="font-mono text-[10px] text-slate-500">Payment ID: ${esc(it.razorpay_payment_id)}</p>
                  </div>`
                  )
                  .join("")
          }
        </div>
      </div>
    `;
  }

  const bEnabled = Boolean(p.billing_enabled);
  const planType = p.plan_type || "commission_2pct";
  const due = Number(p.maintenance_due_balance || 0);
  const subAct =
    planType === "subscription_99" &&
    p.subscription_expires_at &&
    new Date(p.subscription_expires_at).getTime() > Date.now();

  const now = new Date();
  const sod = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const som = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const soy = new Date(now.getFullYear(), 0, 1).getTime();
  const compRides = (rides || []).filter((r) => {
    if (r.status !== "completed") return false;
    const ts = new Date(r.completed_at || r.created_at).getTime();
    if (billingState.calcPeriod === "daily") return ts >= sod;
    if (billingState.calcPeriod === "monthly") return ts >= som;
    if (billingState.calcPeriod === "yearly") return ts >= soy;
    return true;
  });
  const totEarned = compRides.reduce((s, r) => s + Number(r.fare_amount || 0), 0);
  const twoPct = Math.round(totEarned * 2) / 100;

  return `
    <div class="mx-auto max-w-xl px-1 py-2 space-y-3">
      <div class="overflow-hidden rounded-3xl border border-rose-500/30 bg-gradient-to-br from-rose-950/35 via-slate-900 to-slate-950 p-4 space-y-3">
        <span class="inline-flex rounded-full border border-rose-400/35 bg-rose-500/15 px-3 py-1 text-[10px] font-black uppercase text-rose-300">❤️ Support CRWO Community</span>
        <h2 class="text-base font-black text-white">Donate to Keep CRWO 0% Commission</h2>
        <div class="grid grid-cols-4 gap-2">
          ${["11", "21", "51", "101"]
            .map(
              (c) => `<button type="button" data-apk-don="${c}" class="rounded-xl border py-2 text-xs font-black ${
                billingState.donateAmt === c
                  ? "border-emerald-400 bg-emerald-500 text-slate-950"
                  : "border-slate-700 bg-slate-950 text-slate-200"
              }">₹${c}</button>`
            )
            .join("")}
        </div>
        <div class="flex items-center gap-2">
          <input id="inp-apk-don" type="number" min="1" value="${esc(billingState.donateAmt)}" class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-bold text-white"/>
          <button id="btn-apk-don-pay" type="button" ${billingState.payBusy ? "disabled" : ""} class="shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2.5 text-[11px] font-black text-slate-950 disabled:opacity-60">
            ${billingState.payBusy ? `${PAY_SPINNER_HTML}<span>Opening...</span>` : "Donate via Razorpay"}
          </button>
        </div>
      </div>

      ${
        bEnabled
          ? `
        <div class="surface-card rounded-3xl border ${
          planType === "commission_2pct" && due > 99
            ? "border-red-500/45 bg-red-950/25"
            : "border-emerald-500/30 bg-slate-900"
        } p-4 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <p class="text-[10px] font-bold uppercase text-slate-400">Maintenance Wallet Due (Max ₹99)</p>
              <p class="font-mono text-2xl font-black ${due > 99 ? "text-red-400" : "text-emerald-400"}">₹${due.toFixed(2)}</p>
            </div>
            <button id="btn-apk-clear-open" type="button" ${due < 1 || billingState.payBusy ? "disabled" : ""} class="rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-black text-slate-950 disabled:opacity-40">Pay Maintenance</button>
          </div>
          ${
            planType === "commission_2pct" && due > 99
              ? `<div class="rounded-2xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">⚠️ Maintenance Wallet ₹99 की लिमिट से ऊपर (₹${due.toFixed(2)}) है। ऑनलाइन जाने के लिए कम से कम ₹${Math.max(1, Math.ceil(due - 98))} पे करके वॉलेट ₹98 या ₹0 तक क्लियर करें!</div>`
              : ""
          }
          <div class="grid gap-2.5 sm:grid-cols-2">
            <div class="rounded-2xl border p-3 space-y-2 ${planType === "subscription_99" ? "border-emerald-500 bg-emerald-500/10" : "border-slate-800 bg-slate-950"}">
              <p class="text-xs font-black text-white">Monthly Subscription (₹99/mo)</p>
              <p class="text-[11px] text-slate-300">Best for regular Captains earning ₹5,000+/mo — stays fixed at ₹99!</p>
              <button id="btn-apk-plan-99" type="button" ${billingState.payBusy ? "disabled" : ""} class="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2 text-xs font-black text-slate-950 disabled:opacity-60">
                ${billingState.payBusy ? `${PAY_SPINNER_HTML}<span>Opening Razorpay...</span>` : subAct ? "Extend +30 Days (₹99)" : "Pay & Activate ₹99/mo"}
              </button>
            </div>
            <div class="rounded-2xl border p-3 space-y-2 ${planType === "commission_2pct" ? "border-emerald-500 bg-emerald-500/10" : "border-slate-800 bg-slate-950"}">
              <p class="text-xs font-black text-white">2% Per Order Support</p>
              <p class="text-[11px] text-slate-300">Best for part-time Captains (₹2,000/mo = only ₹40). Limit ₹99.</p>
              <button id="btn-apk-plan-2" type="button" ${planType === "commission_2pct" ? "disabled" : ""} class="w-full rounded-xl border border-slate-700 bg-slate-900 py-2 text-xs font-black text-white disabled:opacity-50">
                ${planType === "commission_2pct" ? "✓ Selected Plan" : "Switch to 2% Plan"}
              </button>
            </div>
          </div>
        </div>

        <div class="surface-card rounded-3xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-xs font-black text-white">2% Maintenance Calculator</h3>
            <div class="flex gap-1">
              ${(["daily", "monthly", "yearly", "lifetime"] as CalcPeriod[])
                .map(
                  (cp) => `<button type="button" data-apk-calc="${cp}" class="rounded-lg px-2 py-1 text-[10px] font-bold capitalize ${
                    billingState.calcPeriod === cp
                      ? "bg-emerald-500 text-slate-950"
                      : "bg-slate-950 text-slate-400"
                  }">${cp}</button>`
                )
                .join("")}
            </div>
          </div>
          <div class="grid grid-cols-3 gap-2 text-center">
            <div class="rounded-xl bg-slate-950 p-2.5"><p class="text-[10px] text-slate-400">Orders</p><p class="font-mono text-base font-black text-white">${compRides.length}</p></div>
            <div class="rounded-xl bg-slate-950 p-2.5"><p class="text-[10px] text-slate-400">Earned</p><p class="font-mono text-base font-black text-emerald-400">₹${totEarned.toFixed(0)}</p></div>
            <div class="rounded-xl bg-slate-950 p-2.5"><p class="text-[10px] text-amber-300">2% Share</p><p class="font-mono text-base font-black text-amber-300">₹${twoPct.toFixed(2)}</p></div>
          </div>
        </div>
      `
          : ""
      }

      ${
        billingState.showClearModal
          ? `
        <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div class="w-full max-w-sm rounded-3xl border border-emerald-500/35 bg-slate-900 p-5 space-y-3">
            <div class="flex items-center justify-between"><h3 class="text-sm font-black text-white">Clear Maintenance Wallet</h3><button id="btn-apk-clr-x" type="button" class="text-xs text-slate-400">Close</button></div>
            <p class="text-xs text-slate-300">Due: <strong class="text-amber-300">₹${due.toFixed(2)}</strong>. Enter partial or full amount (min ₹1):</p>
            <input id="inp-apk-clr" type="number" step="0.01" min="1" max="${due}" value="${esc(billingState.clearInput)}" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm font-bold text-white"/>
            <button id="btn-apk-clr-pay" type="button" ${billingState.payBusy ? "disabled" : ""} class="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2.5 text-xs font-black text-slate-950 disabled:opacity-60">
              ${billingState.payBusy ? `${PAY_SPINNER_HTML}<span>Opening Razorpay...</span>` : "Pay via Razorpay"}
            </button>
          </div>
        </div>`
          : ""
      }
    </div>
  `;
}

export function bindBillingTabEvents(
  sb: SupabaseClient,
  profile: any,
  onProfileReload: () => Promise<void>,
  toast: (m: string) => void,
  render: () => void
) {
  document.querySelectorAll<HTMLElement>("[data-apk-pfilt]").forEach((b) => {
    b.onclick = () => {
      billingState.payFilter = (b.dataset.apkPfilt as PayFilter) || "all";
      render();
    };
  });
  document.getElementById("btn-apk-pay-ref")?.addEventListener("click", async () => {
    await loadCaptainPaymentHistory(sb, profile.id);
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-apk-don]").forEach((b) => {
    b.onclick = () => {
      billingState.donateAmt = b.dataset.apkDon || "51";
      render();
    };
  });
  const inpDon = document.getElementById("inp-apk-don") as HTMLInputElement | null;
  if (inpDon) {
    inpDon.oninput = () => {
      billingState.donateAmt = inpDon.value;
    };
  }
  document.getElementById("btn-apk-don-pay")?.addEventListener("click", () => {
    const amt = Number(billingState.donateAmt || 0);
    if (amt < 1) {
      toast("Enter at least ₹1");
      return;
    }
    void launchApkRazorpay(sb, profile, "donation", amt, onProfileReload, toast, render);
  });
  document.getElementById("btn-apk-plan-99")?.addEventListener("click", () => {
    void launchApkRazorpay(sb, profile, "subscription_99", 99, onProfileReload, toast, render);
  });
  document.getElementById("btn-apk-plan-2")?.addEventListener("click", async () => {
    if (Number(profile.maintenance_due_balance || 0) > 0) {
      toast("Clear maintenance balance first!");
      return;
    }
    await sb.from("profiles").update({ plan_type: "commission_2pct" }).eq("id", profile.id);
    await onProfileReload();
    toast("Switched to 2% Plan");
    render();
  });
  document.querySelectorAll<HTMLElement>("[data-apk-calc]").forEach((b) => {
    b.onclick = () => {
      billingState.calcPeriod = (b.dataset.apkCalc as CalcPeriod) || "daily";
      render();
    };
  });
  document.getElementById("btn-apk-clear-open")?.addEventListener("click", () => {
    const due = Number(profile.maintenance_due_balance || 0);
    billingState.clearInput = due >= 1 ? String(Math.ceil(due)) : "";
    billingState.showClearModal = true;
    render();
  });
  document.getElementById("btn-apk-clr-x")?.addEventListener("click", () => {
    billingState.showClearModal = false;
    render();
  });
  const inpClr = document.getElementById("inp-apk-clr") as HTMLInputElement | null;
  if (inpClr) {
    inpClr.oninput = () => {
      billingState.clearInput = inpClr.value;
    };
  }
  document.getElementById("btn-apk-clr-pay")?.addEventListener("click", () => {
    const due = Number(profile.maintenance_due_balance || 0);
    const amt = Number(billingState.clearInput || 0);
    if (!Number.isFinite(amt) || amt < 1 || amt > due) {
      toast(`Enter ₹1 to ₹${due.toFixed(2)}`);
      return;
    }
    void launchApkRazorpay(sb, profile, "commission_clearance", amt, onProfileReload, toast, render);
  });
}
