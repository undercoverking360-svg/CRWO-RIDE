import { NextResponse } from "next/server";

export const preferredRegion = ["bom1"];

function escAttr(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c)
  );
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const sessionId = (url.searchParams.get("session") ?? "").trim();
  const orderId = (url.searchParams.get("order_id") ?? "").trim();
  const amount = (url.searchParams.get("amt") ?? "").trim();
  const mode = (url.searchParams.get("mode") ?? "production").trim() === "sandbox" ? "sandbox" : "production";
  const label = (url.searchParams.get("label") ?? "CRWO Secure Payment").trim();

  if (!sessionId || !orderId) {
    return new NextResponse(
      `<!doctype html><html><body style="background:#020617;color:#f87171;font-family:system-ui;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;text-align:center;"><div><h2>Invalid Payment Link</h2><p style="color:#94a3b8;">Missing session or order reference. Please go back and try again.</p></div></body></html>`,
      { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>CRWO Secure Checkout</title>
  <script src="https://sdk.cashfree.com/js/v3/cashfree.js"></script>
  <style>
    *{box-sizing:border-box}
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#020617;color:#f8fafc;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:16px}
    .card{width:100%;max-width:420px;background:#0f172a;border:1px solid rgba(16,185,129,0.45);border-radius:24px;padding:28px 22px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,0.6)}
    .logo{width:52px;height:52px;border-radius:50%;background:#10b981;color:#020617;font-size:26px;font-weight:900;display:inline-flex;align-items:center;justify-content:center;margin-bottom:12px}
    h1{margin:0;font-size:20px;font-weight:900;letter-spacing:-0.01em}
    .sub{margin:6px 0 18px;font-size:12px;color:#94a3b8}
    .amt{font-size:32px;font-weight:900;color:#34d399;font-family:ui-monospace,monospace;margin:8px 0 4px}
    .oid{font-size:10px;color:#64748b;font-family:ui-monospace,monospace;margin-bottom:20px;word-break:break-all}
    .btn{width:100%;border:0;border-radius:14px;background:#10b981;color:#020617;font-weight:900;font-size:15px;padding:14px 18px;cursor:pointer}
    .btn:disabled{opacity:0.6}
    .spin{width:28px;height:28px;border:3px solid rgba(16,185,129,0.25);border-top-color:#10b981;border-radius:50%;animation:s 0.8s linear infinite;margin:0 auto 12px}
    @keyframes s{to{transform:rotate(360deg)}}
    .err{margin-top:12px;font-size:12px;color:#fca5a5}
    .foot{margin-top:16px;font-size:10px;color:#64748b}
  </style>
</head>
<body>
  <div class="card">
    <div class="logo">⚡</div>
    <h1>CRWO Secure Payment</h1>
    <p class="sub">${escAttr(label)}</p>
    ${amount ? `<div class="amt">₹${escAttr(amount)}</div>` : ""}
    <div class="oid">Order: ${escAttr(orderId)}</div>
    <div id="spinner"><div class="spin"></div><p class="sub" style="margin:0">Opening Cashfree Checkout...</p></div>
    <button id="payBtn" class="btn" style="display:none">Pay Securely with Cashfree</button>
    <p id="err" class="err"></p>
    <p class="foot">🔒 Secured by Cashfree Payments • CRWO Official</p>
  </div>
  <script>
    (function () {
      var sessionId = ${JSON.stringify(sessionId)};
      var mode = ${JSON.stringify(mode)};
      var payBtn = document.getElementById("payBtn");
      var spinner = document.getElementById("spinner");
      var errEl = document.getElementById("err");

      function openCheckout() {
        errEl.textContent = "";
        try {
          if (typeof window.Cashfree !== "function") {
            throw new Error("Cashfree SDK failed to load. Please refresh.");
          }
          var cf = window.Cashfree({ mode: mode });
          cf.checkout({
            paymentSessionId: sessionId,
            redirectTarget: "_self"
          }).then(function (result) {
            if (result && result.error) {
              spinner.style.display = "none";
              payBtn.style.display = "block";
              errEl.textContent = result.error.message || "Payment cancelled or failed. Tap to retry.";
            }
          });
        } catch (e) {
          spinner.style.display = "none";
          payBtn.style.display = "block";
          errEl.textContent = (e && e.message) || "Unable to open checkout.";
        }
      }

      payBtn.onclick = openCheckout;
      setTimeout(openCheckout, 250);
    })();
  </script>
</body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
