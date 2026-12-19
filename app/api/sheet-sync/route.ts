import { NextResponse } from "next/server";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    const webhookUrl =
      process.env.GOOGLE_SHEET_WEBHOOK_URL ||
      process.env.SHEET_SYNC_WEBHOOK_URL ||
      "";

    if (!webhookUrl || !/^https?:\/\/.+/.test(webhookUrl)) {
      console.info(
        "[sheet-sync] Webhook URL not configured; payload logged locally:",
        JSON.stringify({
          target: body.target ?? "unknown",
          action: body.action ?? "event",
          rider_id: body.rider_id ?? null,
          kyc_status: body.kyc_status ?? null,
          timestamp: new Date().toISOString(),
        })
      );
      return NextResponse.json({
        ok: true,
        synced: false,
        reason: "webhook_not_configured",
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);

    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...body,
        synced_at: new Date().toISOString(),
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, synced: false, status: res.status },
        { status: 200 }
      );
    }

    return NextResponse.json({ ok: true, synced: true });
  } catch (err) {
    console.warn("[sheet-sync] Non-blocking sync warning:", err);
    return NextResponse.json({ ok: false, synced: false }, { status: 200 });
  }
}
