import { NextResponse } from "next/server";
import {
  authenticateBearerUser,
  getCorsHeaders,
  getSupabaseAdmin,
} from "@/lib/razorpayServer";
import type { PaymentPurpose } from "@/lib/supabase";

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
      return json(
        { error: "Razorpay server keys are not configured." },
        500
      );
    }

    const admin = getSupabaseAdmin();
    const user = await authenticateBearerUser(req, admin);
    if (!user) {
      return json(
        { error: "Unauthorized: valid Supabase session token required." },
        401
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      purpose?: PaymentPurpose;
      amountInr?: number;
    };

    const purpose = body.purpose;
    if (
      purpose !== "donation" &&
      purpose !== "subscription_99" &&
      purpose !== "commission_clearance"
    ) {
      return json(
        { error: "Invalid payment purpose." },
        { status: 400 }
      );
    }

    let finalAmountInr = Number(body.amountInr);
    if (purpose === "subscription_99") {
      finalAmountInr = 99;
    } else if (purpose === "donation") {
      if (!Number.isFinite(finalAmountInr) || finalAmountInr < 1) {
        return json(
          { error: "Donation amount must be at least ₹1." },
          { status: 400 }
        );
      }
      finalAmountInr = Math.round(finalAmountInr * 100) / 100;
    } else if (purpose === "commission_clearance") {
      const { data: prof, error: profErr } = await admin
        .from("profiles")
        .select("maintenance_due_balance")
        .eq("id", user.id)
        .single();

      if (profErr || !prof) {
        return json(
          { error: "Captain profile not found." },
          { status: 404 }
        );
      }

      const due = Number(prof.maintenance_due_balance ?? 0);
      if (due <= 0) {
        return json(
          { error: "Your maintenance wallet due is already ₹0." },
          { status: 400 }
        );
      }
      finalAmountInr = Math.round(finalAmountInr * 100) / 100;
      if (
        !Number.isFinite(finalAmountInr) ||
        finalAmountInr < 1 ||
        finalAmountInr > due
      ) {
        return json(
          {
            error: `Clearance amount must be between ₹1 and ₹${due.toFixed(2)}.`,
          },
          { status: 400 }
        );
      }
    }

    const amountPaise = Math.round(finalAmountInr * 100);
    const receipt = `crwo_${purpose.slice(0, 4)}_${user.id.slice(0, 8)}_${Date.now()}`;
    const basicAuth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");

    const rzpRes = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: "INR",
        receipt,
        notes: {
          user_id: user.id,
          purpose,
        },
      }),
    });

    const rzpJson = (await rzpRes.json().catch(() => ({}))) as {
      id?: string;
      amount?: number;
      error?: { description?: string };
    };

    if (!rzpRes.ok || !rzpJson.id) {
      return json(
        {
          error:
            rzpJson.error?.description ||
            "Failed to create Razorpay order.",
        },
        { status: 502 }
      );
    }

    const { error: insertErr } = await admin.from("razorpay_orders").insert({
      id: rzpJson.id,
      user_id: user.id,
      purpose,
      amount_inr: finalAmountInr,
      status: "created",
    });

    if (insertErr) {
      return json(
        { error: "Failed to persist server order intent." },
        { status: 500 }
      );
    }

    return json({
      orderId: rzpJson.id,
      amountPaise,
      keyId,
    });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Order creation error." },
      { status: 500 }
    );
  }
}
