import type { SupabaseClient } from "@supabase/supabase-js";
import QRCode from "qrcode";

export const capSuper = {
  parcels: [] as any[],
  orders: [] as any[],
  merchants: {} as Record<string, any>,
  qrs: {} as Record<string, string>,
  otp: "",
  ratingOrder: null as any | null,
  custStars: 5,
  merchStars: 5,
};

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function navUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
}

export async function loadCapSuper(sb: SupabaseClient, profile: any) {
  const [{ data: pData }, { data: oData }] = await Promise.all([
    sb.from("parcel_orders").select("*").or(`status.eq.searching,rider_id.eq.${profile.id}`).order("created_at", { ascending: false }).limit(30),
    sb.from("commerce_orders").select("*").or(`status.eq.ready_for_pickup,rider_id.eq.${profile.id}`).order("created_at", { ascending: false }).limit(50),
  ]);
  capSuper.parcels = (pData || []).filter((p: any) => p.rider_id === profile.id || (p.status === "searching" && p.vehicle_type === profile.vehicle_type));
  capSuper.orders = oData || [];

  const mIds = [...new Set(capSuper.orders.map((o: any) => o.merchant_id).filter(Boolean))];
  if (mIds.length > 0) {
    const { data: ms } = await sb.from("merchants").select("*").in("id", mIds);
    const map: Record<string, any> = {};
    for (const m of ms || []) {
      map[m.id] = m;
    }
    capSuper.merchants = map;
  }

  for (const o of capSuper.orders) {
    const m = capSuper.merchants[o.merchant_id];
    if (o.status === "delivered" && o.payment_mode === "pending" && m?.upi_id && !capSuper.qrs[o.id]) {
      const uri = `upi://pay?pa=${encodeURIComponent(m.upi_id)}&pn=${encodeURIComponent(m.shop_name)}&am=${Number(o.items_total || 0).toFixed(2)}&cu=INR&tn=CRWO+Order`;
      try {
        capSuper.qrs[o.id] = await QRCode.toDataURL(uri, { width: 180, margin: 1 });
      } catch {}
    }
  }
}

