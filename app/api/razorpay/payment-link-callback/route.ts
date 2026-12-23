import { NextResponse } from "next/server";
import {
  getSupabaseAdmin,
  recordVerifiedPaymentAndApplyPlan,
  verifyPaymentLinkSignature,
} from "@/lib/razorpayServer";
import type { PaymentPurpose } from "@/lib/supabase";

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
    const keySecret = process.env.RAZORPAY_KEY_SECRET ?? "";
    if (!keySecret) {
      return htmlPage("Configuration Error", "Razorpay secret missing.", "", false);
    }

    const url = new URL(req.url);
    const paymentId = url.searchParams.get("razorpay_payment_id") ?? "";
    const linkId = url.searchParams.get("razorpay_payment_link_id") ?? "";
    const refId = url.searchParams.get("razorpay_payment_link_reference_id") ?? "";
    const status = url.searchParams.get("razorpay_payment_link_status") ?? "";
    const signature = url.searchParams.get("razorpay_signature") ?? "";
    const returnTo = url.searchParams.get("returnTo") ?? "";

    if (
      status !== "paid" ||
      !verifyPaymentLinkSignature(linkId, refId, status, paymentId, signature, keySecret)
    ) {
      return htmlPage(
        "Verification Failed",
        "Cryptographic signature check failed or payment was not completed.",
        returnTo,
        false
      );
    }

    const admin = getSupabaseAdmin();
    const { data: orderRow } = await admin
      .from("razorpay_orders")
      .select("*")
      .eq("id", linkId)
      .maybeSingle();

    if (!orderRow) {
      return htmlPage("Order Not Found", "Payment link order record not found.", returnTo, false);
    }

    if (orderRow.status !== "paid") {
      const { data: claimedOrder } = await admin
        .from("razorpay_orders")
        .update({ status: "paid" })
        .eq("id", linkId)
        .eq("status", "created")
        .select("*")
        .maybeSingle();

      if (claimedOrder) {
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
              utr_no: paymentId,
              note: "Deposited via Razorpay by Rider",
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
            paymentId,
            signature
          );
        }
      }
    }

    return htmlPage(
      "✅ Payment Verified!",
      `Your payment (${paymentId}) has been cryptographically verified and added to your CRWO Payment History.`,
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
