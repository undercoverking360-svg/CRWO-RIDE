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

/** Verifies Razorpay Payment Link callback HMAC-SHA256 signature in constant time. */
export function verifyPaymentLinkSignature(
  paymentLinkId: string,
  referenceId: string,
  status: string,
  paymentId: string,
  signature: string,
  keySecret: string
): boolean {
  if (!paymentLinkId || !status || !paymentId || !signature || !keySecret) {
    return false;
  }
  const payload = `${paymentLinkId}|${referenceId}|${status}|${paymentId}`;
  const expectedHex = crypto
    .createHmac("sha256", keySecret)
    .update(payload)
    .digest("hex");

  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const actualBuf = Buffer.from(signature.trim(), "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

/** Atomically records a verified payment into payment_history and updates profiles. */
export async function recordVerifiedPaymentAndApplyPlan(
  admin: SupabaseClient,
  claimedOrder: { id: string; user_id: string; purpose: PaymentPurpose; amount_inr: number },
  paymentId: string,
  signature: string
) {
  const purpose = claimedOrder.purpose;
  const amountInr = Number(claimedOrder.amount_inr);
  const paidAt = new Date().toISOString();

  const { data: record, error: histErr } = await admin
    .from("payment_history")
    .insert({
      user_id: claimedOrder.user_id,
      purpose,
      display_label: DISPLAY_LABELS[purpose],
      amount_inr: amountInr,
      razorpay_order_id: claimedOrder.id,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
      verified_crypto: true,
      paid_at: paidAt,
    })
    .select("*")
    .single();

  if (histErr) {
    throw new Error(histErr.message || "Failed to record payment history.");
  }

  if (purpose === "subscription_99") {
    const { data: prof } = await admin
      .from("profiles")
      .select("subscription_expires_at")
      .eq("id", claimedOrder.user_id)
      .single();

    const nowMs = Date.now();
    const curExpMs = prof?.subscription_expires_at
      ? new Date(prof.subscription_expires_at).getTime()
      : 0;
    const baseMs = Math.max(nowMs, Number.isFinite(curExpMs) ? curExpMs : 0);
    const nextExp = new Date(baseMs + 30 * 24 * 60 * 60 * 1000).toISOString();

    await admin
      .from("profiles")
      .update({
        plan_type: "subscription_99",
        subscription_expires_at: nextExp,
      })
      .eq("id", claimedOrder.user_id);
  } else if (purpose === "commission_clearance") {
    const { data: prof } = await admin
      .from("profiles")
      .select("maintenance_due_balance")
      .eq("id", claimedOrder.user_id)
      .single();

    const currentDue = Number(prof?.maintenance_due_balance ?? 0);
    const nextDue = Math.max(0, Math.round((currentDue - amountInr) * 100) / 100);

    await admin
      .from("profiles")
      .update({ maintenance_due_balance: nextDue })
      .eq("id", claimedOrder.user_id);
  }

  return record;
}