export function renderCapSuper(tab: "deliveries" | "floating", profile: any): string {
  const floatingOrders = capSuper.orders.filter(
    (o) => o.rider_id === profile.id && Number(o.cash_collected_by_rider || 0) > 0 && o.rider_settlement_status !== "settled"
  );
  const floatingTotal = floatingOrders.reduce((s, o) => s + Number(o.cash_collected_by_rider || 0), 0);
  const overLimit = floatingTotal >= 1000;

  if (tab === "floating") {
    return `
      <div class="mx-auto max-w-xl px-3 py-4 space-y-4">
        <div class="surface-card rounded-3xl border ${overLimit ? "border-red-500/50 bg-red-500/10" : "border-emerald-500/30 bg-slate-900"} p-5 text-center space-y-2">
          <p class="text-xs font-bold uppercase text-slate-400">Floating Cash Balance (Limit ₹1,000)</p>
          <p class="font-mono text-3xl font-black ${overLimit ? "text-red-400" : "text-emerald-400"}">₹${floatingTotal}</p>
          ${overLimit ? `<p class="text-xs font-bold text-red-300">⚠️ ₹1,000 Limit Reached! Transfer cash to Shop &amp; get Merchant confirmation.</p>` : ""}
        </div>
        ${
          floatingOrders.length === 0
            ? `<div class="surface-card rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center text-xs text-slate-400">No pending floating cash.</div>`
            : floatingOrders
                .map((o) => {
                  const m = capSuper.merchants[o.merchant_id];
                  return `
                    <div class="surface-card rounded-2xl border border-amber-500/35 bg-slate-900 p-4 text-xs space-y-2">
                      <div class="flex justify-between"><span class="font-bold text-white">${esc(m?.shop_name || "Shop")} (${esc(m?.phone || "")})</span><span class="font-black text-amber-300">₹${esc(o.cash_collected_by_rider)}</span></div>
                      <p class="text-slate-400">Status: ${esc(o.rider_settlement_status)}</p>
                      ${m?.upi_id ? `<p class="font-mono text-[11px] text-emerald-300">Merchant UPI: ${esc(m.upi_id)}</p>` : ""}
                      ${o.rider_settlement_status === "floating" ? `<button type="button" data-fsettle="${esc(o.id)}" class="w-full rounded-xl bg-emerald-500 py-2 font-black text-slate-950">Mark Cash Paid / Transferred</button>` : ""}
                    </div>`;
                })
                .join("")
        }
      </div>
    `;
  }

  const activeCom = capSuper.orders.filter((o) => o.rider_id === profile.id && !["completed", "cancelled"].includes(o.status));
  const incCom = capSuper.orders.filter((o) => o.status === "ready_for_pickup" && !o.rider_id);
  const activePar = capSuper.parcels.filter((p) => p.rider_id === profile.id && !["delivered", "cancelled"].includes(p.status));
  const incPar = capSuper.parcels.filter((p) => p.status === "searching" && !p.rider_id);

  return `
    <div class="mx-auto max-w-xl px-3 py-4 space-y-4">
      ${overLimit ? `<div class="rounded-2xl border border-red-500/40 bg-red-500/10 p-3 text-xs font-bold text-red-300">⚠️ Floating Cash ₹${floatingTotal} ≥ ₹1,000! Settle with Merchant first.</div>` : ""}

      ${activeCom
        .map((o) => {
          const m = capSuper.merchants[o.merchant_id];
          const qr = capSuper.qrs[o.id];
          return `
            <div class="surface-card rounded-3xl border border-emerald-500/40 bg-slate-900 p-4 space-y-3 text-xs">
              <div class="flex justify-between"><span class="font-black uppercase text-emerald-300">${esc(o.order_type)} • ${esc(o.status.replace(/_/g, " "))}</span><span class="font-black text-emerald-400">Fee ₹${esc(o.delivery_fee)}</span></div>
              <p class="font-bold text-white">${esc(m?.shop_name || "Shop")} → ${esc(o.drop_address)}</p>
              <p class="text-slate-400">Bill ₹${esc(o.items_total)} (${esc((o.items_json || []).map((x: any) => `${x.qty}x ${x.name}`).join(", "))})</p>
              ${
                o.status === "rider_assigned"
                  ? `<a href="${navUrl(Number(o.pickup_lat || 0), Number(o.pickup_lng || 0))}" target="_blank" class="block w-full rounded-xl border border-sky-500/40 bg-sky-500/15 py-2 text-center font-bold text-sky-300">Nav to Shop</a>
                     <div class="flex gap-2"><input id="inp-sotp" maxlength="4" placeholder="Merchant Pickup OTP" class="flex-1 rounded-xl border border-emerald-500/40 bg-slate-950 px-3 py-2 text-center font-mono font-black text-white"/><button type="button" data-cpick="${esc(o.id)}" class="rounded-xl bg-emerald-500 px-4 font-black text-slate-950">Verify Pickup</button></div>`
                  : ""
              }
              ${
                o.status === "picked_up"
                  ? `<a href="${navUrl(Number(o.drop_lat || 0), Number(o.drop_lng || 0))}" target="_blank" class="block w-full rounded-xl border border-sky-500/40 bg-sky-500/15 py-2 text-center font-bold text-sky-300">Nav to Customer</a>
                     <div class="flex gap-2"><input id="inp-sotp" maxlength="4" placeholder="Customer Drop OTP" class="flex-1 rounded-xl border border-amber-500/40 bg-slate-950 px-3 py-2 text-center font-mono font-black text-white"/><button type="button" data-cdrop="${esc(o.id)}" class="rounded-xl bg-amber-400 px-4 font-black text-slate-950">Verify Deliver</button></div>`
                  : ""
              }
              ${
                o.status === "delivered" && o.payment_mode === "pending"
                  ? `<div class="surface-base rounded-2xl border border-emerald-500/35 bg-slate-950 p-3 text-center space-y-2">
                       <p class="font-bold text-emerald-300">Collect ₹${esc(o.items_total)} for ${esc(m?.shop_name || "Shop")}</p>
                       ${qr ? `<img src="${qr}" class="mx-auto h-40 w-40 rounded-xl bg-white p-2"/>` : ""}
                       <p class="font-mono text-[11px] text-slate-300">${esc(m?.upi_id || "")}</p>
                       <div class="grid grid-cols-2 gap-2">
                         <button type="button" data-cpayupi="${esc(o.id)}" class="rounded-xl bg-emerald-500 py-2.5 font-black text-slate-950">UPI Paid</button>
                         <button type="button" data-cpaycash="${esc(o.id)}" class="rounded-xl border border-amber-400/50 bg-amber-400/15 py-2.5 font-black text-amber-300">Cash Collected</button>
                       </div>
                     </div>`
                  : ""
              }
              ${
                o.status === "delivered" && o.payment_mode !== "pending"
                  ? `<button type="button" data-cfare="${esc(o.id)}" class="w-full rounded-xl bg-emerald-500 py-2.5 font-black text-slate-950">Delivery Fare Received (Complete &amp; Rate)</button>`
                  : ""
              }
            </div>`;
        })
        .join("")}

      ${activePar
        .map(
          (p) => `
          <div class="surface-card rounded-3xl border border-sky-500/35 bg-slate-900 p-4 space-y-2.5 text-xs">
            <div class="flex justify-between"><span class="font-black uppercase text-sky-300">PARCEL • ${esc(p.status)}</span><span class="font-black text-emerald-400">₹${esc(p.fare_amount)}</span></div>
            <p class="font-bold text-white">${esc(p.goods_description)} (${esc(p.weight_kg)} kg)</p>
            <p class="text-slate-400">${esc(p.pickup_address)} → ${esc(p.drop_address)}</p>
            ${p.status === "accepted" ? `<button type="button" data-parr="${esc(p.id)}" class="w-full rounded-xl bg-amber-400 py-2 font-black text-slate-950">Arrived at Pickup</button>` : ""}
            ${p.status === "arrived_pickup" ? `<div class="flex gap-2"><input id="inp-sotp" maxlength="4" placeholder="Pickup OTP" class="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-center font-mono font-black text-white"/><button type="button" data-ppick="${esc(p.id)}" class="rounded-xl bg-emerald-500 px-4 font-black text-slate-950">Verify Pickup</button></div>` : ""}
            ${p.status === "picked_up" ? `<div class="flex gap-2"><input id="inp-sotp" maxlength="4" placeholder="Drop OTP" class="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-center font-mono font-black text-white"/><button type="button" data-pdrop="${esc(p.id)}" class="rounded-xl bg-emerald-500 px-4 font-black text-slate-950">Verify Deliver</button></div>` : ""}
          </div>`
        )
        .join("")}

      <h3 class="text-xs font-extrabold uppercase text-slate-400">Food &amp; Grocery Deliveries (${incCom.length})</h3>
      ${incCom
        .map(
          (o) => `
          <div class="surface-card rounded-2xl border border-emerald-500/30 bg-slate-900 p-4 text-xs space-y-2">
            <div class="flex justify-between"><span class="font-bold uppercase text-emerald-300">${esc(o.order_type)} Order</span><span class="font-black text-emerald-400">Fee ₹${esc(o.delivery_fee)}</span></div>
            <p class="text-white">${esc(o.pickup_address)} → ${esc(o.drop_address)}</p>
            <button type="button" data-cacc="${esc(o.id)}" ${overLimit ? "disabled" : ""} class="w-full rounded-xl bg-emerald-500 py-2 font-black text-slate-950 disabled:opacity-50">Accept Delivery</button>
          </div>`
        )
        .join("")}

      <h3 class="text-xs font-extrabold uppercase text-slate-400">Incoming ${esc(profile.vehicle_type || "")} Parcels (${incPar.length})</h3>
      ${incPar
        .map(
          (p) => `
          <div class="surface-card rounded-2xl border border-sky-500/30 bg-slate-900 p-4 text-xs space-y-2">
            <div class="flex justify-between"><span class="font-bold uppercase text-sky-300">${esc(p.vehicle_type)} Parcel</span><span class="font-black text-emerald-400">₹${esc(p.fare_amount)}</span></div>
            <p class="text-slate-300">${esc(p.goods_description)} (${esc(p.weight_kg)} kg)</p>
            <button type="button" data-pacc="${esc(p.id)}" class="w-full rounded-xl bg-sky-400 py-2 font-black text-slate-950">Accept Parcel</button>
          </div>`
        )
        .join("")}
    </div>
  `;
}

