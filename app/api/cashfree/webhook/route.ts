import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/razorpayServer";
import {
  fetchCashfreeLinkStatus,
  finalizeCashfreeLinkPayment,
  getCashfreeConfig,
  verifyCashfreeWebhookSignature,
} from "@/lib/cashfreeServer";

export const preferredRegion = ["bom1"];

export async function GET() {
  return NextResponse.json({ ok: true, service: "CRWO Cashfree Webhook" });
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
        link_id?: string;
        link_status?: string;
        cf_link_id?: string | number;
        order?: { order_id?: string; cf_order_id?: string | number; order_status?: string };
        payment?: { cf_payment_id?: string | number; payment_status?: string };
      };
    };

    const linkId = String(payload?.data?.link_id ?? "").trim();
    const linkStatus = String(payload?.data?.link_status ?? "").toUpperCase();
    const orderStatus = String(payload?.data?.order?.order_status ?? "").toUpperCase();
    const payStatus = String(payload?.data?.payment?.payment_status ?? "").toUpperCase();

    if (!linkId) {
      return NextResponse.json({ ok: true, ignored: "No link_id in payload" });
    }

    const isPaidEvent =
      linkStatus === "PAID" ||
      orderStatus === "PAID" ||
      payStatus === "SUCCESS" ||
      payload.type === "PAYMENT_LINK_EVENT";

    if (!isPaidEvent) {
      return NextResponse.json({ ok: true, ignored: linkStatus || payload.type || "non_paid" });
    }

    // Double-check authoritatively via Cashfree API
    const check = await fetchCashfreeLinkStatus(linkId);
    if (!check.ok || check.status !== "PAID") {
      return NextResponse.json({ ok: true, status: check.status });
    }

    const paymentRef = payload?.data?.payment?.cf_payment_id
      ? `cf_${String(payload.data.payment.cf_payment_id)}`
      : check.paymentRef;

    const admin = getSupabaseAdmin();
    const fin = await finalizeCashfreeLinkPayment(
      admin,
      linkId,
      paymentRef,
      signature.slice(0, 64) || "cashfree_webhook_verified"
    );

    if (!fin.ok) {
      return NextResponse.json({ error: fin.error || "Finalize failed" }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      linkId,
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
