import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { recordVerifiedPaymentAndApplyPlan } from "@/lib/razorpayServer";
import type { PaymentPurpose } from "@/lib/supabase";

export const CASHFREE_API_VERSION = "2023-08-01";

export function getCashfreeConfig() {
  const appId = (process.env.CASHFREE_APP_ID ?? "").trim();
  const secretKey = (process.env.CASHFREE_SECRET_KEY ?? "").trim();
  const env = (process.env.CASHFREE_ENV ?? "production").trim().toLowerCase();
  const baseUrl =
    env === "sandbox" || env === "test"
      ? "https://sandbox.cashfree.com/pg"
      : "https://api.cashfree.com/pg";
  return { appId, secretKey, env, baseUrl };
}

export function getCashfreeHeaders(appId: string, secretKey: string): Record<string, string> {
  return {
    "x-api-version": CASHFREE_API_VERSION,
    "x-client-id": appId,
    "x-client-secret": secretKey,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}

/** Normalizes any phone string to a valid 10-digit Indian mobile number for Cashfree. */
export function normalizeIndianPhone(raw?: string | null): string {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return "9999999999";
}

/** Verifies Cashfree webhook HMAC-SHA256 signature (base64 of timestamp + rawBody). */
export function verifyCashfreeWebhookSignature(
  rawBody: string,
  timestamp: string,
  signature: string,
  secretKey: string
): boolean {
  if (!rawBody || !timestamp || !signature || !secretKey) return false;
  const expectedB64 = crypto
    .createHmac("sha256", secretKey)
    .update(timestamp + rawBody)
    .digest("base64");
  const expectedBuf = Buffer.from(expectedB64, "utf8");
  const actualBuf = Buffer.from(signature.trim(), "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

/** Fetches authoritative Payment Link status directly from Cashfree servers. */
export async function fetchCashfreeLinkStatus(linkId: string): Promise<{
  ok: boolean;
  status: string;
  cfLinkId: string;
  paymentRef: string;
  raw?: unknown;
}> {
  const { appId, secretKey, baseUrl } = getCashfreeConfig();
  if (!appId || !secretKey || !linkId) {
    return { ok: false, status: "CONFIG_ERROR", cfLinkId: "", paymentRef: "" };
  }
  const res = await fetch(`${baseUrl}/links/${encodeURIComponent(linkId)}`, {
    method: "GET",
    headers: getCashfreeHeaders(appId, secretKey),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as {
    cf_link_id?: string | number;
    link_id?: string;
    link_status?: string;
    link_amount_paid?: number;
  };
  if (!res.ok) {
    return { ok: false, status: "FETCH_FAILED", cfLinkId: "", paymentRef: "", raw: data };
  }
  const status = String(data.link_status ?? "").toUpperCase();
  const cfLinkId = String(data.cf_link_id ?? linkId);

  // Try fetching latest payment reference from link orders (non-fatal if empty)
  let paymentRef = `cf_${cfLinkId}`;
  if (status === "PAID") {
    try {
      const ordRes = await fetch(`${baseUrl}/links/${encodeURIComponent(linkId)}/orders`, {
        method: "GET",
        headers: getCashfreeHeaders(appId, secretKey),
        cache: "no-store",
      });
      if (ordRes.ok) {
        const orders = (await ordRes.json().catch(() => [])) as Array<{
          cf_order_id?: string | number;
          order_id?: string;
          order_status?: string;
        }>;
        const paidOrd = Array.isArray(orders)
          ? orders.find((o) => String(o?.order_status ?? "").toUpperCase() === "PAID") || orders[0]
          : null;
        if (paidOrd?.cf_order_id) {
          paymentRef = `cf_${String(paidOrd.cf_order_id)}`;
        } else if (paidOrd?.order_id) {
          paymentRef = String(paidOrd.order_id);
        }
      }
    } catch {}
  }

  return { ok: true, status, cfLinkId, paymentRef, raw: data };
}

/**
 * Atomically claims an order in razorpay_orders (created -> paid) and credits
 * food_floating_cash_ledger or payment_history + profiles exactly ONCE.
 */
export async function finalizeCashfreeLinkPayment(
  admin: SupabaseClient,
  linkId: string,
  paymentRef: string,
  verifiedSig: string
): Promise<{ ok: boolean; alreadyPaid?: boolean; error?: string; paymentRef?: string }> {
  const { data: orderRow } = await admin
    .from("razorpay_orders")
    .select("*")
    .eq("id", linkId)
    .maybeSingle();

  if (!orderRow) {
    return { ok: false, error: "Payment link order record not found." };
  }

  if (orderRow.status === "paid") {
    return { ok: true, alreadyPaid: true, paymentRef };
  }

  const { data: claimedOrder } = await admin
    .from("razorpay_orders")
    .update({ status: "paid" })
    .eq("id", linkId)
    .eq("status", "created")
    .select("*")
    .maybeSingle();

  if (!claimedOrder) {
    // Another concurrent request (webhook or callback) already claimed it
    return { ok: true, alreadyPaid: true, paymentRef };
  }

  if (claimedOrder.purpose === "food_floating_cash") {
    let targetMerchantId = claimedOrder.merchant_id as string | null;
    if (!targetMerchantId) {
      const { data: firstMerc } = await admin
        .from("food_floating_cash_ledger")
        .select("merchant_id")
        .eq("rider_id", claimedOrder.user_id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      targetMerchantId = (firstMerc?.merchant_id as string | null) ?? null;
    }
    if (targetMerchantId) {
      await admin.from("food_floating_cash_ledger").insert({
        merchant_id: targetMerchantId,
        rider_id: claimedOrder.user_id,
        entry_type: "admin_manual_clear",
        amount: Number(claimedOrder.amount_inr),
        utr_no: paymentRef,
        note: "Deposited via Cashfree by Rider",
        created_by: claimedOrder.user_id,
      });
    }
  } else {
    await recordVerifiedPaymentAndApplyPlan(
      admin,
      {
        id: claimedOrder.id,
        user_id: claimedOrder.user_id,
        purpose: claimedOrder.purpose as PaymentPurpose,
        amount_inr: Number(claimedOrder.amount_inr),
      },
      paymentRef,
      verifiedSig
    );
  }

  return { ok: true, paymentRef };
}
