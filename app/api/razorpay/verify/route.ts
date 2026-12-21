import { NextResponse } from "next/server";
import {
  DISPLAY_LABELS,
  authenticateBearerUser,
  getCorsHeaders,
  getSupabaseAdmin,
  verifyRazorpaySignature,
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
    const keySecret = process.env.RAZORPAY_KEY_SECRET ?? "";
    if (!keySecret) {
      return json(
        { error: "Razorpay secret is not configured." },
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
      razorpay_order_id?: string;
      razorpay_payment_id?: string;
      razorpay_signature?: string;
    };

    const orderId = String(body.razorpay_order_id ?? "").trim();
    const paymentId = String(body.razorpay_payment_id ?? "").trim();
    const signature = String(body.razorpay_signature ?? "").trim();

    if (!verifyRazorpaySignature(orderId, paymentId, signature, keySecret)) {
      return json(
        { error: "Cryptographic signature verification failed" },
        { status: 400 }
      );
    }

    const { data: orderRow, error: orderErr } = await admin
      .from("razorpay_orders")
      .select("*")
      .eq("id", orderId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (orderErr || !orderRow) {
      return json(
        { error: "Order not found for authenticated user." },
        { status: 404 }
      );
    }

    if (orderRow.status === "paid") {
      const { data: existing } = await admin
        .from("payment_history")
        .select("*")
        .eq("razorpay_order_id", orderId)
        .maybeSingle();
      return json({ verified: true, record: existing });
    }

    // Atomic conditional update prevents double-credit on concurrent verify calls
    const { data: claimedOrder, error: claimErr } = await admin
      .from("razorpay_orders")
      .update({ status: "paid" })
      .eq("id", orderId)
      .eq("user_id", user.id)
      .eq("status", "created")
      .select("*")
      .maybeSingle();

    if (claimErr || !claimedOrder) {
      return json(
        { error: "Order already processed or invalid state." },
        { status: 409 }
      );
    }

    const purpose = claimedOrder.purpose as PaymentPurpose;
    const amountInr = Number(claimedOrder.amount_inr);
    const paidAt = new Date().toISOString();

    const { data: record, error: histErr } = await admin
      .from("payment_history")
      .insert({
        user_id: user.id,
        purpose,
        display_label: DISPLAY_LABELS[purpose],
        amount_inr: amountInr,
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: signature,
        verified_crypto: true,
        paid_at: paidAt,
      })
      .select("*")
      .single();

    if (histErr) {
      return json(
        { error: histErr.message || "Failed to record payment history." },
        { status: 500 }
      );
    }

    if (purpose === "subscription_99") {
      const { data: prof } = await admin
        .from("profiles")
        .select("subscription_expires_at")
        .eq("id", user.id)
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
        .eq("id", user.id);
    } else if (purpose === "commission_clearance") {
      const { data: prof } = await admin
        .from("profiles")
        .select("maintenance_due_balance")
        .eq("id", user.id)
        .single();

      const currentDue = Number(prof?.maintenance_due_balance ?? 0);
      const nextDue = Math.max(
        0,
        Math.round((currentDue - amountInr) * 100) / 100
      );

      await admin
        .from("profiles")
        .update({ maintenance_due_balance: nextDue })
        .eq("id", user.id);
    }

    return json({ verified: true, record });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Verification error." },
      { status: 500 }
    );
  }
}