export function bindCapSuperEvents(sb: SupabaseClient, profile: any, renderFn: () => void, toastFn: (m: string) => void) {
  const getOtp = () => (document.getElementById("inp-sotp") as HTMLInputElement | null)?.value.trim() || "";

  document.querySelectorAll<HTMLElement>("[data-fsettle]").forEach((b) => {
    b.onclick = async () => {
      await sb.from("commerce_orders").update({ rider_settlement_status: "pending_confirm" }).eq("id", b.dataset.fsettle || "");
      toastFn("Marked transferred! Waiting Merchant confirm.");
      await loadCapSuper(sb, profile);
      renderFn();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-cacc]").forEach((b) => {
    b.onclick = async () => {
      await sb.from("commerce_orders").update({ rider_id: profile.id, status: "rider_assigned" }).eq("id", b.dataset.cacc || "").eq("status", "ready_for_pickup");
      await loadCapSuper(sb, profile);
      renderFn();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-cpick]").forEach((b) => {
    b.onclick = async () => {
      const o = capSuper.orders.find((x) => x.id === b.dataset.cpick);
      if (!o || getOtp() !== o.pickup_otp) { toastFn("Wrong Merchant Pickup OTP!"); return; }
      await sb.from("commerce_orders").update({ status: "picked_up" }).eq("id", o.id);
      await loadCapSuper(sb, profile);
      renderFn();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-cdrop]").forEach((b) => {
    b.onclick = async () => {
      const o = capSuper.orders.find((x) => x.id === b.dataset.cdrop);
      if (!o || getOtp() !== o.drop_otp) { toastFn("Wrong Customer Drop OTP!"); return; }
      await sb.from("commerce_orders").update({ status: "delivered", delivered_at: new Date().toISOString() }).eq("id", o.id);
      await loadCapSuper(sb, profile);
      renderFn();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-cpayupi]").forEach((b) => {
    b.onclick = async () => {
      await sb.from("commerce_orders").update({ payment_mode: "upi_merchant" }).eq("id", b.dataset.cpayupi || "");
      await loadCapSuper(sb, profile);
      renderFn();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-cpaycash]").forEach((b) => {
    b.onclick = async () => {
      const o = capSuper.orders.find((x) => x.id === b.dataset.cpaycash);
      if (!o) return;
      await sb.from("commerce_orders").update({ payment_mode: "cash_to_rider", cash_collected_by_rider: Number(o.items_total || 0), rider_settlement_status: "floating" }).eq("id", o.id);
      await loadCapSuper(sb, profile);
      renderFn();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-cfare]").forEach((b) => {
    b.onclick = async () => {
      const id = b.dataset.cfare || "";
      await sb.from("commerce_orders").update({ status: "completed", delivery_fee_paid: true }).eq("id", id);
      toastFn("Delivery completed! Rate Customer & Merchant.");
      const m = document.getElementById("modal");
      if (m) {
        m.classList.remove("hidden");
        m.innerHTML = `
          <div class="surface-card w-full max-w-sm rounded-3xl border border-amber-500/35 bg-slate-900 p-5 text-center space-y-3">
            <h3 class="text-base font-black text-white">Rate Customer &amp; Merchant</h3>
            <p class="text-xs text-slate-400">Tap ★ to submit 5-star feedback</p>
            <div class="flex justify-center gap-2">${[1,2,3,4,5].map(n => `<button type="button" data-r2="${n}" class="h-10 w-10 rounded-xl bg-amber-400/20 border border-amber-400 text-amber-300 font-black">★</button>`).join("")}</div>
          </div>`;
        m.querySelectorAll<HTMLElement>("[data-r2]").forEach(rb => {
          rb.onclick = async () => {
            const st = Number(rb.dataset.r2 || 5);
            await sb.from("commerce_orders").update({ customer_rating: st, merchant_rating: st }).eq("id", id);
            m.classList.add("hidden");
            toastFn(`Rated ${st}★!`);
          };
        });
      }
      await loadCapSuper(sb, profile);
      renderFn();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-pacc]").forEach((b) => {
    b.onclick = async () => {
      await sb.from("parcel_orders").update({ rider_id: profile.id, status: "accepted" }).eq("id", b.dataset.pacc || "").eq("status", "searching");
      await loadCapSuper(sb, profile);
      renderFn();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-parr]").forEach((b) => {
    b.onclick = async () => {
      await sb.from("parcel_orders").update({ status: "arrived_pickup" }).eq("id", b.dataset.parr || "");
      await loadCapSuper(sb, profile);
      renderFn();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-ppick]").forEach((b) => {
    b.onclick = async () => {
      const p = capSuper.parcels.find((x) => x.id === b.dataset.ppick);
      if (!p || getOtp() !== p.pickup_otp) { toastFn("Wrong Pickup OTP!"); return; }
      await sb.from("parcel_orders").update({ status: "picked_up" }).eq("id", p.id);
      await loadCapSuper(sb, profile);
      renderFn();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-pdrop]").forEach((b) => {
    b.onclick = async () => {
      const p = capSuper.parcels.find((x) => x.id === b.dataset.pdrop);
      if (!p || getOtp() !== p.drop_otp) { toastFn("Wrong Drop OTP!"); return; }
      await sb.from("parcel_orders").update({ status: "delivered", delivered_at: new Date().toISOString() }).eq("id", p.id);
      toastFn("Parcel delivered!");
      await loadCapSuper(sb, profile);
      renderFn();
    };
  });
}
