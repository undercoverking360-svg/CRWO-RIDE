import { NextResponse } from "next/server";
import { getCorsHeaders, getSupabaseAdmin } from "@/lib/razorpayServer";
import {
  fetchCashfreeOrderStatus,
  finalizeCashfreeOrderPayment,
} from "@/lib/cashfreeServer";

export const preferredRegion = ["bom1"];

export async function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: getCorsHeaders(req) });
}

function htmlPage(title: string, message: string, returnTo?: string, ok = true) {
  const safeUrl =
    returnTo && /^https:\/\/(ride\.crwo\.in|crwo-ride\.vercel\.app)/i.test(returnTo)
      ? returnTo
      : "";
  return new NextResponse(
    `<!doctype html>
<html>
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${title}</title>
  <style>
    body{margin:0;background:#020617;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:16px}
    .card{max-width:420px;width:100%;background:#0f172a;border:1px solid ${ok ? "#10b981" : "#ef4444"};border-radius:24px;padding:24px;text-align:center}
    h1{font-size:20px;margin:0 0 8px;color:${ok ? "#34d399" : "#f87171"}}
    p{font-size:13px;color:#cbd5e1;line-height:1.5;margin:0 0 18px}
    a,button{display:inline-block;background:#10b981;color:#020617;font-weight:800;font-size:13px;padding:12px 20px;border-radius:12px;text-decoration:none;border:0;cursor:pointer}
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${message}</p>
    ${safeUrl ? `<a href="${safeUrl}">Return to CRWO</a><script>setTimeout(function(){location.href=${JSON.stringify(safeUrl)};},1200);</script>` : `<button onclick="window.close()">Done • Return to CRWO App</button>`}
  </div>
</body>
</html>`,
    { status: ok ? 200 : 400, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const asJson = url.searchParams.get("format") === "json";
  const cors = getCorsHeaders(req);
  const reply = (ok: boolean, title: string, message: string, returnTo = "", extra: Record<string, unknown> = {}) =>
    asJson
      ? NextResponse.json({ ok, title, message, ...extra }, { status: ok ? 200 : 400, headers: cors })
      : htmlPage(title, message, returnTo, ok);

  try {
    const orderId = (
      url.searchParams.get("order_id") ||
      url.searchParams.get("link_id") ||
      ""
    ).trim();
    const returnTo = url.searchParams.get("returnTo") ?? "";

    if (!orderId) {
      return reply(false, "Missing Reference", "Payment order reference ID was missing.", returnTo);
    }

    const verify = await fetchCashfreeOrderStatus(orderId);
    if (!verify.ok) {
      return reply(
        false,
        "Verification Pending",
        "Could not confirm payment status with Cashfree right now. If money was debited, it will auto-sync shortly.",
        returnTo,
        { status: verify.status }
      );
    }

    if (verify.status !== "PAID") {
      return reply(
        false,
        "Payment Not Completed",
        `Current Cashfree status: ${verify.status || "PENDING"}. No amount was credited yet.`,
        returnTo,
        { status: verify.status }
      );
    }

    const admin = getSupabaseAdmin();
    const fin = await finalizeCashfreeOrderPayment(
      admin,
      orderId,
      verify.paymentRef,
      "cashfree_order_verified"
    );

    if (!fin.ok) {
      return reply(false, "Order Error", fin.error || "Could not finalize payment.", returnTo);
    }

    return reply(
      true,
      "✅ Payment Verified!",
      `Your CRWO payment (${verify.paymentRef}) has been verified via Cashfree and updated in real time.`,
      returnTo,
      { status: "PAID", paymentRef: verify.paymentRef, alreadyPaid: Boolean(fin.alreadyPaid) }
    );
  } catch (err) {
    return reply(
      false,
      "Verification Error",
      err instanceof Error ? err.message : "Could not verify payment.",
      ""
    );
  }
}
