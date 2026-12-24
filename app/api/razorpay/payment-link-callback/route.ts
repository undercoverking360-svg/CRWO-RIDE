import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/razorpayServer";
import {
  fetchCashfreeLinkStatus,
  finalizeCashfreeLinkPayment,
} from "@/lib/cashfreeServer";

export const preferredRegion = ["bom1"];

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
  try {
    const url = new URL(req.url);
    const linkId = (
      url.searchParams.get("link_id") ||
      url.searchParams.get("cf_link_id") ||
      ""
    ).trim();
    const returnTo = url.searchParams.get("returnTo") ?? "";

    if (!linkId) {
      return htmlPage("Missing Reference", "Payment link reference ID was missing.", returnTo, false);
    }

    // Authoritative server-to-server verification directly with Cashfree API
    const verify = await fetchCashfreeLinkStatus(linkId);
    if (!verify.ok) {
      return htmlPage(
        "Verification Pending",
        "Could not confirm payment status with Cashfree right now. If money was debited, it will auto-sync shortly.",
        returnTo,
        false
      );
    }

    if (verify.status !== "PAID") {
      return htmlPage(
        "Payment Not Completed",
        `Current Cashfree status: ${verify.status || "PENDING"}. No amount was credited yet.`,
        returnTo,
        false
      );
    }

    const admin = getSupabaseAdmin();
    const fin = await finalizeCashfreeLinkPayment(
      admin,
      linkId,
      verify.paymentRef,
      "cashfree_api_verified"
    );

    if (!fin.ok) {
      return htmlPage("Order Error", fin.error || "Could not finalize payment.", returnTo, false);
    }

    return htmlPage(
      "✅ Payment Verified!",
      `Your CRWO payment (${verify.paymentRef}) has been verified via Cashfree and updated in real time.`,
      returnTo,
      true
    );
  } catch (err) {
    return htmlPage(
      "Verification Error",
      err instanceof Error ? err.message : "Could not verify payment.",
      "",
      false
    );
  }
}
