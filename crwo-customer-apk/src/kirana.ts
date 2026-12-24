import type { SupabaseClient } from "@supabase/supabase-js";

export const custKiranaState = {
  sub: "browse" as "browse" | "orders",
  shops: [] as any[],
  selectedShopId: "",
  items: [] as any[],
  cart: {} as Record<string, number>,
  orders: [] as any[],
  savedAddresses: [] as any[],
  addrPickerOpen: false,
  dropAddr: "",
  dropLat: null as number | null,
  dropLng: null as number | null,
  searchQ: "",
  cat: "All",
  payMode: "cod" as "cod" | "online_paid",
  utr: "",
  note: "",
  placing: false,
  qrDataUrl: null as string | null,
  riderMap: {} as Record<string, any>,
  shopMap: {} as Record<string, any>,
  settings: {
    pickup_per_km: 5,
    drop_per_km: 10,
    base_delivery_fee: 15,
    min_delivery_fee: 25,
    floating_cash_limit: 500,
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
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

export function calcKiranaDeliveryFee(km: number): number {
  const s = custKiranaState.settings;
  const dKm = Math.max(0, Number(km || 0));
  const raw = Math.round(Number(s.base_delivery_fee || 15) + dKm * Number(s.drop_per_km || 10));
  return Math.max(Number(s.min_delivery_fee || 25), raw);
}

export function kiranaOrderCode(o: any): string {
  if (o?.order_code) return String(o.order_code);
  return `CRWO${String(o?.id || "0000").slice(0, 6).toUpperCase()}`;
}

export async function refreshCustomerKirana(sb: SupabaseClient, userId: string) {
  const [gsRes, shRes, ordRes, addrRes] = await Promise.all([
    sb.from("grocery_settings").select("*").eq("id", "default").maybeSingle(),
    sb.from("merchants").select("*").eq("service_type", "grocery").eq("is_approved", true).order("is_online", { ascending: false }),
    sb.from("commerce_orders").select("*").eq("order_type", "grocery").eq("customer_id", userId).order("created_at", { ascending: false }).limit(40),
    sb.from("customer_addresses").select("*").eq("customer_id", userId).order("created_at", { ascending: false }).limit(20),
  ]);
  if (gsRes.data) custKiranaState.settings = { ...custKiranaState.settings, ...gsRes.data };
  if (shRes.data) {
    custKiranaState.shops = shRes.data;
    shRes.data.forEach((m: any) => { custKiranaState.shopMap[m.id] = m; });
  }
  if (ordRes.data) {
    custKiranaState.orders = ordRes.data;
    const rIds = Array.from(new Set(ordRes.data.map((o: any) => o.rider_id).filter(Boolean)));
    if (rIds.length > 0) {
      const rp = await sb.from("profiles").select("id, full_name, phone, vehicle_number").in("id", rIds);
      (rp.data || []).forEach((r: any) => { custKiranaState.riderMap[r.id] = r; });
    }
  }
  if (addrRes.data) custKiranaState.savedAddresses = addrRes.data;
  if (custKiranaState.selectedShopId) {
    const itRes = await sb
      .from("merchant_items")
      .select("*")
      .eq("service_type", "grocery")
      .eq("merchant_id", custKiranaState.selectedShopId)
      .eq("is_published", true)
      .order("created_at", { ascending: false });
    if (itRes.data) custKiranaState.items = itRes.data;
  }
}

export function renderCustomerKiranaTabHtml(pickup: { lat: number; lng: number; address: string } | null): string {
  const s = custKiranaState;
  const selShop = s.shops.find((x) => x.id === s.selectedShopId);
  const myOrders = s.orders;
  const activeCount = myOrders.filter((o) =>
    ["placed", "received", "merchant_accepted", "preparing", "ready", "assigned", "rider_assigned", "picked_up", "out_for_delivery", "reached_drop"].includes(o.status)
  ).length;

  const header = `
    <div class="rounded-3xl border border-red-500/40 bg-gradient-to-r from-red-950/65 via-slate-900 to-slate-950 p-4 space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h1 class="text-lg font-black text-red-400">🛒 CRWO Kirana</h1>
          <p class="text-[11px] text-slate-300">Daily groceries · 0% commission · Customer pays delivery</p>
        </div>
        <span class="rounded-full bg-red-600/20 border border-red-500/40 px-2.5 py-1 text-[10px] font-black text-red-300">≤ ${s.settings.max_radius_km} km</span>
      </div>
      <div class="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-950 p-1 text-xs font-black">
        <button type="button" data-ksub="browse" class="rounded-xl py-2 ${s.sub === "browse" ? "bg-red-600 text-white" : "text-slate-400"}">🏪 Stores</button>
        <button type="button" data-ksub="orders" class="rounded-xl py-2 ${s.sub === "orders" ? "bg-red-600 text-white" : "text-slate-400"}">📦 Orders (${activeCount > 0 ? `${activeCount} Live` : myOrders.length})</button>
      </div>
    </div>`;

  if (s.sub === "orders") {
    return `
      <div class="mx-auto w-full max-w-xl px-3 py-4 pb-24 space-y-3">
        ${header}
        ${
          myOrders.length === 0
            ? `<div class="rounded-3xl border border-dashed border-red-500/30 p-8 text-center text-xs text-slate-400">No Kirana orders yet. Order from a nearby store!</div>`
            : myOrders
                .map((o) => {
                  const sh = s.shopMap[o.merchant_id];
                  const rr = s.riderMap[o.rider_id];
                  const canCancel = ["placed", "received", "merchant_accepted", "preparing"].includes(o.status);
                  const isCanc = o.status === "cancelled";
                  const isDone = o.status === "delivered" || o.status === "completed";
                  const steps = ["received", "merchant_accepted", "preparing", "ready", "assigned", "picked_up", "delivered"];
                  const idx = Math.max(0, steps.indexOf(o.status));
                  return `
                    <div class="rounded-3xl border border-red-500/35 bg-slate-900 p-4 space-y-2.5 text-xs shadow-lg">
                      <div class="flex items-center justify-between">
                        <span class="font-mono font-black text-red-400">${esc(kiranaOrderCode(o))}</span>
                        <span class="rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase ${
                          isCanc ? "bg-red-500/20 text-red-300" : isDone ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"
                        }">${esc(String(o.status).replace(/_/g, " "))}</span>
                      </div>
                      <p class="font-bold text-white">${esc(sh?.shop_name || "Kirana Store")} · ${esc(new Date(o.created_at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }))}</p>
                      <div class="flex flex-wrap gap-1">
                        ${(Array.isArray(o.items_json) ? o.items_json : []).map((i: any) => `<span class="rounded-lg border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] text-slate-200">${esc(i.name)} × ${esc(i.qty)}</span>`).join("")}
                      </div>
                      <div class="grid grid-cols-3 gap-1.5 text-center font-mono text-[10px]">
                        <div class="rounded-xl bg-slate-950 p-2"><p class="text-slate-400">PICKUP</p><p class="text-sm font-black text-amber-300">${esc(o.pickup_otp || "----")}</p></div>
                        <div class="rounded-xl bg-slate-950 p-2"><p class="text-slate-400">DROP</p><p class="text-sm font-black text-emerald-400">${esc(o.drop_otp || "----")}</p></div>
                        <div class="rounded-xl bg-slate-950 p-2"><p class="text-slate-400">RETURN</p><p class="text-sm font-black text-red-400">${esc(o.return_otp || "----")}</p></div>
                      </div>
                      <div class="grid grid-cols-5 gap-1">
                        ${["Recv", "Pack", "Ready", "Way", "Done"].map((_, i) => `<div class="h-1.5 rounded-full ${!isCanc && i <= Math.min(4, Math.floor((idx / 6) * 5)) ? "bg-red-500" : "bg-slate-800"}"></div>`).join("")}
                      </div>
                      ${rr ? `<div class="flex items-center justify-between rounded-xl bg-slate-950 px-3 py-2"><span class="font-bold text-white">🛵 ${esc(rr.full_name)} ${rr.vehicle_number ? `· ${esc(rr.vehicle_number)}` : ""}</span>${rr.phone ? `<a href="tel:${esc(rr.phone)}" class="rounded-lg bg-emerald-500 px-2.5 py-1 text-[10px] font-black text-slate-950">📞 Call</a>` : ""}</div>` : ""}
                      <div class="flex items-center justify-between border-t border-slate-800 pt-2">
                        <span class="text-slate-300">Items ₹${Number(o.items_total || 0).toFixed(0)} + Deliv ₹${Number(o.customer_delivery_fee || o.delivery_fee || 0).toFixed(0)}</span>
                        <b class="font-mono text-sm text-emerald-400">₹${Number(o.total_amount || 0).toFixed(0)}</b>
                      </div>
                      ${canCancel ? `<button type="button" data-kcancel="${esc(o.id)}" class="w-full rounded-xl border border-red-500/40 bg-red-950/30 py-2 font-bold text-red-300">Cancel Order</button>` : ""}
                    </div>`;
                })
                .join("")
        }
      </div>`;
  }

  if (!selShop) {
    const pLat = s.dropLat ?? pickup?.lat ?? null;
    const pLng = s.dropLng ?? pickup?.lng ?? null;
    return `
      <div class="mx-auto w-full max-w-xl px-3 py-4 pb-24 space-y-3">
        ${header}
        ${
          s.shops.length === 0
            ? `<div class="rounded-3xl border border-dashed border-red-500/35 p-10 text-center text-xs text-slate-400">No Kirana stores online near you yet. Ask your local Kirana shop to join CRWO Kirana!</div>`
            : s.shops
                .map((m) => {
                  const km = pLat != null && pLng != null && m.shop_lat && m.shop_lng ? hKm(pLat, pLng, m.shop_lat, m.shop_lng) : null;
                  const fee = calcKiranaDeliveryFee(km ?? 1.5);
                  return `
                    <button type="button" data-kshop="${esc(m.id)}" class="flex w-full items-center gap-3 rounded-3xl border border-red-500/35 bg-slate-900 p-4 text-left shadow-lg">
                      ${m.shop_image_url ? `<img src="${esc(m.shop_image_url)}" class="h-16 w-16 shrink-0 rounded-2xl border border-red-500/40 object-cover"/>` : `<div class="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-red-600/20 text-3xl">🛒</div>`}
                      <div class="min-w-0 flex-1 space-y-0.5">
                        <div class="flex items-center justify-between gap-2">
                          <p class="truncate text-sm font-black text-white">${esc(m.shop_name)}</p>
                          <span class="shrink-0 rounded-full px-2 py-0.5 text-[9px] font-black ${m.is_online ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-400"}">${m.is_online ? "OPEN" : "CLOSED"}</span>
                        </div>
                        <p class="truncate text-[11px] text-slate-400">${esc([m.area_locality, m.city_village, m.pin_code].filter(Boolean).join(", "))}</p>
                        <p class="text-[11px] font-bold text-red-300">${km != null ? `${km} km · ` : ""}Delivery ₹${fee} (Paid by Customer)</p>
                      </div>
                    </button>`;
                })
                .join("")
        }
      </div>`;
  }

  const pLat = s.dropLat ?? pickup?.lat ?? null;
  const pLng = s.dropLng ?? pickup?.lng ?? null;
  const distKm = pLat != null && pLng != null && selShop.shop_lat && selShop.shop_lng ? hKm(pLat, pLng, selShop.shop_lat, selShop.shop_lng) : 1.5;
  const cats = ["All", ...Array.from(new Set(s.items.map((it) => it.category || "Grocery")))];
  const filtered = s.items.filter((it) => {
    const q = s.searchQ.trim().toLowerCase();
    const okQ = !q || String(it.name || "").toLowerCase().includes(q);
    const okC = s.cat === "All" || (it.category || "Grocery") === s.cat;
    return okQ && okC;
  });
  const cartRows = s.items.filter((it) => Number(s.cart[it.id] || 0) > 0);
  const itemsTotal = cartRows.reduce((sum, it) => sum + Number(it.price || 0) * Number(s.cart[it.id] || 0), 0);
  const custDelivFee = cartRows.length > 0 ? calcKiranaDeliveryFee(distKm) : 0;
  const grandTotal = itemsTotal + custDelivFee;
  const addrDisplay = s.dropAddr || pickup?.address || "";

  return `
    <div class="mx-auto w-full max-w-xl px-3 py-4 pb-28 space-y-3">
      ${header}
      <div class="flex items-center justify-between gap-2 rounded-2xl border border-red-500/40 bg-slate-900 p-3">
        <div class="min-w-0">
          <p class="truncate text-sm font-black text-white">${esc(selShop.shop_name)}</p>
          <p class="text-[10px] text-red-300">${distKm} km · Delivery ₹${calcKiranaDeliveryFee(distKm)} (Customer Pays)</p>
        </div>
        <button id="btn-k-back" type="button" class="shrink-0 rounded-xl border border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-300">← Stores</button>
      </div>
      <input id="inp-k-search" value="${esc(s.searchQ)}" placeholder="Search atta, dal, milk, oil..." class="w-full rounded-xl border border-red-500/35 bg-slate-950 px-3.5 py-2.5 text-xs text-white"/>
      <div class="flex gap-1.5 overflow-x-auto pb-1">
        ${cats.map((c) => `<button type="button" data-kcat="${esc(c)}" class="shrink-0 rounded-full px-3 py-1 text-[10px] font-bold ${s.cat === c ? "bg-red-600 text-white" : "border border-slate-700 bg-slate-900 text-slate-300"}">${esc(c)}</button>`).join("")}
      </div>
      <div class="space-y-2">
        ${filtered.length === 0 ? `<p class="py-8 text-center text-xs text-slate-500">No items found.</p>` : filtered.map((it) => {
          const qty = Number(s.cart[it.id] || 0);
          const minQ = Math.max(1, Number(it.min_qty || 1));
          const oos = Boolean(it.is_out_of_stock);
          return `
            <div class="flex items-center gap-3 rounded-2xl border ${oos ? "border-slate-800 opacity-55" : "border-red-500/25"} bg-slate-900 p-3">
              ${it.image_url ? `<img src="${esc(it.image_url)}" class="h-14 w-14 shrink-0 rounded-xl border border-slate-700 object-cover"/>` : `<div class="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-red-600/15 text-2xl">🛍️</div>`}
              <div class="min-w-0 flex-1">
                <p class="truncate text-xs font-black text-white">${esc(it.name)}</p>
                <p class="text-[10px] text-slate-400">${esc(it.unit || "1 pc")} · Min Qty: ${minQ}</p>
                <p class="font-mono text-sm font-black text-red-400">₹${Number(it.price || 0).toFixed(0)}</p>
              </div>
              ${oos ? `<span class="rounded-lg bg-slate-800 px-2.5 py-1 text-[10px] font-bold text-slate-400">Sold Out</span>` : qty === 0 ? `<button type="button" data-kadd="${esc(it.id)}" data-kmin="${minQ}" class="shrink-0 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-black text-white">Add</button>` : `<div class="flex shrink-0 items-center gap-2 rounded-xl bg-red-600 px-2.5 py-1.5 text-xs font-black text-white"><button type="button" data-kdec="${esc(it.id)}" data-kmin="${minQ}">−</button><span>${qty}</span><button type="button" data-kinc="${esc(it.id)}">+</button></div>`}
            </div>`;
        }).join("")}
      </div>

      ${cartRows.length > 0 ? `
        <div class="rounded-3xl border-2 border-red-500/55 bg-slate-950 p-4 space-y-3 text-xs shadow-2xl">
          <div class="space-y-1">
            <div class="flex justify-between text-slate-300"><span>Items (${cartRows.length})</span><b class="text-white">₹${itemsTotal.toFixed(0)}</b></div>
            <div class="flex justify-between text-amber-300"><span>Delivery Fee (Customer Pays · ${distKm} km)</span><b>₹${custDelivFee.toFixed(0)}</b></div>
            <div class="flex justify-between border-t border-slate-800 pt-2 text-sm font-black text-white"><span>Grand Total</span><span class="font-mono text-red-400">₹${grandTotal.toFixed(0)}</span></div>
          </div>
          <div class="space-y-1.5">
            <div class="flex items-center justify-between">
              <label class="text-[10px] font-bold uppercase text-slate-400">Delivery Address *</label>
              ${s.savedAddresses.length > 0 ? `<button type="button" id="btn-k-savedaddr" class="text-[10px] font-black text-red-300">📍 Saved Addresses (${s.savedAddresses.length})</button>` : ""}
            </div>
            <input id="inp-k-addr" value="${esc(addrDisplay)}" placeholder="Full delivery address *" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-white"/>
          </div>
          ${s.addrPickerOpen ? `<div class="space-y-1.5 rounded-2xl border border-red-500/40 bg-slate-900 p-2.5">${s.savedAddresses.map((a) => `<button type="button" data-kpicksa="${esc(a.id)}" class="block w-full rounded-xl bg-slate-950 p-2 text-left text-[11px]"><b class="text-red-300">${esc(a.location_type || a.label || "Saved")} · ${esc(a.title_tag || a.recipient_name || "")}</b><br/><span class="text-slate-300">${esc(a.full_address)}</span></button>`).join("")}</div>` : ""}
          <div class="grid grid-cols-2 gap-2">
            <button type="button" data-kpm="cod" class="rounded-xl py-2.5 font-black ${s.payMode === "cod" ? "bg-red-600 text-white" : "border border-slate-700 text-slate-300"}">Cash on Delivery</button>
            <button type="button" data-kpm="online_paid" class="rounded-xl py-2.5 font-black ${s.payMode === "online_paid" ? "bg-emerald-500 text-slate-950" : "border border-slate-700 text-slate-300"}">Pay Online (UPI)</button>
          </div>
          ${s.payMode === "online_paid" && selShop.upi_id ? `
            <div class="rounded-2xl border border-emerald-500/40 bg-emerald-950/25 p-3 text-center space-y-2">
              ${s.qrDataUrl ? `<div class="mx-auto inline-block rounded-xl bg-white p-1.5"><img src="${s.qrDataUrl}" class="h-36 w-36"/></div>` : ""}
              <p class="text-[11px] text-emerald-300">Pay ₹${grandTotal.toFixed(0)} to <b class="font-mono text-white">${esc(selShop.upi_id)}</b></p>
              <button type="button" id="btn-k-copyupi" class="rounded-lg border border-emerald-500/40 px-3 py-1 text-[10px] font-bold text-emerald-300">Copy UPI ID</button>
              <input id="inp-k-utr" value="${esc(s.utr)}" placeholder="Enter 12-digit UTR Number *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-white"/>
            </div>` : ""}
          <button id="btn-k-place" type="button" ${s.placing ? "disabled" : ""} class="w-full rounded-2xl bg-red-600 py-3.5 text-sm font-black text-white disabled:opacity-50">${s.placing ? "Placing Order..." : `Place Kirana Order · ₹${grandTotal.toFixed(0)}`}</button>
        </div>` : ""}
    </div>`;
}

