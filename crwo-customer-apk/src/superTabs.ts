import type { SupabaseClient } from "@supabase/supabase-js";

export type ParcelVeh = "bike" | "auto" | "van" | "truck" | "hyva" | "container";

const PARCEL_RATES: Record<ParcelVeh, { label: string; emoji: string; base: number; perKm: number }> = {
  bike: { label: "Bike", emoji: "🏍️", base: 20, perKm: 7 },
  auto: { label: "Auto", emoji: "🛺", base: 35, perKm: 12 },
  van: { label: "Van", emoji: "🚐", base: 120, perKm: 20 },
  truck: { label: "Truck", emoji: "🚚", base: 350, perKm: 35 },
  hyva: { label: "Hyva", emoji: "🚛", base: 600, perKm: 55 },
  container: { label: "Container", emoji: "📦", base: 900, perKm: 75 },
};

export interface SuperState {
  parcelDrop: { address: string; lat: number; lng: number } | null;
  parcelDropQ: string;
  parcelSuggs: { label: string; lat: number; lng: number }[];
  parcelPickPhone: string;
  parcelDropPhone: string;
  parcelGoods: string;
  parcelWeight: string;
  parcelVeh: ParcelVeh;
  parcels: any[];
  shops: any[];
  selectedShop: any | null;
  shopItems: any[];
  cart: Record<string, { item: any; qty: number }>;
  commerceOrders: any[];
}

export const superState: SuperState = {
  parcelDrop: null,
  parcelDropQ: "",
  parcelSuggs: [],
  parcelPickPhone: "",
  parcelDropPhone: "",
  parcelGoods: "",
  parcelWeight: "2",
  parcelVeh: "bike",
  parcels: [],
  shops: [],
  selectedShop: null,
  shopItems: [],
  cart: {},
  commerceOrders: [],
};

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function distKm(a1: number, o1: number, a2: number, o2: number): number {
  const R = Math.PI / 180;
  const v = Math.sin(a1 * R) * Math.sin(a2 * R) + Math.cos(a1 * R) * Math.cos(a2 * R) * Math.cos((o2 - o1) * R);
  return Number((6371 * Math.acos(Math.min(1, Math.max(-1, v))) * 1.3).toFixed(2));
}

export async function loadSuperData(sb: SupabaseClient, tab: "parcel" | "food" | "grocery", profile: any, pickup: any) {
  if (tab === "parcel") {
    const { data } = await sb
      .from("parcel_orders")
      .select("*")
      .eq("customer_id", profile.id)
      .order("created_at", { ascending: false })
      .limit(20);
    superState.parcels = data || [];
  } else {
    const [{ data: ms }, { data: os }] = await Promise.all([
      sb.from("merchants").select("*").eq("service_type", tab).eq("is_approved", true).eq("is_online", true),
      sb.from("commerce_orders").select("*").eq("customer_id", profile.id).eq("order_type", tab).order("created_at", { ascending: false }).limit(25),
    ]);
    superState.shops = (ms || []).sort((a: any, b: any) =>
      pickup ? distKm(pickup.lat, pickup.lng, a.shop_lat, a.shop_lng) - distKm(pickup.lat, pickup.lng, b.shop_lat, b.shop_lng) : 0
    );
    superState.commerceOrders = os || [];
  }
}

