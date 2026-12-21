import crypto from "node:crypto";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";
import type { PaymentPurpose } from "@/lib/supabase";

export const DISPLAY_LABELS: Record<PaymentPurpose, string> = {
  donation: "DONATION",
  subscription_99: "MONTHLY SUBSCRIPTION (₹99)",
  commission_clearance: "2% COMMISSION CASH CLEARANCE",
};

const ALLOWED_ORIGINS = new Set([
  "https://ride.crwo.in",
  "https://crworider.blogspot.com",
  "https://crwo-ride.vercel.app",
  "https://localhost",
  "capacitor://localhost",
  "http://localhost:3000",
]);

/** Returns CORS headers allowing Blogger (ride.crwo.in) & Vercel origins. */
export function getCorsHeaders(req: Request): Record<string, string> {
  const origin = (req.headers.get("origin") ?? "").trim();
  const allowOrigin = ALLOWED_ORIGINS.has(origin)
    ? origin
    : "https://ride.crwo.in";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
}

/** Returns a server-only Supabase Admin client using SUPABASE_SERVICE_ROLE_KEY. */
export function getSupabaseAdmin(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !serviceKey) {
    throw new Error("Server Supabase admin credentials are not configured.");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Authenticates a request using its Authorization Bearer JWT against Supabase Auth. */
export async function authenticateBearerUser(
  req: Request,
  admin: SupabaseClient
): Promise<User | null> {
  const authHeader = req.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();
  if (!token) return null;

  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}

/** Verifies Razorpay HMAC-SHA256 signature in constant time. */
export function verifyRazorpaySignature(
  orderId: string,
  paymentId: string,
  signature: string,
  keySecret: string
): boolean {
  if (!orderId || !paymentId || !signature || !keySecret) return false;
  const expectedHex = crypto
    .createHmac("sha256", keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const actualBuf = Buffer.from(signature.trim(), "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}
