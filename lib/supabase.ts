import { createClient } from "@supabase/supabase-js";

export type UserRole = "customer" | "rider" | "merchant" | "admin";
export type VehicleType = "bike" | "auto" | "cab" | "truck" | "van" | "hyva" | "container";
export type ParcelVehicleType = "bike" | "auto" | "truck" | "van" | "hyva" | "container";
export type RideStatus =
  | "searching"
  | "accepted"
  | "arrived"
  | "started"
  | "completed"
  | "cancelled";

export interface Profile {
  id: string;
  role: UserRole;
  full_name: string;
  phone: string;
  vehicle_type: VehicleType | null;
  vehicle_number: string | null;
  upi_id: string | null;
  is_verified: boolean;
  is_online: boolean;
  current_lat: number | null;
  current_lng: number | null;
  last_location_at: string | null;
  created_at: string;
}

export interface RateCard {
  vehicle_type: VehicleType;
  base_fare: number;
  per_km_rate: number;
  min_fare: number;
  updated_at?: string;
}

export interface Ride {
  id: string;
  customer_id: string;
  rider_id: string | null;
  vehicle_type: VehicleType;
  pickup_address: string;
  pickup_lat: number;
  pickup_lng: number;
  drop_address: string;
  drop_lat: number;
  drop_lng: number;
  distance_km: number;
  fare_amount: number;
  company_commission: number;
  otp_code: string;
  status: RideStatus;
  created_at: string;
  accepted_at: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface RideMessage {
  id: string;
  ride_id: string;
  sender_id: string;
  message: string;
  created_at: string;
}

export interface FavoriteRider {
  id: string;
  customer_id: string;
  rider_id: string;
  created_at: string;
}

export type KycStatus = "pending" | "approved" | "rejected";

export interface RiderKyc {
  rider_id: string;
  full_name: string;
  father_name: string;
  dob: string;
  aadhaar_number: string;
  aadhaar_doc_path: string;
  pan_number: string;
  pan_doc_path: string;
  rc_number: string;
  rc_doc_path: string;
  dl_number: string | null;
  dl_doc_path: string | null;
  insurance_number: string | null;
  insurance_doc_path: string | null;
  puc_number: string | null;
  puc_doc_path: string | null;
  optional_docs_due_at: string;
  kyc_status: KycStatus;
  rejection_reason: string | null;
  reviewed_at: string | null;
  submitted_at: string | null;
  updated_at: string | null;
}

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  topic: string;
  message: string;
  status: "new" | "resolved";
  created_at: string;
}

export const DEFAULT_RATE_CARDS: Record<VehicleType, RateCard> = {
  bike: { vehicle_type: "bike", base_fare: 15, per_km_rate: 6, min_fare: 20 },
  auto: { vehicle_type: "auto", base_fare: 25, per_km_rate: 10, min_fare: 30 },
  cab: { vehicle_type: "cab", base_fare: 45, per_km_rate: 14, min_fare: 60 },
  van: { vehicle_type: "van", base_fare: 120, per_km_rate: 20, min_fare: 150 },
  truck: { vehicle_type: "truck", base_fare: 350, per_km_rate: 35, min_fare: 400 },
  hyva: { vehicle_type: "hyva", base_fare: 600, per_km_rate: 55, min_fare: 700 },
  container: { vehicle_type: "container", base_fare: 900, per_km_rate: 75, min_fare: 1000 },
};

export const VEHICLE_META: Record<
  VehicleType,
  { label: string; hinglish: string; seats: string; emoji: string }
> = {
  bike: {
    label: "Bike",
    hinglish: "Tez aur Sasta",
    seats: "1 Seat",
    emoji: "🏍️",
  },
  auto: {
    label: "Auto",
    hinglish: "Rozana Safar",
    seats: "3 Seats",
    emoji: "🛺",
  },
  cab: {
    label: "Cab",
    hinglish: "AC Comfort",
    seats: "4 Seats",
    emoji: "🚗",
  },
  truck: {
    label: "Truck",
    hinglish: "Heavy Goods",
    seats: "Goods",
    emoji: "🚚",
  },
  van: {
    label: "Van",
    hinglish: "Cargo Van",
    seats: "Goods",
    emoji: "🚐",
  },
  hyva: {
    label: "Hyva",
    hinglish: "Bulk Load",
    seats: "Goods",
    emoji: "🚛",
  },
  container: {
    label: "Container",
    hinglish: "Full Freight",
    seats: "Goods",
    emoji: "📦",
  },
};

export const PARCEL_VEHICLE_META = VEHICLE_META;

export interface Merchant {
  id: string;
  owner_name: string;
  phone: string;
  email: string;
  country: string;
  state: string;
  district: string;
  city_village: string;
  pin_code: string;
  shop_name: string;
  service_type: "food" | "grocery";
  shop_lat: number;
  shop_lng: number;
  shop_image_url: string | null;
  gstin: string | null;
  fssai_fci_cert: string | null;
  upi_id: string;
  is_approved: boolean;
  is_online: boolean;
  created_at: string;
}

export interface MerchantItem {
  id: string;
  merchant_id: string;
  service_type: "food" | "grocery";
  name: string;
  image_url: string | null;
  price: number;
  unit: string;
  is_published: boolean;
  created_at: string;
}

export interface CommerceOrder {
  id: string;
  order_type: "food" | "grocery";
  customer_id: string;
  merchant_id: string;
  rider_id: string | null;
  items_json: { item_id: string; name: string; qty: number; price: number }[];
  items_total: number;
  delivery_fee: number;
  total_amount: number;
  pickup_address: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  drop_address: string;
  drop_lat: number | null;
  drop_lng: number | null;
  pickup_otp: string;
  drop_otp: string;
  status:
    | "placed"
    | "merchant_accepted"
    | "ready_for_pickup"
    | "rider_assigned"
    | "picked_up"
    | "delivered"
    | "completed"
    | "cancelled";
  payment_mode: string;
  cash_collected_by_rider: number;
  rider_settlement_status: "none" | "floating" | "pending_confirm" | "settled";
  delivery_fee_paid: boolean;
  customer_rating: number | null;
  merchant_rating: number | null;
  created_at: string;
  delivered_at: string | null;
}

export interface ParcelOrder {
  id: string;
  customer_id: string;
  rider_id: string | null;
  vehicle_type: ParcelVehicleType;
  pickup_address: string;
  pickup_lat: number;
  pickup_lng: number;
  pickup_phone: string;
  drop_address: string;
  drop_lat: number;
  drop_lng: number;
  drop_phone: string;
  goods_description: string;
  weight_kg: number;
  distance_km: number;
  fare_amount: number;
  pickup_otp: string;
  drop_otp: string;
  status: "searching" | "accepted" | "arrived_pickup" | "picked_up" | "delivered" | "cancelled";
  created_at: string;
  delivered_at: string | null;
}

const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const rawAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  "";

export const isSupabaseConfigured =
  /^https?:\/\/.+/.test(rawUrl) &&
  rawAnonKey.length > 10 &&
  !rawUrl.includes("your_supabase_url") &&
  !rawAnonKey.includes("your_supabase_anon_key");

const safeUrl = isSupabaseConfigured
  ? rawUrl
  : "https://placeholder.supabase.co";
const safeAnonKey = isSupabaseConfigured
  ? rawAnonKey
  : "placeholder-anon-key";

export const supabase = createClient(safeUrl, safeAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
