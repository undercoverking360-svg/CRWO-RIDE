import { NextResponse } from "next/server";
import {
  authenticateBearerUser,
  getCorsHeaders,
  getSupabaseAdmin,
} from "@/lib/razorpayServer";

const ADMIN_EMAIL = (process.env.NEXT_PUBLIC_ADMIN_EMAIL ?? "")
  .trim()
  .toLowerCase();

export async function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: getCorsHeaders(req) });
}

export async function GET(req: Request) {
  const cors = getCorsHeaders(req);
  const json = (body: unknown, status = 200) =>
    NextResponse.json(body, { status, headers: cors });
  try {
    const admin = getSupabaseAdmin();
    const user = await authenticateBearerUser(req, admin);
    if (!user) {
      return json({ error: "Unauthorized" }, 401);
    }

    const { data: prof } = await admin
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();

    const isAdmin =
      prof?.role === "admin" ||
      (ADMIN_EMAIL !== "" && (user.email ?? "").trim().toLowerCase() === ADMIN_EMAIL);

    if (!isAdmin) {
      return json({ error: "Forbidden" }, 403);
    }

    const { data: rows, error } = await admin
      .from("payment_history")
      .select("*")
      .order("paid_at", { ascending: false })
      .limit(100);

    if (error) {
      return json({ error: error.message }, 500);
    }

    return json({ payments: rows ?? [] });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : "Failed to load ledger." },
      500
    );
  }
}
