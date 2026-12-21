import { NextResponse } from "next/server";
import { authenticateBearerUser, getSupabaseAdmin } from "@/lib/razorpayServer";

const ADMIN_EMAIL = (process.env.NEXT_PUBLIC_ADMIN_EMAIL ?? "")
  .trim()
  .toLowerCase();

export async function GET(req: Request) {
  try {
    const admin = getSupabaseAdmin();
    const user = await authenticateBearerUser(req, admin);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { data: rows, error } = await admin
      .from("payment_history")
      .select("*")
      .order("paid_at", { ascending: false })
      .limit(100);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ payments: rows ?? [] });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load ledger." },
      { status: 500 }
    );
  }
}
