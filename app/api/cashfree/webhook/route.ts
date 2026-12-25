import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/razorpayServer";
import {
  fetchCashfreeOrderStatus,
  finalizeCashfreeOrderPayment,
  getCashfreeConfig,
  verifyCashfreeWebhookSignature,
} from "@/lib/cashfreeServer";

export const preferredRegion = ["bom1"];

export async function GET() {
  return NextResponse.json({ ok: true, service: "CRWO Cashfree Webhook (Orders PG)" });
}

export async function POST(req: Request) {
  try {
    const { secretKey } = getCashfreeConfig();
    if (!secretKey) {
      return NextResponse.json({ error: "Cashfree secret key not configured." }, { status: 500 });
    }

    const rawBody = await req.text();
    const signature = req.headers.get("x-webhook-signature") ?? "";
    const timestamp = req.headers.get("x-webhook-timestamp") ?? "";

    const validSig = verifyCashfreeWebhookSignature(rawBody, timestamp, signature, secretKey);
    if (!validSig) {
      return NextResponse.json({ error: "Invalid Cashfree webhook signature." }, { status: 401 });
    }

    const payload = JSON.parse(rawBody || "{}") as {
      type?: string;
      data?: {
        order?: { order_id?: string; order_status?: string };
        payment?: { cf_payment_id?: string | number; payment_status?: string };
      };
    };

    const orderId = String(payload?.data?.order?.order_id ?? "").trim();
    const payStatus = String(payload?.data?.payment?.payment_status ?? "").toUpperCase();
    const ordStatus = String(payload?.data?.order?.order_status ?? "").toUpperCase();

    if (!orderId) {
      return NextResponse.json({ ok: true, ignored: "No order_id in payload" });
    }

    if (payStatus && payStatus !== "SUCCESS" && ordStatus !== "PAID") {
      return NextResponse.json({ ok: true, ignored: payStatus });
    }

    // Authoritative server-to-server check directly with Cashfree Orders API
    const check = await fetchCashfreeOrderStatus(orderId);
    if (!check.ok || check.status !== "PAID") {
      return NextResponse.json({ ok: true, status: check.status });
    }

    const paymentRef = payload?.data?.payment?.cf_payment_id
      ? `cf_${String(payload.data.payment.cf_payment_id)}`
      : check.paymentRef;

    const admin = getSupabaseAdmin();
    const fin = await finalizeCashfreeOrderPayment(
      admin,
      orderId,
      paymentRef,
      signature.slice(0, 64) || "cashfree_webhook_verified"
    );

    if (!fin.ok) {
      return NextResponse.json({ error: fin.error || "Finalize failed" }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      orderId,
      paymentRef,
      alreadyPaid: Boolean(fin.alreadyPaid),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Webhook error" },
      { status: 500 }
    );
  }
}
