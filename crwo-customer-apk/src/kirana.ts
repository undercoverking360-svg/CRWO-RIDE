import type { SupabaseClient } from "@supabase/supabase-js";

export const custKiranaState = {
  loaded: false,
  viewMode: "store" as "store" | "history",
  cityFilter: "all",
  selectedShopId: "",
  categoryFilter: "all",
  searchQ: "",
  shops: [] as any[],
  allItems: [] as any[],
  items: [] as any[],
  cart: {} as Record<string, number>,
  orders: [] as any[],
  savedAddresses: [] as any[],
  addrPickerOpen: false,
  dropAddr: "",
  dropLat: null as number | null,
  dropLng: null as number | null,
  note: "",
  payMode: "cod" as "cod" | "online_paid",
  utr: "",
  proofFile: null as File | null,
  placing: false,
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
  const [gsRes, shRes, allItRes, ordRes, addrRes] = await Promise.all([
    sb.from("grocery_settings").select("*").eq("id", "default").maybeSingle(),
    sb.from("merchants").select("*").eq("service_type", "grocery").eq("is_approved", true).order("is_online", { ascending: false }),
    sb.from("merchant_items").select("*").eq("service_type", "grocery").eq("is_published", true).order("created_at", { ascending: false }),
    sb.from("commerce_orders").select("*").eq("order_type", "grocery").eq("customer_id", userId).order("created_at", { ascending: false }).limit(50),
    sb.from("customer_addresses").select("*").eq("customer_id", userId).order("created_at", { ascending: false }).limit(20),
  ]);
  if (gsRes.data) custKiranaState.settings = { ...custKiranaState.settings, ...gsRes.data };
  if (shRes.data) {
    custKiranaState.shops = shRes.data;
    custKiranaState.shopMap = {};
    shRes.data.forEach((m: any) => { custKiranaState.shopMap[m.id] = m; });
  }
  if (allItRes.data) {
    custKiranaState.allItems = allItRes.data;
    if (custKiranaState.selectedShopId) {
      custKiranaState.items = allItRes.data.filter((it: any) => it.merchant_id === custKiranaState.selectedShopId);
    }
  }
  if (ordRes.data) {
    custKiranaState.orders = ordRes.data;
    const rIds = Array.from(new Set(ordRes.data.map((o: any) => o.rider_id).filter(Boolean)));
    if (rIds.length > 0) {
      const rp = await sb.from("profiles").select("id, full_name, phone, vehicle_type, vehicle_number, avatar_url").in("id", rIds);
      (rp.data || []).forEach((r: any) => { custKiranaState.riderMap[r.id] = r; });
    }
  }
  if (addrRes.data) custKiranaState.savedAddresses = addrRes.data;
  custKiranaState.loaded = true;
}

function isShopOpen(r: any): boolean {
  if (!r?.is_online) return false;
  return true;
}

