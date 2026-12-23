export interface FoodSettings {
  id: string;
  floating_cash_limit: number;
  pickup_per_km: number;
  drop_per_km: number;
  cod_deadline_days: number;
}

export interface MerchantRow {
  id: string;
  owner_name: string;
  phone: string;
  email: string;
  country: string;
  state: string;
  district: string;
  city_village: string;
  area_locality?: string | null;
  pin_code: string;
  shop_name: string;
  merchant_code?: string | null;
  service_type: string;
  shop_lat: number;
  shop_lng: number;
  shop_image_url?: string | null;
  gstin?: string | null;
  fssai_fci_cert?: string | null;
  fssai_doc_path?: string | null;
  pan_number?: string | null;
  pan_doc_path?: string | null;
  aadhaar_number?: string | null;
  aadhaar_doc_path?: string | null;
  upi_id: string;
  bank_account_no?: string | null;
  bank_ifsc?: string | null;
  is_approved: boolean;
  is_online: boolean;
  optional_docs_due_at?: string | null;
  created_at: string;
}

export interface FoodItemRow {
  id: string;
  merchant_id: string;
  service_type: string;
  name: string;
  image_url?: string | null;
  price: number;
  unit: string;
  is_veg: boolean;
  prep_time_min: number;
  min_qty: number;
  is_published: boolean;
  created_at: string;
}

export interface FoodOrderItem {
  item_id: string;
  name: string;
  price: number;
  qty: number;
  is_veg?: boolean;
  prep_time_min?: number;
}

export interface FoodOrderRow {
  id: string;
  order_type: string;
  customer_id: string;
  merchant_id: string;
  rider_id?: string | null;
  items_json: FoodOrderItem[];
  items_total: number;
  delivery_fee: number;
  pickup_fee: number;
  drop_fee: number;
  distance_km: number;
  pickup_distance_km: number;
  total_amount: number;
  pickup_address: string;
  pickup_lat?: number | null;
  pickup_lng?: number | null;
  drop_address: string;
  drop_lat?: number | null;
  drop_lng?: number | null;
  pickup_otp: string;
  drop_otp: string;
  status: string;
  payment_mode: string;
  payment_utr?: string | null;
  payment_proof_path?: string | null;
  doorstep_utr?: string | null;
  doorstep_proof_path?: string | null;
  cash_collected_by_rider: number;
  rider_settlement_status: string;
  delivery_fee_paid: boolean;
  expected_prep_min: number;
  accepted_at?: string | null;
  marked_ready_at?: string | null;
  picked_up_at?: string | null;
  reached_drop_at?: string | null;
  delivered_at?: string | null;
  cancel_reason?: string | null;
  cancelled_by?: string | null;
  cod_due_at?: string | null;
  cod_settled_amount: number;
  auto_settled_delivery_fee: number;
  customer_rating?: number | null;
  merchant_rating?: number | null;
  order_code?: string | null;
  gst_amount?: number | null;
  payment_verified_by_merchant?: boolean;
  payment_verified_at?: string | null;
  cod_settlement_status?: "unpaid" | "paid";
  cod_collected_by?: "company" | "customer" | "rider_hand_cash" | null;
  cod_payment_date?: string | null;
  cod_confirmed_by_merchant?: boolean;
  cod_confirmed_at?: string | null;
  cod_utr_no?: string | null;
  cod_proof_url?: string | null;
  created_at: string;
}

export interface FloatingCashLedgerRow {
  id: string;
  order_id?: string | null;
  merchant_id: string;
  rider_id?: string | null;
  entry_type:
    | "cod_collected"
    | "delivery_auto_settle"
    | "overdue_delivery_deduct"
    | "admin_manual_clear"
    | "merchant_direct_settle"
    | "company_merchant_payout";
  amount: number;
  utr_no?: string | null;
  proof_url?: string | null;
  note?: string | null;
  due_at?: string | null;
  created_by?: string | null;
  created_at: string;
}

export interface FoodCodAutoscanRow {
  order_id: string;
  order_code: string | null;
  merchant_id: string;
  merchant_name: string;
  merchant_phone: string;
  rider_id: string | null;
  rider_name: string;
  rider_phone: string;
  rider_food_cod_blocked: boolean;
  rider_food_id_blocked: boolean;
  items_json: FoodOrderItem[];
  items_total: number;
  gst_amount: number;
  delivery_fee: number;
  total_amount: number;
  order_status: string;
  order_created_at: string;
  delivered_at: string | null;
  cod_collected_at: string;
  cod_net_amount: number;
  direct_settled_amount: number;
  company_allocated_amount: number;
  remaining_due: number;
  passed_days: number;
  payment_status: "paid" | "unpaid" | "pending_delivery";
  settled_via: "company" | "customer" | "rider_hand_cash" | null;
  payment_date: string | null;
  utr_no: string | null;
  cod_confirmed_by_merchant: boolean;
  cod_proof_url: string | null;
  rest_paid_amount?: number;
  rest_remaining_due?: number;
  rest_payment_status?: "paid" | "unpaid" | "pending_delivery";
  rest_settled_via?: "company" | "customer" | "rider_hand_cash" | null;
  rest_utr_no?: string | null;
  rest_proof_url?: string | null;
  rest_payment_date?: string | null;
}

export const DEFAULT_FOOD_SETTINGS: FoodSettings = {
  id: "default",
  floating_cash_limit: 500,
  pickup_per_km: 5,
  drop_per_km: 10,
  cod_deadline_days: 3,
};

export function foodHaversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}

export function calcFoodDeliveryFees(
  dropKm: number,
  pickupKm = 0,
  settings: Pick<FoodSettings, "pickup_per_km" | "drop_per_km"> = DEFAULT_FOOD_SETTINGS
) {
  const safeDropKm = Math.max(0.5, Number(dropKm || 0));
  const safePickupKm = Math.max(0, Number(pickupKm || 0));
  const dropFee = Math.max(15, Math.round(safeDropKm * settings.drop_per_km));
  const pickupFee = Math.round(safePickupKm * settings.pickup_per_km);
  return {
    dropFee,
    pickupFee,
    totalRiderFee: dropFee + pickupFee,
  };
}

export function gen4Otp(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export const FOOD_ORDER_CANCEL_REASONS = [
  "Item out of stock",
  "Restaurant closing soon",
  "High kitchen rush / delay",
  "Customer unreachable",
  "Duplicate / wrong order",
];
