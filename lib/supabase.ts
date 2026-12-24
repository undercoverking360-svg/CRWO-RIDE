import { createClient } from "@supabase/supabase-js";

export type UserRole = "customer" | "rider" | "admin";
export type VehicleType = "bike" | "auto" | "cab";
export type PlanType = "subscription_99" | "commission_2pct";
export type PaymentPurpose = "donation" | "subscription_99" | "commission_clearance" | "food_floating_cash";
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
  billing_enabled?: boolean;
  plan_type?: PlanType;
  subscription_expires_at?: string | null;
  maintenance_due_balance?: number;
  crwo_id?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  avatar_url?: string | null;
  food_floating_cash_limit?: number | null;
  food_cod_blocked?: boolean;
  food_id_blocked?: boolean;
  food_blocked_reason?: string | null;
  created_at: string;
}

export interface RazorpayOrderRow {
  id: string;
  user_id: string;
  purpose: PaymentPurpose;
  amount_inr: number;
  status: "created" | "paid" | "failed";
  created_at: string;
}

export interface PaymentHistoryRow {
  id: string;
  user_id: string;
  purpose: PaymentPurpose;
  display_label: string;
  amount_inr: number;
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
  verified_crypto: boolean;
  paid_at: string;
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
  actual_distance_km?: number | null;
  fare_amount: number;
  original_fare_amount?: number | null;
  company_commission: number;
  otp_code: string;
  status: RideStatus;
  cancel_reason?: string | null;
  cancelled_by?: string | null;
  payment_mode?: "cod" | "online_paid" | string | null;
  payment_utr?: string | null;
  payment_proof_path?: string | null;
  payment_proof_uploaded_at?: string | null;
  payment_verified_by_rider?: boolean | null;
  payment_verified_at?: string | null;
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
};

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