export function renderSuperTab(tab: "parcel" | "food" | "grocery", profile: any, pickup: any): string {
  if (tab === "parcel") {
    const km = pickup && superState.parcelDrop ? distKm(pickup.lat, pickup.lng, superState.parcelDrop.lat, superState.parcelDrop.lng) : 0;
    const rate = PARCEL_RATES[superState.parcelVeh];
    const fare = pickup && superState.parcelDrop ? Math.round(rate.base + km * rate.perKm + (Number(superState.parcelWeight) || 1) * 2) : 0;

    return `
      <div class="mx-auto w-full max-w-xl px-3 py-4 space-y-4">
        <form id="parcel-form" class="surface-card rounded-3xl border border-emerald-500/25 bg-slate-900 p-4 space-y-3 text-xs">
          <h2 class="text-base font-black text-white">📦 Book Parcel / Freight</h2>
          <p class="text-[11px] text-slate-400">Pickup: <b class="text-white">${esc(pickup?.address || "Detecting GPS...")}</b></p>
          <input id="inp-pdrop" value="${esc(superState.parcelDropQ)}" required placeholder="Search Drop address..." class="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"/>
          <div id="pdrop-res" class="space-y-1">${superState.parcelSuggs.map((s, i) => `<button type="button" data-psugg="${i}" class="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-left text-xs text-slate-200">${esc(s.label)}</button>`).join("")}</div>
          <div class="grid grid-cols-2 gap-2">
            <input name="pickup_phone" value="${esc(superState.parcelPickPhone || profile.phone || "")}" required placeholder="Pickup Phone *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
            <input name="drop_phone" value="${esc(superState.parcelDropPhone)}" required placeholder="Drop Phone *" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
          </div>
          <div class="grid grid-cols-3 gap-2">
            <input name="goods" value="${esc(superState.parcelGoods)}" required placeholder="Goods description *" class="col-span-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
            <input name="weight" type="number" min="1" value="${esc(superState.parcelWeight)}" required placeholder="Weight kg" class="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"/>
          </div>
          <div class="grid grid-cols-3 gap-1.5">
            ${(Object.keys(PARCEL_RATES) as ParcelVeh[])
              .map(
                (v) =>
                  `<button type="button" data-pveh="${v}" class="rounded-xl border p-2 text-center ${
                    superState.parcelVeh === v ? "border-emerald-400 bg-emerald-500/20 text-emerald-300" : "border-slate-800 bg-slate-950 text-slate-400"
                  }"><div>${PARCEL_RATES[v].emoji}</div><div class="text-[10px] font-bold">${PARCEL_RATES[v].label}</div></button>`
              )
              .join("")}
          </div>
          <button type="submit" ${!pickup || !superState.parcelDrop ? "disabled" : ""} class="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950 disabled:opacity-50">
            ${fare > 0 ? `Book ${rate.label} Parcel • ₹${fare} (${km} km)` : "Select Drop Location"}
          </button>
        </form>
        <div class="space-y-2.5">
          ${superState.parcels
            .map(
              (po) => `
              <div class="surface-card rounded-2xl border border-slate-800 bg-slate-900 p-3.5 text-xs space-y-1.5">
                <div class="flex justify-between"><span class="font-bold uppercase text-emerald-400">${esc(po.vehicle_type)} • ${esc(po.status)}</span><span class="font-black text-white">₹${esc(po.fare_amount)}</span></div>
                <p class="text-slate-300">${esc(po.goods_description)} (${esc(po.weight_kg)} kg)</p>
                <div class="grid grid-cols-2 gap-2 pt-1">
                  <div class="rounded-xl border border-emerald-500/30 bg-emerald-950/30 p-2 text-center"><span class="block text-[9px] text-emerald-300">Pickup OTP</span><span class="font-mono text-sm font-black text-emerald-400">${esc(po.pickup_otp)}</span></div>
                  <div class="rounded-xl border border-amber-500/30 bg-amber-950/30 p-2 text-center"><span class="block text-[9px] text-amber-300">Drop OTP</span><span class="font-mono text-sm font-black text-amber-400">${esc(po.drop_otp)}</span></div>
                </div>
              </div>`
            )
            .join("")}
        </div>
      </div>
    `;
  }

  // FOOD / GROCERY SEPARATE TAB
  const cartArr = Object.values(superState.cart);
  const cartQty = cartArr.reduce((s, x) => s + x.qty, 0);
  const cartTotal = cartArr.reduce((s, x) => s + x.qty * Number(x.item.price), 0);

  if (superState.selectedShop) {
    const s = superState.selectedShop;
    return `
      <div class="mx-auto w-full max-w-xl px-3 py-4 space-y-3 pb-24">
        <div class="surface-card rounded-2xl border border-emerald-500/25 bg-slate-900 p-4 flex items-center justify-between">
          <div><h2 class="text-base font-black text-white">${esc(s.shop_name)}</h2><p class="text-xs text-slate-400">${esc(s.city_village)} • Open Now</p></div>
          <button id="btn-back-shops" type="button" class="rounded-xl border border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-300">All Shops</button>
        </div>
        <div class="space-y-2">
          ${superState.shopItems
            .map((it) => {
              const q = superState.cart[it.id]?.qty || 0;
              return `
                <div class="surface-card rounded-2xl border border-slate-800 bg-slate-900 p-3 flex items-center justify-between gap-3">
                  <div class="flex items-center gap-3 min-w-0">
                    ${it.image_url ? `<img src="${esc(it.image_url)}" class="h-12 w-12 rounded-xl object-cover shrink-0"/>` : ""}
                    <div class="min-w-0"><p class="text-sm font-bold text-white truncate">${esc(it.name)}</p><p class="text-xs font-bold text-emerald-400">₹${esc(it.price)} • ${esc(it.unit)}</p></div>
                  </div>
                  <div class="flex items-center gap-2 shrink-0">
                    ${
                      q > 0
                        ? `<button type="button" data-cminus="${esc(it.id)}" class="h-7 w-7 rounded-lg border border-slate-700 bg-slate-950 font-black text-white">-</button><span class="text-xs font-black text-white">${q}</span><button type="button" data-cplus="${esc(it.id)}" class="h-7 w-7 rounded-lg bg-emerald-500 font-black text-slate-950">+</button>`
                        : `<button type="button" data-cplus="${esc(it.id)}" class="rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-black text-slate-950">Add</button>`
                    }
                  </div>
                </div>`;
            })
            .join("")}
        </div>
        ${
          cartQty > 0
            ? `<div class="fixed bottom-16 inset-x-3 mx-auto max-w-xl z-40 rounded-2xl border border-emerald-400/50 bg-slate-900 p-3.5 shadow-2xl flex items-center justify-between">
                <div><p class="text-xs font-black text-white">${cartQty} Items • ₹${cartTotal} + ₹25 Del.</p><p class="text-[11px] font-bold text-emerald-400">Total: ₹${cartTotal + 25}</p></div>
                <button id="btn-place-commerce" type="button" class="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-black text-slate-950">Place Order</button>
              </div>`
            : ""
        }
      </div>
    `;
  }

  return `
    <div class="mx-auto w-full max-w-xl px-3 py-4 space-y-4">
      <div class="surface-card rounded-3xl border border-emerald-500/25 bg-slate-900 p-4 space-y-3">
        <h2 class="text-base font-black text-white">${tab === "food" ? "🍔 Nearby Open Restaurants" : "🥬 Nearby Open Grocery & Veg"} (${superState.shops.length})</h2>
        ${
          superState.shops.length === 0
            ? `<p class="text-xs text-slate-400 py-4 text-center">No open ${esc(tab)} shops online nearby right now.</p>`
            : `<div class="space-y-2.5">${superState.shops
                .map(
                  (s) => `
                <button type="button" data-shop="${esc(s.id)}" class="surface-base w-full rounded-2xl border border-slate-800 bg-slate-950 p-3 text-left flex items-center gap-3">
                  ${s.shop_image_url ? `<img src="${esc(s.shop_image_url)}" class="h-12 w-12 rounded-xl object-cover shrink-0"/>` : `<div class="h-12 w-12 rounded-xl bg-emerald-500/15 flex items-center justify-center text-emerald-400 font-black">🏪</div>`}
                  <div class="min-w-0"><p class="text-sm font-black text-white truncate">${esc(s.shop_name)}</p><p class="text-[11px] text-slate-400 truncate">${esc(s.city_village)}, ${esc(s.district)}</p></div>
                </button>`
                )
                .join("")}</div>`
        }
      </div>
      ${
        superState.commerceOrders.length > 0
          ? `<div class="space-y-2.5">${superState.commerceOrders
              .map(
                (ord) => `
                <div class="surface-card rounded-2xl border border-slate-800 bg-slate-900 p-3.5 text-xs space-y-2">
                  <div class="flex justify-between"><span class="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">${esc(ord.status.replace(/_/g, " "))}</span><span class="font-black text-white">₹${esc(ord.total_amount)}</span></div>
                  <p class="text-slate-300">${esc((ord.items_json || []).map((x: any) => `${x.qty}x ${x.name}`).join(", "))}</p>
                  ${ord.status !== "completed" && ord.status !== "cancelled" ? `<div class="rounded-xl border border-amber-500/35 bg-amber-950/30 p-2 flex justify-between items-center"><span class="text-amber-200 font-bold">Drop OTP</span><span class="font-mono text-base font-black text-amber-300">${esc(ord.drop_otp)}</span></div>` : ""}
                  ${ord.status === "delivered" || ord.status === "completed" ? `<button type="button" data-reord="${esc(ord.id)}" class="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 font-bold text-emerald-300">↻ Reorder</button>` : ""}
                </div>`
              )
              .join("")}</div>`
          : ""
      }
    </div>
  `;
}

export function bindSuperEvents(
  sb: SupabaseClient,
  tab: "parcel" | "food" | "grocery",
  profile: any,
  pickup: any,
  searchFn: (q: string, lat?: number, lng?: number) => Promise<any[]>,
  renderFn: () => void,
  toastFn: (m: string) => void
) {
  const inpP = document.getElementById("inp-pdrop") as HTMLInputElement | null;
  if (inpP) {
    let tmr: any = null;
    inpP.oninput = () => {
      superState.parcelDropQ = inpP.value;
      clearTimeout(tmr);
      if (inpP.value.trim().length < 3) {
        superState.parcelSuggs = [];
        return;
      }
      tmr = setTimeout(async () => {
        superState.parcelSuggs = await searchFn(inpP.value, pickup?.lat, pickup?.lng);
        renderFn();
      }, 250);
    };
  }
  document.querySelectorAll<HTMLElement>("[data-psugg]").forEach((b) => {
    b.onclick = () => {
      const s = superState.parcelSuggs[Number(b.dataset.psugg)];
      if (!s) return;
      superState.parcelDrop = { address: s.label, lat: s.lat, lng: s.lng };
      superState.parcelDropQ = s.label;
      superState.parcelSuggs = [];
      renderFn();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-pveh]").forEach((b) => {
    b.onclick = () => {
      superState.parcelVeh = (b.dataset.pveh as ParcelVeh) || "bike";
      renderFn();
    };
  });
  const pf = document.getElementById("parcel-form") as HTMLFormElement | null;
  if (pf) {
    pf.onsubmit = async (e) => {
      e.preventDefault();
      if (!pickup || !superState.parcelDrop) return;
      const fd = new FormData(pf);
      const km = distKm(pickup.lat, pickup.lng, superState.parcelDrop.lat, superState.parcelDrop.lng);
      const rate = PARCEL_RATES[superState.parcelVeh];
      const wt = Math.max(1, Number(fd.get("weight")) || 1);
      const fare = Math.round(rate.base + km * rate.perKm + wt * 2);
      await sb.from("parcel_orders").insert({
        customer_id: profile.id,
        vehicle_type: superState.parcelVeh,
        pickup_address: pickup.address,
        pickup_lat: pickup.lat,
        pickup_lng: pickup.lng,
        pickup_phone: String(fd.get("pickup_phone") || ""),
        drop_address: superState.parcelDrop.address,
        drop_lat: superState.parcelDrop.lat,
        drop_lng: superState.parcelDrop.lng,
        drop_phone: String(fd.get("drop_phone") || ""),
        goods_description: String(fd.get("goods") || ""),
        weight_kg: wt,
        distance_km: km,
        fare_amount: fare,
        pickup_otp: String(Math.floor(1000 + Math.random() * 9000)),
        drop_otp: String(Math.floor(1000 + Math.random() * 9000)),
        status: "searching",
      });
      superState.parcelDrop = null;
      superState.parcelDropQ = "";
      superState.parcelGoods = "";
      toastFn("Parcel booked!");
      await loadSuperData(sb, tab, profile, pickup);
      renderFn();
    };
  }
  document.querySelectorAll<HTMLElement>("[data-shop]").forEach((b) => {
    b.onclick = async () => {
      const s = superState.shops.find((x) => x.id === b.dataset.shop);
      if (!s) return;
      superState.selectedShop = s;
      superState.cart = {};
      const { data } = await sb.from("merchant_items").select("*").eq("merchant_id", s.id).eq("is_published", true).order("name");
      superState.shopItems = data || [];
      renderFn();
    };
  });
  document.getElementById("btn-back-shops")?.addEventListener("click", () => {
    superState.selectedShop = null;
    superState.cart = {};
    renderFn();
  });
  document.querySelectorAll<HTMLElement>("[data-cplus]").forEach((b) => {
    b.onclick = () => {
      const it = superState.shopItems.find((x) => x.id === b.dataset.cplus);
      if (!it) return;
      const q = superState.cart[it.id]?.qty || 0;
      superState.cart[it.id] = { item: it, qty: q + 1 };
      renderFn();
    };
  });
  document.querySelectorAll<HTMLElement>("[data-cminus]").forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.cminus || "";
      const cur = superState.cart[id];
      if (!cur) return;
      if (cur.qty <= 1) delete superState.cart[id];
      else cur.qty -= 1;
      renderFn();
    };
  });
  document.getElementById("btn-place-commerce")?.addEventListener("click", async () => {
    const s = superState.selectedShop;
    const arr = Object.values(superState.cart);
    if (!s || arr.length === 0) return;
    const itemsTotal = arr.reduce((a, x) => a + x.qty * Number(x.item.price), 0);
    await sb.from("commerce_orders").insert({
      order_type: tab === "food" ? "food" : "grocery",
      customer_id: profile.id,
      merchant_id: s.id,
      items_json: arr.map((x) => ({ item_id: x.item.id, name: x.item.name, qty: x.qty, price: Number(x.item.price) })),
      items_total: itemsTotal,
      delivery_fee: 25,
      total_amount: itemsTotal + 25,
      pickup_address: `${s.shop_name}, ${s.city_village}`,
      pickup_lat: s.shop_lat,
      pickup_lng: s.shop_lng,
      drop_address: pickup?.address || "Customer Location",
      drop_lat: pickup?.lat ?? s.shop_lat,
      drop_lng: pickup?.lng ?? s.shop_lng,
      pickup_otp: String(Math.floor(1000 + Math.random() * 9000)),
      drop_otp: String(Math.floor(1000 + Math.random() * 9000)),
      status: "placed",
    });
    superState.cart = {};
    superState.selectedShop = null;
    toastFn("Order sent to shop!");
    await loadSuperData(sb, tab, profile, pickup);
    renderFn();
  });
  document.querySelectorAll<HTMLElement>("[data-reord]").forEach((b) => {
    b.onclick = async () => {
      const ord = superState.commerceOrders.find((x) => x.id === b.dataset.reord);
      if (!ord) return;
      await sb.from("commerce_orders").insert({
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
        pickup_otp: String(Math.floor(1000 + Math.random() * 9000)),
        drop_otp: String(Math.floor(1000 + Math.random() * 9000)),
        status: "placed",
      });
      toastFn("Reordered!");
      await loadSuperData(sb, tab, profile, pickup);
      renderFn();
    };
  });
}
