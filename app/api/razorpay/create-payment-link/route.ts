import { NextResponse } from "next/server";
import {
  authenticateBearerUser,
  getCorsHeaders,
  getSupabaseAdmin,
} from "@/lib/razorpayServer";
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
    const keyId = process.env.RAZORPAY_KEY_ID ?? "";
    const keySecret = process.env.RAZORPAY_KEY_SECRET ?? "";
    if (!keyId || !keySecret) {
      return json({ error: "Razorpay server keys are not configured." }, 500);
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
    const refId = `crwo_${user.id.slice(0, 8)}_${Date.now()}`;
    const originUrl = new URL(req.url).origin;
    const returnTo = encodeURIComponent(String(body.returnTo || ""));
    const callbackUrl = `${originUrl}/api/razorpay/payment-link-callback?returnTo=${returnTo}`;
    const basicAuth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");

    const plRes = await fetch("https://api.razorpay.com/v1/payment_links", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: "INR",
        reference_id: refId,
        description:
          purpose === "donation"
            ? "CRWO Support Donation (0% Commission)"
            : purpose === "subscription_99"
              ? "CRWO Monthly Subscription (Rs 99)"
              : purpose === "food_floating_cash"
                ? "CRWO Food Floating COD Deposit"
                : "CRWO 2% Maintenance Cash Clearance",
        customer: {
          name: prof?.full_name || "CRWO Captain",
          ...(prof?.phone ? { contact: String(prof.phone) } : {}),
        },
        callback_url: callbackUrl,
        callback_method: "get",
        notes: {
          user_id: user.id,
          purpose,
        },
      }),
    });

    const plJson = (await plRes.json().catch(() => ({}))) as {
      id?: string;
      short_url?: string;
      error?: { description?: string };
    };

    if (!plRes.ok || !plJson.id || !plJson.short_url) {
      return json(
        { error: plJson.error?.description || "Failed to create Razorpay payment link." },
        502
      );
    }

    const { error: insertErr } = await admin.from("razorpay_orders").insert({
      id: plJson.id,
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
      paymentLinkId: plJson.id,
      shortUrl: plJson.short_url,
      amountPaise,
    });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Payment link error." },
      500
    );
  }
}
