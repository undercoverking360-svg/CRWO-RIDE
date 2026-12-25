import { NextResponse } from "next/server";
import {
  authenticateBearerUser,
  getCorsHeaders,
  getSupabaseAdmin,
} from "@/lib/razorpayServer";
import {
  getCashfreeConfig,
  getCashfreeHeaders,
  normalizeIndianPhone,
} from "@/lib/cashfreeServer";
import type { PaymentPurpose } from "@/lib/supabase";

export const preferredRegion = ["bom1"];

export async function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: getCorsHeaders(req) });
}

export async function POST(req: Request) {
  const cors = getCorsHeaders(req);
  const json = (body: unknown, init: number | { status?: number } = 200) =>
    NextResponse.json(body, {
      status: typeof init === "number" ? init : (init.status ?? 200),
      headers: cors,
    });

  try {
    const { appId, secretKey, mode, baseUrl } = getCashfreeConfig();
    if (!appId || !secretKey) {
      return json({ error: "Cashfree server keys are not configured." }, 500);
    }

    const admin = getSupabaseAdmin();
    const user = await authenticateBearerUser(req, admin);
    if (!user) {
      return json({ error: "Unauthorized: valid Supabase session token required." }, 401);
    }

    const body = (await req.json().catch(() => ({}))) as {
      purpose?: PaymentPurpose;
      amountInr?: number;
      returnTo?: string;
      merchantId?: string;
    };

    const purpose = body.purpose;
    if (
      purpose !== "donation" &&
      purpose !== "subscription_99" &&
      purpose !== "commission_clearance" &&
      purpose !== "food_floating_cash"
    ) {
      return json({ error: "Invalid payment purpose." }, 400);
    }

    const { data: prof } = await admin
      .from("profiles")
      .select("full_name, phone, maintenance_due_balance")
      .eq("id", user.id)
      .maybeSingle();

    let finalAmountInr = Number(body.amountInr);
    if (purpose === "subscription_99") {
      finalAmountInr = 99;
    } else if (purpose === "donation") {
      if (!Number.isFinite(finalAmountInr) || finalAmountInr < 1) {
        return json({ error: "Donation amount must be at least ₹1." }, 400);
      }
      finalAmountInr = Math.round(finalAmountInr * 100) / 100;
    } else if (purpose === "commission_clearance") {
      const due = Number(prof?.maintenance_due_balance ?? 0);
      if (due <= 0) {
        return json({ error: "Your maintenance wallet due is already ₹0." }, 400);
      }
      finalAmountInr = Math.round(finalAmountInr * 100) / 100;
      if (!Number.isFinite(finalAmountInr) || finalAmountInr < 1 || finalAmountInr > due) {
        return json(
          { error: `Clearance amount must be between ₹1 and ₹${due.toFixed(2)}.` },
          400
        );
      }
    } else if (purpose === "food_floating_cash") {
      finalAmountInr = Math.round(finalAmountInr * 100) / 100;
      if (!Number.isFinite(finalAmountInr) || finalAmountInr < 1) {
        return json({ error: "Deposit amount must be at least ₹1." }, 400);
      }
    }

    const amountPaise = Math.round(finalAmountInr * 100);
    const orderId = `crwo_${user.id.slice(0, 8)}_${Date.now()}`;
    const originUrl = new URL(req.url).origin;
    const returnToRaw = String(body.returnTo || "");
    const returnTo = encodeURIComponent(returnToRaw);
    const returnUrl = `${originUrl}/api/razorpay/payment-link-callback?order_id=${encodeURIComponent(orderId)}&returnTo=${returnTo}`;
    const notifyUrl = `${originUrl}/api/cashfree/webhook`;

    const orderNote =
      purpose === "donation"
        ? "CRWO Support Donation (0% Commission)"
        : purpose === "subscription_99"
          ? "CRWO Monthly Subscription (Rs 99)"
          : purpose === "food_floating_cash"
            ? "CRWO Floating COD Deposit"
            : "CRWO 2% Maintenance Cash Clearance";

    // Use standard Cashfree PG Orders API (/pg/orders) — enabled by default on all active accounts!
    const ordRes = await fetch(`${baseUrl}/orders`, {
      method: "POST",
      headers: getCashfreeHeaders(appId, secretKey),
      body: JSON.stringify({
        order_id: orderId,
        order_amount: finalAmountInr,
        order_currency: "INR",
        customer_details: {
          customer_id: user.id.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 45),
          customer_name: prof?.full_name || "CRWO Captain",
          customer_phone: normalizeIndianPhone(prof?.phone),
          customer_email: user.email || "customer@crwo.in",
        },
        order_meta: {
          return_url: returnUrl,
          notify_url: notifyUrl,
        },
        order_note: orderNote,
        order_tags: {
          user_id: user.id,
          purpose,
          merchant_id: purpose === "food_floating_cash" ? String(body.merchantId || "") : "",
        },
      }),
    });

    const ordJson = (await ordRes.json().catch(() => ({}))) as {
      order_id?: string;
      cf_order_id?: string | number;
      payment_session_id?: string;
      message?: string;
    };

    if (!ordRes.ok || !ordJson.payment_session_id) {
      return json(
        { error: ordJson.message || "Failed to create Cashfree payment order." },
        502
      );
    }

    const storedId = String(ordJson.order_id || orderId);
    const { error: insertErr } = await admin.from("razorpay_orders").insert({
      id: storedId,
      user_id: user.id,
      purpose,
      amount_inr: finalAmountInr,
      merchant_id: purpose === "food_floating_cash" ? body.merchantId || null : null,
      status: "created",
    });

    if (insertErr) {
      return json({ error: "Failed to persist server payment order intent." }, 500);
    }

    const checkoutUrl = `${originUrl}/pay?session=${encodeURIComponent(ordJson.payment_session_id)}&order_id=${encodeURIComponent(storedId)}&amt=${encodeURIComponent(finalAmountInr.toFixed(2))}&mode=${mode}&label=${encodeURIComponent(orderNote)}&returnTo=${returnTo}`;

    return json({
      paymentLinkId: storedId,
      shortUrl: checkoutUrl,
      paymentSessionId: ordJson.payment_session_id,
      amountPaise,
      gateway: "cashfree",
    });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Cashfree order error." },
      500
    );
  }
}