export function renderCustomerKiranaTabHtml(pickup: { lat: number; lng: number; address: string } | null): string {
  const s = custKiranaState;
  const refLat = s.dropLat ?? pickup?.lat ?? null;
  const refLng = s.dropLng ?? pickup?.lng ?? null;
  const activeOrders = s.orders.filter((o) =>
    ["placed", "received", "merchant_accepted", "preparing", "ready", "assigned", "rider_assigned", "picked_up", "out_for_delivery", "reached_drop"].includes(o.status)
  );
  const cities = Array.from(new Set(s.shops.map((m) => String(m.city_village || "").trim()).filter(Boolean)));
  const shopItemsMap: Record<string, any[]> = {};
  s.allItems.forEach((it) => {
    if (!shopItemsMap[it.merchant_id]) shopItemsMap[it.merchant_id] = [];
    shopItemsMap[it.merchant_id].push(it);
  });

  const q = s.searchQ.trim().toLowerCase();
  const visibleShops = s.shops
    .filter((m) => {
      if (s.cityFilter !== "all" && String(m.city_village || "").trim().toLowerCase() !== s.cityFilter.toLowerCase()) return false;
      if (!q) return true;
      const hitShop = String(m.shop_name || "").toLowerCase().includes(q) || String(m.city_village || "").toLowerCase().includes(q);
      const hitItem = (shopItemsMap[m.id] || []).some((it) => String(it.name || "").toLowerCase().includes(q) || String(it.category || "").toLowerCase().includes(q));
      return hitShop || hitItem;
    })
    .sort((a, b) => {
      if (Boolean(a.is_online) !== Boolean(b.is_online)) return a.is_online ? -1 : 1;
      if (refLat != null && refLng != null && a.shop_lat && b.shop_lat) {
        return hKm(refLat, refLng, a.shop_lat, a.shop_lng) - hKm(refLat, refLng, b.shop_lat, b.shop_lng);
      }
      return 0;
    });

  const selectedShop = s.shops.find((x) => x.id === s.selectedShopId) || null;
  const shopItems = selectedShop ? (shopItemsMap[selectedShop.id] || s.items) : [];
  const categories = Array.from(new Set(shopItems.map((it) => String(it.category || "Grocery").trim()).filter(Boolean)));
  const filteredItems = shopItems.filter((it) => {
    const okQ = !q || String(it.name || "").toLowerCase().includes(q) || String(it.description || "").toLowerCase().includes(q);
    const okC = s.categoryFilter === "all" || String(it.category || "Grocery").toLowerCase() === s.categoryFilter.toLowerCase();
    return okQ && okC;
  });

  const cartRows = shopItems.filter((it) => Number(s.cart[it.id] || 0) > 0);
  const itemsTotal = cartRows.reduce((sum, it) => sum + Number(it.price || 0) * Number(s.cart[it.id] || 0), 0);
  const distKm = selectedShop && refLat != null && refLng != null && selectedShop.shop_lat && selectedShop.shop_lng
    ? hKm(refLat, refLng, selectedShop.shop_lat, selectedShop.shop_lng)
    : 1.5;
  const custDelivFee = cartRows.length > 0 ? calcKiranaDeliveryFee(distKm) : 0;
  const grandTotal = itemsTotal + custDelivFee;
  const addrDisplay = s.dropAddr || pickup?.address || "";
  const upiUri = selectedShop?.upi_id
    ? `upi://pay?pa=${encodeURIComponent(selectedShop.upi_id)}&pn=${encodeURIComponent(selectedShop.shop_name || "Kirana")}&am=${grandTotal.toFixed(2)}&cu=INR&tn=CRWO+Kirana`
    : "";
  const upiManualUri = selectedShop?.upi_id
    ? `upi://pay?pa=${encodeURIComponent(selectedShop.upi_id)}&pn=${encodeURIComponent(selectedShop.shop_name || "Kirana")}&cu=INR`
    : "";
  const qrUrl = upiUri ? `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(upiUri)}` : "";

  const ratingMap: Record<string, { sum: number; cnt: number }> = {};
  s.orders.forEach((o) => {
    if (o.customer_rating && o.merchant_id) {
      if (!ratingMap[o.merchant_id]) ratingMap[o.merchant_id] = { sum: 0, cnt: 0 };
      ratingMap[o.merchant_id].sum += Number(o.customer_rating);
      ratingMap[o.merchant_id].cnt += 1;
    }
  });

  // Compact single-row search bar matching CRWO Food Tab EXACTLY (GPS + Search + City + History!)
  const topSearchRow = `
    <div class="flex items-center gap-1 flex-nowrap">
      <button id="apk-gps" type="button" title="Nearby Kirana stores" class="shrink-0 rounded-xl border border-red-500/40 bg-red-600/15 px-2 py-2 text-[11px] font-bold text-red-300">📍</button>
      <input id="apk-search" value="${esc(s.searchQ)}" placeholder="Search Kirana..." class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-[11px] text-white placeholder-slate-400"/>
      <select id="apk-city" class="shrink-0 max-w-[96px] rounded-xl border border-red-500/40 bg-slate-900 px-1.5 py-2 text-[10px] font-bold text-red-300">
        <option value="all"${s.cityFilter === "all" ? " selected" : ""}>All Cities</option>
        ${cities.map((c) => `<option value="${esc(c)}"${s.cityFilter.toLowerCase() === c.toLowerCase() ? " selected" : ""}>${esc(c)}</option>`).join("")}
      </select>
      <button id="apk-hist-btn" type="button" title="Kirana Order History" class="relative shrink-0 rounded-xl border px-2 py-2 text-[10px] font-black ${
        s.viewMode === "history"
          ? "border-red-500 bg-red-600 text-white"
          : "border-red-500/45 bg-red-600/15 text-red-300"
      }">🕒${activeOrders.length > 0 ? `<span class="ml-0.5 inline-block rounded-full bg-emerald-500 px-1 text-[8px] font-black text-slate-950">${activeOrders.length}</span>` : ""}</button>
    </div>`;

  // History View
  if (s.viewMode === "history") {
    const steps = ["Received", "Packed", "Ready", "Way", "Drop", "Done"];
    const stepIdxMap: Record<string, number> = {
      placed: 0, received: 0, merchant_accepted: 0, preparing: 1, ready: 2, ready_for_pickup: 2,
      assigned: 2, rider_assigned: 2, picked_up: 3, out_for_delivery: 3, reached_drop: 4, delivered: 5, completed: 5,
    };
    return `
      <div class="mx-auto w-full max-w-xl px-3 py-3 pb-24 space-y-3">
        ${topSearchRow}
        <div class="flex items-center justify-between">
          <span class="text-xs font-black uppercase tracking-wider text-red-400">🕒 Kirana Order History (${s.orders.length})</span>
          <button id="apk-back-stores" type="button" class="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-black text-white">← Stores</button>
        </div>
        ${
          s.orders.length === 0
            ? `<div class="rounded-3xl border border-dashed border-red-500/30 bg-slate-900 p-8 text-center text-xs text-slate-400">No Kirana orders yet. Order fresh groceries from nearby stores!</div>`
            : s.orders
                .map((o) => {
                  const sh = s.shopMap[o.merchant_id];
                  const rr = s.riderMap[o.rider_id];
                  const isCanc = o.status === "cancelled";
                  const isDone = o.status === "delivered" || o.status === "completed";
                  const sIdx = stepIdxMap[o.status] ?? 0;
                  const canCancel = ["placed", "received", "merchant_accepted", "preparing"].includes(o.status);
                  const dtStr = new Date(o.delivered_at || o.created_at).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
                  return `
                    <div class="rounded-3xl border ${isCanc ? "border-red-500/40" : isDone ? "border-emerald-500/35" : "border-red-500/45"} bg-slate-900 p-4 text-xs space-y-2.5 shadow-lg">
                      <div class="flex items-center justify-between gap-2">
                        <div>
                          <span class="font-mono font-black text-red-400">${esc(kiranaOrderCode(o))}</span>
                          <p class="text-[10px] text-slate-400">${esc(sh?.shop_name || "Kirana Store")} · ${esc(dtStr)}</p>
                        </div>
                        <span class="rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase ${
                          isCanc ? "bg-red-500/20 text-red-300" : isDone ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"
                        }">${esc(String(o.status).replace(/_/g, " "))}</span>
                      </div>
                      <p class="font-semibold text-white">${(Array.isArray(o.items_json) ? o.items_json : []).map((i: any) => `${esc(i.name)} ×${esc(i.qty)}`).join(", ")}</p>
                      ${
                        isCanc
                          ? `<p class="rounded-xl bg-red-950/40 px-3 py-1.5 text-[11px] font-bold text-red-300">Cancelled: ${esc(o.cancel_reason || "By store / customer")}</p>`
                          : `<div class="grid grid-cols-6 gap-1 text-center text-[9px] font-bold">${steps.map((st, idx) => `<div class="rounded-lg py-1 ${idx <= sIdx ? "bg-red-600/35 text-red-200" : "bg-slate-950 text-slate-500"}">${st}</div>`).join("")}</div>`
                      }
                      <div class="grid grid-cols-3 gap-1.5 text-center font-mono text-[10px]">
                        <div class="rounded-xl bg-slate-950 p-2"><p class="text-slate-400">PICKUP</p><p class="text-sm font-black text-amber-300">${esc(o.pickup_otp || "----")}</p></div>
                        <div class="rounded-xl bg-slate-950 p-2"><p class="text-slate-400">DROP</p><p class="text-sm font-black text-emerald-400">${esc(o.drop_otp || "----")}</p></div>
                        <div class="rounded-xl bg-slate-950 p-2"><p class="text-slate-400">RETURN</p><p class="text-sm font-black text-red-400">${esc(o.return_otp || "----")}</p></div>
                      </div>
                      ${
                        rr
                          ? `<div class="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-slate-950 p-2.5">
                              <div class="flex items-center gap-2.5 min-w-0">
                                ${rr.avatar_url ? `<img src="${esc(rr.avatar_url)}" class="h-10 w-10 shrink-0 rounded-xl object-cover"/>` : `<div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 font-black text-emerald-300">R</div>`}
                                <div class="min-w-0"><p class="truncate font-black text-white">${esc(rr.full_name)}</p><p class="text-[10px] text-slate-400">${esc(rr.vehicle_type || "bike")} · ${esc(rr.vehicle_number || "")}</p></div>
                              </div>
                              ${rr.phone && !isDone ? `<a href="tel:${esc(rr.phone)}" class="shrink-0 rounded-xl bg-emerald-500 px-3 py-1.5 text-[11px] font-black text-slate-950">📞 Call</a>` : ""}
                            </div>`
                          : ""
                      }
                      <div class="flex items-center justify-between border-t border-slate-800 pt-2">
                        <span class="text-slate-300">Items ₹${Number(o.items_total || 0).toFixed(0)} + Deliv ₹${Number(o.customer_delivery_fee || o.delivery_fee || 0).toFixed(0)} · ${esc(o.payment_mode === "online_paid" ? "ONLINE" : "COD")}</span>
                        <b class="font-mono text-sm text-emerald-400">₹${Number(o.total_amount || 0).toFixed(0)}</b>
                      </div>
                      ${
                        isDone && !o.customer_rating
                          ? `<div class="flex items-center justify-between rounded-xl border border-red-500/30 bg-red-950/20 px-3 py-2"><span>Rate Store &amp; Delivery:</span><div class="flex gap-1">${[1, 2, 3, 4, 5].map((st) => `<button type="button" data-apkrate="${esc(o.id)}" data-stars="${st}" class="rounded-lg bg-red-600/25 px-2 py-1 font-black text-red-300">${st}★</button>`).join("")}</div></div>`
                          : o.customer_rating
                          ? `<p class="text-[11px] font-bold text-amber-300">Your Rating: ${esc(o.customer_rating)} ★</p>`
                          : ""
                      }
                      <div class="flex gap-2">
                        ${canCancel ? `<button type="button" data-apkcanc="${esc(o.id)}" class="flex-1 rounded-xl border border-red-500/40 bg-red-950/35 py-2 font-bold text-red-300">Cancel Order</button>` : ""}
                        ${isDone ? `<button type="button" data-apkreorder="${esc(o.id)}" class="flex-1 rounded-xl bg-red-600 py-2 font-black text-white">↻ Reorder</button>` : ""}
                      </div>
                    </div>`;
                })
                .join("")
        }
      </div>`;
  }

  // Big Full-Width Hero Store Cards (EXACT mirror of CRWO Food Tab!)
  if (!selectedShop) {
    return `
      <div class="mx-auto w-full max-w-xl px-3 py-3 pb-24 space-y-3">
        ${topSearchRow}
        <div class="flex items-center justify-between px-1">
          <span class="text-[11px] font-black uppercase tracking-wider text-red-400">🛒 Kirana Stores (${visibleShops.length})</span>
          <span class="text-[10px] font-bold text-slate-400">≤ ${s.settings.max_radius_km} km · Customer pays delivery</span>
        </div>
        ${
          visibleShops.length === 0
            ? `<div class="rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">${s.loaded ? "No online Kirana stores found for this filter." : "Loading Kirana stores..."}</div>`
            : visibleShops
                .map((m) => {
                  const cnt = (shopItemsMap[m.id] || []).length;
                  const distR = refLat != null && refLng != null && m.shop_lat && m.shop_lng ? hKm(refLat, refLng, m.shop_lat, m.shop_lng) : null;
                  const openNow = isShopOpen(m);
                  const rat = ratingMap[m.id];
                  const avgRat = rat ? (rat.sum / rat.cnt).toFixed(1) : "";
                  const delivFee = calcKiranaDeliveryFee(distR ?? 1.5);
                  return `<button type="button" data-apkshop="${esc(m.id)}" class="w-full overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 text-left shadow-lg transition active:scale-[0.99] hover:border-red-500/50">
                    <div class="relative">
                      ${
                        m.shop_image_url
                          ? `<img src="${esc(m.shop_image_url)}" alt="${esc(m.shop_name)}" class="h-48 w-full object-cover"/>`
                          : `<div class="flex h-44 w-full items-center justify-center bg-gradient-to-br from-red-950/60 via-slate-900 to-slate-950 text-6xl">🛒</div>`
                      }
                      <span class="absolute left-3 top-3 rounded-full px-2.5 py-0.5 text-[10px] font-black shadow ${openNow ? "bg-emerald-500 text-slate-950" : "bg-red-600 text-white"}">${openNow ? "● OPEN" : "● CLOSED"}</span>
                      ${avgRat ? `<span class="absolute right-3 top-3 rounded-full bg-slate-950/90 px-2.5 py-0.5 text-[10px] font-black text-amber-300 border border-amber-400/40">★ ${avgRat}</span>` : ""}
                      <span class="absolute bottom-2.5 left-3 rounded-full bg-slate-950/90 px-2.5 py-0.5 text-[10px] font-black text-red-300 border border-red-500/40">Deliv ₹${delivFee}</span>
                    </div>
                    <div class="flex items-center justify-between gap-3 p-4">
                      <div class="min-w-0 flex-1 space-y-1">
                        <p class="truncate text-base font-black text-white">${esc(m.shop_name)}</p>
                        <p class="truncate text-xs font-semibold text-emerald-400">${esc(m.city_village || "")}${distR != null ? ` · ${distR} km` : ""}${m.open_time && m.close_time ? ` · ${esc(m.open_time)}–${esc(m.close_time)}` : ""}</p>
                      </div>
                      <div class="shrink-0 text-right space-y-1">
                        <span class="inline-block rounded-full bg-red-600/20 px-2.5 py-1 text-[10px] font-black text-red-300">${cnt} ${cnt === 1 ? "Item" : "Items"}</span>
                        <p class="text-[11px] font-black text-emerald-400">View Store →</p>
                      </div>
                    </div>
                    ${q ? (() => {
                      const hits = (shopItemsMap[m.id] || []).filter((it) => String(it.name || "").toLowerCase().includes(q) || String(it.category || "").toLowerCase().includes(q)).slice(0, 4);
                      return hits.length > 0 ? `<div class="flex flex-wrap gap-1.5 px-4 pb-3.5">${hits.map((it) => `<span class="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">✓ ${esc(it.name)} · ₹${esc(it.price)}</span>`).join("")}</div>` : "";
                    })() : ""}
                  </button>`;
                })
                .join("")
        }
      </div>`;
  }

  // Inside Store View (Big Hero Cover Banner + Rich Product Cards + Checkout!)
  return `
    <div class="mx-auto w-full max-w-xl px-3 py-3 pb-28 space-y-3">
      ${topSearchRow}
      <div class="flex items-center justify-between gap-2">
        <button id="apk-allshops" type="button" class="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-black text-white">← All Stores</button>
        <span class="text-[11px] font-bold text-red-300">${filteredItems.length} ${filteredItems.length === 1 ? "Item" : "Items"}</span>
      </div>
      <div class="overflow-hidden rounded-3xl border border-red-500/45 bg-slate-900 shadow-lg">
        ${
          selectedShop.shop_image_url
            ? `<img src="${esc(selectedShop.shop_image_url)}" alt="${esc(selectedShop.shop_name)}" class="h-48 w-full object-cover"/>`
            : `<div class="flex h-40 w-full items-center justify-center bg-gradient-to-br from-red-950/60 via-slate-900 to-slate-950 text-5xl">🛒</div>`
        }
        <div class="flex items-center justify-between gap-2 p-3.5">
          <div class="min-w-0 space-y-0.5">
            <p class="truncate text-base font-black text-white">${esc(selectedShop.shop_name)}</p>
            <p class="truncate text-xs font-semibold text-emerald-400">● ${selectedShop.is_online ? "Online" : "Offline"} · ${esc(selectedShop.city_village || "")} · ${distKm} km · Deliv ₹${calcKiranaDeliveryFee(distKm)}</p>
          </div>
          ${selectedShop.phone ? `<a href="tel:${esc(selectedShop.phone)}" class="shrink-0 rounded-xl bg-red-600 px-3 py-2 text-[11px] font-black text-white">📞 Call</a>` : ""}
        </div>
      </div>

      ${
        categories.length > 0
          ? `<div class="flex gap-1.5 overflow-x-auto pb-1">
              ${["all", ...categories].map((cat) => `<button type="button" data-apkcat="${esc(cat)}" class="shrink-0 rounded-full px-3 py-1.5 text-[11px] font-black ${s.categoryFilter.toLowerCase() === cat.toLowerCase() ? "bg-red-600 text-white" : "border border-slate-700 bg-slate-900 text-slate-300"}">${cat === "all" ? "All Items" : esc(cat)}</button>`).join("")}
            </div>`
          : ""
      }

      <div class="space-y-2.5">
        ${
          filteredItems.length === 0
            ? `<div class="rounded-3xl border border-slate-800 bg-slate-900 p-8 text-center text-xs text-slate-400">No Kirana items match this filter.</div>`
            : filteredItems
                .map((it) => {
                  const qn = Number(s.cart[it.id] || 0);
                  const minQ = Math.max(1, Number(it.min_qty || 1));
                  const oos = Boolean(it.is_out_of_stock);
                  return `
                    <div class="surface-card rounded-3xl border ${oos ? "border-red-500/30 opacity-75" : "border-slate-800"} bg-slate-900 p-3.5 space-y-2">
                      <div class="flex gap-3">
                        <div class="min-w-0 flex-1 space-y-1">
                          <div class="flex flex-wrap items-center gap-1.5">
                            ${it.category ? `<span class="rounded-full bg-red-600/20 px-2 py-0.5 text-[9px] font-black text-red-300">${esc(it.category)}</span>` : ""}
                            ${oos ? `<span class="rounded-full bg-red-500/20 px-2 py-0.5 text-[9px] font-black text-red-300">SOLD OUT</span>` : ""}
                          </div>
                          <p class="text-sm font-black text-white">${esc(it.name)}</p>
                          ${it.description ? `<p class="line-clamp-2 text-[10px] text-slate-400">${esc(it.description)}</p>` : ""}
                          <p class="text-[10px] text-slate-400">${esc(it.unit || "1 pc")} · Min Qty: ${minQ}</p>
                        </div>
                        ${it.image_url ? `<img src="${esc(it.image_url)}" class="h-20 w-20 shrink-0 rounded-2xl object-cover ${oos ? "grayscale" : ""}"/>` : `<div class="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-slate-800 text-2xl">🛍️</div>`}
                      </div>
                      <div class="flex items-center justify-between pt-1">
                        <span class="font-mono text-base font-black text-emerald-400">₹${esc(it.price)}</span>
                        ${
                          oos
                            ? `<span class="rounded-xl border border-red-500/35 bg-red-950/40 px-3 py-1.5 text-[10px] font-black text-red-300">Out of Stock</span>`
                            : qn > 0
                            ? `<div class="flex items-center gap-2 rounded-xl border border-red-500 bg-red-600/20 px-2.5 py-1 text-xs font-black text-red-200"><button type="button" data-apkdec="${esc(it.id)}" data-kmin="${minQ}">−</button><span>${qn}</span><button type="button" data-apkinc="${esc(it.id)}">+</button></div>`
                            : `<button type="button" data-apkadd="${esc(it.id)}" data-kmin="${minQ}" class="rounded-xl bg-red-600 px-4 py-1.5 text-xs font-black text-white">ADD +</button>`
                        }
                      </div>
                    </div>`;
                })
                .join("")
        }
      </div>

      ${
        cartRows.length > 0
          ? `<div class="rounded-3xl border-2 border-red-500/55 bg-slate-950 p-4 space-y-3 text-xs shadow-2xl">
              <div class="space-y-1">
                <div class="flex justify-between text-slate-300"><span>Items (${cartRows.length})</span><b class="text-white">₹${itemsTotal.toFixed(0)}</b></div>
                <div class="flex justify-between text-amber-300"><span>Delivery Fee (Customer Pays · ${distKm} km)</span><b>₹${custDelivFee.toFixed(0)}</b></div>
                <div class="flex justify-between border-t border-slate-800 pt-2 text-sm font-black text-white"><span>Grand Total</span><span class="font-mono text-emerald-400">₹${grandTotal.toFixed(0)}</span></div>
              </div>
              <div class="space-y-1.5">
                <div class="flex items-center justify-between">
                  <label class="text-[10px] font-bold uppercase text-slate-400">Delivery Address *</label>
                  ${s.savedAddresses.length > 0 ? `<button type="button" id="apk-savedaddr-btn" class="text-[10px] font-black text-red-300">📍 Saved Addresses (${s.savedAddresses.length})</button>` : ""}
                </div>
                <input id="apk-addr" value="${esc(addrDisplay)}" placeholder="Full delivery address *" class="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-white"/>
                <input id="apk-note" value="${esc(s.note)}" placeholder="Delivery instruction (optional)" class="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-[11px] text-white"/>
              </div>
              ${s.addrPickerOpen ? `<div class="space-y-1.5 rounded-2xl border border-red-500/40 bg-slate-900 p-2.5">${s.savedAddresses.map((a) => `<button type="button" data-apkpicksa="${esc(a.id)}" class="block w-full rounded-xl bg-slate-950 p-2 text-left text-[11px]"><b class="text-red-300">${esc(a.location_type || a.label || "Saved")} · ${esc(a.title_tag || a.recipient_name || "")}</b><br/><span class="text-slate-300">${esc(a.full_address)}</span></button>`).join("")}</div>` : ""}
              <div class="grid grid-cols-2 gap-2">
                <button type="button" data-apkpm="cod" class="rounded-xl py-2.5 font-black ${s.payMode === "cod" ? "bg-red-600 text-white" : "border border-slate-700 text-slate-300"}">Cash on Delivery</button>
                <button type="button" data-apkpm="online_paid" class="rounded-xl py-2.5 font-black ${s.payMode === "online_paid" ? "bg-emerald-500 text-slate-950" : "border border-slate-700 text-slate-300"}">Pay Online (UPI)</button>
              </div>
              ${
                s.payMode === "online_paid" && selectedShop.upi_id
                  ? `<div class="rounded-2xl border border-emerald-500/40 bg-emerald-950/25 p-3 text-center space-y-2">
                      ${qrUrl ? `<div class="mx-auto inline-block rounded-2xl bg-white p-2"><img src="${qrUrl}" class="h-36 w-36"/></div>` : ""}
                      <p class="text-[11px] text-emerald-300">Pay ₹${grandTotal.toFixed(0)} to <b class="font-mono text-white">${esc(selectedShop.upi_id)}</b></p>
                      <div class="grid grid-cols-2 gap-2">
                        <button type="button" id="apk-copyupi" class="rounded-lg border border-emerald-500/40 py-2 text-[10px] font-bold text-emerald-300">Copy UPI ID</button>
                        <a href="${upiManualUri}" class="rounded-lg bg-sky-500/20 border border-sky-500/40 py-2 text-[10px] font-bold text-sky-300">Enter Amt in UPI</a>
                      </div>
                      <input id="apk-utr" value="${esc(s.utr)}" placeholder="Enter 12-digit UTR Number *" class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-white"/>
                      <label class="flex cursor-pointer items-center justify-between rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-[11px]">
                        <span class="truncate ${s.proofFile ? "font-bold text-emerald-300" : "text-slate-400"}">${s.proofFile ? `✓ ${esc(s.proofFile.name)}` : "Upload Payment Screenshot (Optional)"}</span>
                        <span class="rounded bg-emerald-500 px-2 py-0.5 text-[10px] font-black text-slate-950">Browse</span>
                        <input id="apk-proof" type="file" accept="image/*" class="hidden"/>
                      </label>
                    </div>`
                  : ""
              }
              <button id="apk-place" type="button" ${s.placing ? "disabled" : ""} class="w-full rounded-2xl bg-red-600 py-3.5 text-sm font-black text-white shadow-lg disabled:opacity-50">${s.placing ? "Placing Order..." : `Place Kirana Order · ₹${grandTotal.toFixed(0)}`}</button>
            </div>`
          : ""
      }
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
  const srch = document.getElementById("apk-search") as HTMLInputElement | null;
  if (srch) {
    srch.oninput = () => {
      const pos = srch.selectionStart || srch.value.length;
      s.searchQ = srch.value;
      render();
      const n = document.getElementById("apk-search") as HTMLInputElement | null;
      if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch {} }
    };
  }
  document.getElementById("apk-gps")?.addEventListener("click", () => {
    s.cityFilter = "all";
    toast("Refreshing nearby Kirana stores...");
    void refreshCustomerKirana(sb, profile.id).then(render);
  });
  document.getElementById("apk-city")?.addEventListener("change", (e) => {
    s.cityFilter = (e.target as HTMLSelectElement).value;
    s.selectedShopId = "";
    render();
  });
  document.getElementById("apk-hist-btn")?.addEventListener("click", () => {
    s.viewMode = s.viewMode === "history" ? "store" : "history";
    render();
    if (s.viewMode === "history") void refreshCustomerKirana(sb, profile.id).then(render);
  });
  document.getElementById("apk-back-stores")?.addEventListener("click", () => { s.viewMode = "store"; render(); });
  document.getElementById("apk-allshops")?.addEventListener("click", () => { s.selectedShopId = ""; s.categoryFilter = "all"; s.cart = {}; render(); });
  document.querySelectorAll<HTMLElement>("[data-apkshop]").forEach((b) => {
    b.onclick = async () => {
      s.selectedShopId = b.dataset.apkshop || "";
      s.categoryFilter = "all";
      s.searchQ = "";
      s.cart = {};
      s.items = s.allItems.filter((it: any) => it.merchant_id === s.selectedShopId);
      render();
      await refreshCustomerKirana(sb, profile.id);
      render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-apkcat]").forEach((b) => { b.onclick = () => { s.categoryFilter = b.dataset.apkcat || "all"; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-apkadd]").forEach((b) => { b.onclick = () => { s.cart[b.dataset.apkadd || ""] = Number(b.dataset.kmin || 1); render(); }; });
  document.querySelectorAll<HTMLElement>("[data-apkinc]").forEach((b) => { b.onclick = () => { const id = b.dataset.apkinc || ""; s.cart[id] = Number(s.cart[id] || 0) + 1; render(); }; });
  document.querySelectorAll<HTMLElement>("[data-apkdec]").forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.apkdec || "";
      const minQ = Number(b.dataset.kmin || 1);
      const nxt = Number(s.cart[id] || 0) - 1;
      s.cart[id] = nxt < minQ ? 0 : nxt;
      render();
    };
  });
  document.getElementById("apk-savedaddr-btn")?.addEventListener("click", () => { s.addrPickerOpen = !s.addrPickerOpen; render(); });
  document.querySelectorAll<HTMLElement>("[data-apkpicksa]").forEach((b) => {
    b.onclick = () => {
      const sa = s.savedAddresses.find((x) => x.id === b.dataset.apkpicksa);
      if (sa) {
        s.dropAddr = sa.full_address || "";
        s.dropLat = sa.lat != null ? Number(sa.lat) : null;
        s.dropLng = sa.lng != null ? Number(sa.lng) : null;
        s.addrPickerOpen = false;
        render();
      }
    };
  });
  document.getElementById("apk-addr")?.addEventListener("input", (e) => { s.dropAddr = (e.target as HTMLInputElement).value; });
  document.getElementById("apk-note")?.addEventListener("input", (e) => { s.note = (e.target as HTMLInputElement).value; });
  document.getElementById("apk-utr")?.addEventListener("input", (e) => { s.utr = (e.target as HTMLInputElement).value; });
  document.getElementById("apk-proof")?.addEventListener("change", (e) => { s.proofFile = (e.target as HTMLInputElement).files?.[0] || null; render(); });
  document.querySelectorAll<HTMLElement>("[data-apkpm]").forEach((b) => { b.onclick = () => { s.payMode = b.dataset.apkpm as any; render(); }; });
  document.getElementById("apk-copyupi")?.addEventListener("click", () => {
    const sh = s.shops.find((x) => x.id === s.selectedShopId);
    if (sh?.upi_id) { void navigator.clipboard.writeText(sh.upi_id); toast(`UPI copied: ${sh.upi_id}`); }
  });
  document.getElementById("apk-place")?.addEventListener("click", async () => {
    if (s.placing) return;
    const sh = s.shops.find((x) => x.id === s.selectedShopId);
    if (!sh) return;
    const liveEx = s.orders.find((o) => ["placed", "received", "merchant_accepted", "preparing", "ready", "assigned", "rider_assigned", "picked_up", "out_for_delivery", "reached_drop"].includes(o.status));
    if (liveEx) {
      toast("You already have an active Kirana order. Complete or cancel it first.");
      s.viewMode = "history"; render(); return;
    }
    const addr = (s.dropAddr || pickup?.address || "").trim();
    if (!addr) { toast("Please enter delivery address."); return; }
    if (s.payMode === "online_paid" && !s.utr.trim()) { toast("Enter 12-digit UTR number."); return; }
    const shopItems = s.allItems.filter((it) => it.merchant_id === sh.id);
    const cartRows = shopItems.filter((it) => Number(s.cart[it.id] || 0) > 0);
    if (cartRows.length === 0) return;
    s.placing = true; render();
    try {
      let payment_proof_path: string | null = null;
      if (s.payMode === "online_paid" && s.proofFile) {
        const sp = `${profile.id}/kirana-${Date.now()}.jpg`;
        const up = await sb.storage.from("payment-proofs").upload(sp, s.proofFile, { upsert: true });
        if (!up.error) payment_proof_path = sp;
      }
      const pLat = s.dropLat ?? pickup?.lat ?? null;
      const pLng = s.dropLng ?? pickup?.lng ?? null;
      const dKm = pLat != null && pLng != null && sh.shop_lat && sh.shop_lng ? hKm(pLat, pLng, sh.shop_lat, sh.shop_lng) : 1.5;
      const itemsTotal = cartRows.reduce((sum, it) => sum + Number(it.price || 0) * Number(s.cart[it.id]), 0);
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
        delivery_note: s.note.trim() || null,
        pickup_otp: String(Math.floor(1000 + Math.random() * 9000)),
        drop_otp: String(Math.floor(1000 + Math.random() * 9000)),
        payment_mode: s.payMode,
        payment_utr: s.payMode === "online_paid" ? s.utr.trim() : null,
        payment_proof_path,
        status: "received",
      });
      if (ins.error) { toast(ins.error.message); return; }
      s.cart = {}; s.utr = ""; s.note = ""; s.proofFile = null; s.viewMode = "history";
      toast("Kirana order placed! 🛒");
      await refreshCustomerKirana(sb, profile.id);
    } finally {
      s.placing = false; render();
    }
  });
  document.querySelectorAll<HTMLElement>("[data-apkcanc]").forEach((b) => {
    b.onclick = async () => {
      const r = await sb.rpc("customer_cancel_grocery_order", { p_order_id: b.dataset.apkcanc || "", p_reason: "Cancelled by customer" });
      if (r.error || (r.data && !r.data.ok)) { toast(r.error?.message || r.data?.error || "Cannot cancel."); return; }
      toast("Kirana order cancelled.");
      await refreshCustomerKirana(sb, profile.id); render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-apkrate]").forEach((b) => {
    b.onclick = async () => {
      await sb.from("commerce_orders").update({ customer_rating: Number(b.dataset.stars || 5) }).eq("id", b.dataset.apkrate || "");
      toast("Thanks for rating! ★");
      await refreshCustomerKirana(sb, profile.id); render();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-apkreorder]").forEach((b) => {
    b.onclick = () => {
      const o = s.orders.find((x) => x.id === b.dataset.apkreorder);
      if (!o) return;
      s.selectedShopId = o.merchant_id;
      s.cart = {};
      (Array.isArray(o.items_json) ? o.items_json : []).forEach((it: any) => { if (it.id) s.cart[it.id] = Number(it.qty || 1); });
      s.viewMode = "store";
      toast("Items added to cart from previous order!");
      render();
    };
  });
}
