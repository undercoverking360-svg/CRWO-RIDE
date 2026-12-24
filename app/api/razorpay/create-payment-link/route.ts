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
    const { appId, secretKey, baseUrl } = getCashfreeConfig();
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
    const linkId = `crwo_${user.id.slice(0, 8)}_${Date.now()}`;
    const originUrl = new URL(req.url).origin;
    const returnTo = encodeURIComponent(String(body.returnTo || ""));
    const returnUrl = `${originUrl}/api/razorpay/payment-link-callback?link_id=${encodeURIComponent(linkId)}&returnTo=${returnTo}`;
    const notifyUrl = `${originUrl}/api/cashfree/webhook`;

    const linkPurpose =
      purpose === "donation"
        ? "CRWO Support Donation (0% Commission)"
        : purpose === "subscription_99"
          ? "CRWO Monthly Subscription (Rs 99)"
          : purpose === "food_floating_cash"
            ? "CRWO Floating COD Deposit"
            : "CRWO 2% Maintenance Cash Clearance";

    const plRes = await fetch(`${baseUrl}/links`, {
      method: "POST",
      headers: getCashfreeHeaders(appId, secretKey),
      body: JSON.stringify({
        link_id: linkId,
        link_amount: finalAmountInr,
        link_currency: "INR",
        link_purpose: linkPurpose,
        customer_details: {
          customer_name: prof?.full_name || "CRWO Captain",
          customer_phone: normalizeIndianPhone(prof?.phone),
          customer_email: user.email || "customer@crwo.in",
        },
        link_notify: {
          send_sms: false,
          send_email: false,
        },
        link_meta: {
          return_url: returnUrl,
          notify_url: notifyUrl,
          upi_intent: true,
        },
        link_notes: {
          user_id: user.id,
          purpose,
          merchant_id: purpose === "food_floating_cash" ? String(body.merchantId || "") : "",
        },
      }),
    });

    const plJson = (await plRes.json().catch(() => ({}))) as {
      link_id?: string;
      cf_link_id?: string | number;
      link_url?: string;
      message?: string;
    };

    if (!plRes.ok || !plJson.link_url) {
      return json(
        { error: plJson.message || "Failed to create Cashfree payment link." },
        502
      );
    }

    const storedId = String(plJson.link_id || linkId);
    const { error: insertErr } = await admin.from("razorpay_orders").insert({
      id: storedId,
      user_id: user.id,
      purpose,
      amount_inr: finalAmountInr,
      merchant_id: purpose === "food_floating_cash" ? body.merchantId || null : null,
      status: "created",
    });

    if (insertErr) {
      return json({ error: "Failed to persist server payment link intent." }, 500);
    }

    return json({
      paymentLinkId: storedId,
      shortUrl: plJson.link_url,
      amountPaise,
      gateway: "cashfree",
    });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Cashfree payment link error." },
      500
    );
  }
}