export function bindCustomerKiranaEvents(
  sb: SupabaseClient,
  profile: any,
  pickup: { lat: number; lng: number; address: string } | null,
  toast: (m: string) => void,
  render: () => void
) {
  const s = custKiranaState;
  const genQr = async () => {
    const sh = s.shops.find((x) => x.id === s.selectedShopId);
    if (!sh?.upi_id || s.payMode !== "online_paid") { s.qrDataUrl = null; return; }
    const cartRows = s.items.filter((it) => Number(s.cart[it.id] || 0) > 0);
    const itemsTotal = cartRows.reduce((sum, it) => sum + Number(it.price || 0) * Number(s.cart[it.id] || 0), 0);
    const pLat = s.dropLat ?? pickup?.lat ?? null;
    const pLng = s.dropLng ?? pickup?.lng ?? null;
    const km = pLat != null && pLng != null && sh.shop_lat && sh.shop_lng ? hKm(pLat, pLng, sh.shop_lat, sh.shop_lng) : 1.5;
    const tot = itemsTotal + calcKiranaDeliveryFee(km);
    const uri = `upi://pay?pa=${encodeURIComponent(sh.upi_id)}&pn=${encodeURIComponent(sh.shop_name || "Kirana")}&am=${tot.toFixed(2)}&cu=INR&tn=CRWO+Kirana`;
    s.qrDataUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(uri)}`;
  };
  document.querySelectorAll<HTMLElement>("[data-ksub]").forEach((b) => { b.onclick = () => { s.sub = b.dataset.ksub as any; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-kshop]").forEach((b) => {
    b.onclick = async () => {
      s.selectedShopId = b.dataset.kshop || "";
      s.cart = {};
      await refreshCustomerKirana(sb, profile.id);
      render();
    };
  });
  document.getElementById("btn-k-back")?.addEventListener("click", () => { s.selectedShopId = ""; s.cart = {}; render(); });
  document.getElementById("inp-k-search")?.addEventListener("input", (e) => { s.searchQ = (e.target as HTMLInputElement).value; render(); });
  document.querySelectorAll<HTMLElement>("[data-kcat]").forEach((b) => { b.onclick = () => { s.cat = b.dataset.kcat || "All"; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-kadd]").forEach((b) => { b.onclick = () => { s.cart[b.dataset.kadd || ""] = Number(b.dataset.kmin || 1); render(); }; });
  document.querySelectorAll<HTMLElement>("[data-kinc]").forEach((b) => { b.onclick = () => { const id = b.dataset.kinc || ""; s.cart[id] = Number(s.cart[id] || 0) + 1; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-kdec]").forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.kdec || "";
      const minQ = Number(b.dataset.kmin || 1);
      const nxt = Number(s.cart[id] || 0) - 1;
      s.cart[id] = nxt < minQ ? 0 : nxt;
      render();
    };
  });
  document.getElementById("inp-k-addr")?.addEventListener("input", (e) => { s.dropAddr = (e.target as HTMLInputElement).value; });
  document.getElementById("inp-k-utr")?.addEventListener("input", (e) => { s.utr = (e.target as HTMLInputElement).value; });
  document.getElementById("btn-k-savedaddr")?.addEventListener("click", () => { s.addrPickerOpen = !s.addrPickerOpen; render(); });
  document.querySelectorAll<HTMLElement>("[data-kpicksa]").forEach((b) => {
    b.onclick = () => {
      const sa = s.savedAddresses.find((x) => x.id === b.dataset.kpicksa);
      if (sa) {
        s.dropAddr = sa.full_address || "";
        s.dropLat = sa.lat != null ? Number(sa.lat) : null;
        s.dropLng = sa.lng != null ? Number(sa.lng) : null;
        s.addrPickerOpen = false;
        render();
      }
    };
  });
  document.querySelectorAll<HTMLElement>("[data-kpm]").forEach((b) => {
    b.onclick = async () => {
      s.payMode = b.dataset.kpm as any;
      await genQr();
      render();
    };
  });
  document.getElementById("btn-k-copyupi")?.addEventListener("click", () => {
    const sh = s.shops.find((x) => x.id === s.selectedShopId);
    if (sh?.upi_id) { void navigator.clipboard.writeText(sh.upi_id); toast(`UPI copied: ${sh.upi_id}`); }
  });
  document.getElementById("btn-k-place")?.addEventListener("click", async () => {
    if (s.placing) return;
    const sh = s.shops.find((x) => x.id === s.selectedShopId);
    if (!sh) return;
    const activeExisting = s.orders.find((o) => ["placed", "received", "merchant_accepted", "preparing", "ready", "assigned", "rider_assigned", "picked_up", "out_for_delivery", "reached_drop"].includes(o.status));
    if (activeExisting) {
      toast("You already have an active Kirana order. Complete or cancel it before placing another.");
      s.sub = "orders"; render(); return;
    }
    const addr = (s.dropAddr || pickup?.address || "").trim();
    if (!addr) { toast("Please enter delivery address."); return; }
    if (s.payMode === "online_paid" && !s.utr.trim()) { toast("Enter 12-digit UTR number."); return; }
    const cartRows = s.items.filter((it) => Number(s.cart[it.id] || 0) > 0);
    if (cartRows.length === 0) return;
    s.placing = true; render();
    try {
      const pLat = s.dropLat ?? pickup?.lat ?? null;
      const pLng = s.dropLng ?? pickup?.lng ?? null;
      const dKm = pLat != null && pLng != null && sh.shop_lat && sh.shop_lng ? hKm(pLat, pLng, sh.shop_lat, sh.shop_lng) : 1.5;
      const itemsTotal = cartRows.reduce((sum, it) => sum + Number(it.price || 0) * Number(s.cart[it.id] || 0), 0);
      const dFee = calcKiranaDeliveryFee(dKm);
      const ins = await sb.from("commerce_orders").insert({
        order_type: "grocery",
        customer_id: profile.id,
        merchant_id: sh.id,
        items_json: cartRows.map((it) => ({ id: it.id, name: it.name, price: Number(it.price), qty: Number(s.cart[it.id]), unit: it.unit })),
        items_total: itemsTotal,
        delivery_fee: dFee,
        customer_delivery_fee: dFee,
        drop_fee: dFee,
        pickup_fee: Math.round(Number(s.settings.pickup_per_km || 5)),
        total_amount: itemsTotal + dFee,
        distance_km: dKm,
        pickup_address: [sh.shop_name, sh.city_village, sh.pin_code].filter(Boolean).join(", "),
        pickup_lat: sh.shop_lat || null,
        pickup_lng: sh.shop_lng || null,
        drop_address: addr,
        drop_lat: pLat,
        drop_lng: pLng,
        pickup_otp: String(Math.floor(1000 + Math.random() * 9000)),
        drop_otp: String(Math.floor(1000 + Math.random() * 9000)),
        payment_mode: s.payMode,
        payment_utr: s.payMode === "online_paid" ? s.utr.trim() : null,
        status: "received",
      });
      if (ins.error) { toast(ins.error.message); return; }
      s.cart = {}; s.utr = ""; s.qrDataUrl = null; s.sub = "orders";
      toast("Kirana order placed! 🛒");
      await refreshCustomerKirana(sb, profile.id);
    } finally {
      s.placing = false; render();
    }
  });
  document.querySelectorAll<HTMLElement>("[data-kcancel]").forEach((b) => {
    b.onclick = async () => {
      const r = await sb.rpc("customer_cancel_grocery_order", { p_order_id: b.dataset.kcancel || "", p_reason: "Cancelled by customer" });
      if (r.error || (r.data && !r.data.ok)) { toast(r.error?.message || r.data?.error || "Cannot cancel."); return; }
      toast("Kirana order cancelled.");
      await refreshCustomerKirana(sb, profile.id); render();
    };
  });
}
