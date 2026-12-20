import { NextResponse } from "next/server";

const DEFAULT_SUPPORT_EMAIL = "crwosupport@gmail.com";

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      mode?: "contact" | "reply";
      name?: string;
      email?: string;
      topic?: string;
      message?: string;
      toEmail?: string;
      subject?: string;
      replyText?: string;
      ticketId?: string;
    };

    const webhookUrl = (
      process.env.GOOGLE_SHEET_WEBHOOK_URL ||
      process.env.SHEET_SYNC_WEBHOOK_URL ||
      ""
    ).trim();

    if (body.mode === "reply") {
      const toEmail = (body.toEmail ?? "").trim();
      const replyText = (body.replyText ?? "").trim();
      const subject = (body.subject ?? "CRWO Support Reply").trim();
      if (!toEmail || !replyText) {
        return NextResponse.json(
          { ok: false, error: "Recipient email and reply message are required." },
          { status: 400 }
        );
      }
      if (/^https?:\/\/.+/.test(webhookUrl)) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        await fetch(webhookUrl, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            target: "contact",
            to: toEmail,
            name: "CRWO Admin",
            email: DEFAULT_SUPPORT_EMAIL,
            topic: subject,
            message: replyText,
            ticket_id: body.ticketId ?? "",
            received_at: new Date().toISOString(),
          }),
          redirect: "follow",
          signal: controller.signal,
        }).catch(() => {});
        clearTimeout(timer);
      }
      return NextResponse.json({ ok: true, repliedTo: toEmail });
    }

    const name = (body.name ?? "").trim();
    const email = (body.email ?? "").trim();
    const topic = (body.topic ?? "General Support").trim() || "General Support";
    const message = (body.message ?? "").trim();

    if (!name || !email || !message) {
      return NextResponse.json(
        { ok: false, error: "Name, email, and message are required." },
        { status: 400 }
      );
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { ok: false, error: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    const toEmail =
      (process.env.ADMIN_CONTACT_EMAIL ?? "").trim() || DEFAULT_SUPPORT_EMAIL;

    if (!/^https?:\/\/.+/.test(webhookUrl)) {
      return NextResponse.json(
        {
          ok: false,
          error: "Gmail webhook URL is not configured in .env.local.",
        },
        { status: 500 }
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);

    const hookRes = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        target: "contact",
        to: toEmail,
        name,
        email,
        topic,
        message,
        received_at: new Date().toISOString(),
      }),
      redirect: "follow",
      signal: controller.signal,
    });
    clearTimeout(timer);

    // Best-effort save into Supabase support_messages for Admin Inbox
    let savedToDb = false;
    const sbUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
    const sbKey = (
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      ""
    ).trim();
    if (sbUrl && sbKey) {
      const dbRes = await fetch(`${sbUrl}/rest/v1/support_messages`, {
        method: "POST",
        headers: {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          sender_role: "guest",
          name,
          email,
          topic,
          message,
          status: "open",
        }),
      }).catch(() => null);
      if (dbRes && dbRes.ok) savedToDb = true;
    }

    if (!hookRes.ok) {
      console.warn(
        `[contact] Google Apps Script returned HTTP ${hookRes.status}`
      );
      return NextResponse.json(
        {
          ok: false,
          emailSent: false,
          status: hookRes.status,
          error:
            hookRes.status === 403
              ? "Google Apps Script access is blocked (403). Please set 'Who has access' to 'Anyone' in Deploy -> Manage deployments."
              : `Email webhook failed (HTTP ${hookRes.status}).`,
        },
        { status: 502 }
      );
    }

    const rawText = await hookRes.text().catch(() => "");
    let parsedOk = true;
    try {
      const json = JSON.parse(rawText) as { ok?: boolean };
      if (typeof json.ok === "boolean") parsedOk = json.ok;
    } catch {
      // Apps Script may occasionally return HTML/text; treat 2xx as success unless error page
      if (rawText.includes("Access Denied") || rawText.includes("Sign in")) {
        parsedOk = false;
      }
    }

    if (!parsedOk) {
      return NextResponse.json(
        {
          ok: false,
          emailSent: false,
          error:
            "Google Apps Script returned an error or permission prompt. Verify deployment access is 'Anyone'.",
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      to: toEmail,
      savedToDb,
      emailSent: true,
      deliveryMethod: "webhook",
    });
  } catch (err) {
    console.error("[contact] Unexpected error:", err);
    return NextResponse.json(
      { ok: false, error: "Could not send message. Please try again." },
      { status: 500 }
    );
  }
}
