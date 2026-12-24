"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BadgeCheck,
  Ban,
  Car,
  Check,
  Clock,
  ExternalLink,
  Eye,
  FileCheck2,
  IndianRupee,
  Loader2,
  Mail,
  Megaphone,
  Radio,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import AppHeader from "@/components/AppHeader";
import AdminSupportInbox from "@/components/AdminSupportInbox";
import FoodAdminSection from "@/components/FoodAdminSection";
import AuthPanel from "@/components/AuthPanel";
import { useLanguage } from "@/components/LanguageProvider";
import {
  DEFAULT_WELCOME_TICKER,
  type SiteAnnouncement,
} from "@/lib/announcement";
import { LANGUAGES, getVehicleLabel, type LangCode } from "@/lib/i18n";
import {
  DEFAULT_RATE_CARDS,
  VEHICLE_META,
  isSupabaseConfigured,
  supabase,
  type ContactMessage,
  type KycStatus,
  type PaymentHistoryRow,
  type Profile,
  type RateCard,
  type Ride,
  type RiderKyc,
  type VehicleType,
} from "@/lib/supabase";
import {
  createKycSignedUrl,
  formatIndianDate,
  syncSheetNonBlocking,
} from "@/lib/kyc";

const STATUS_BADGE: Record<string, string> = {
  searching: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  accepted: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  arrived: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  started: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  completed: "bg-emerald-500/20 text-emerald-200 border-emerald-500/40",
  cancelled: "bg-red-500/15 text-red-300 border-red-500/30",
};

interface DocPreviewState {
  title: string;
  riderName: string;
  url: string;
  isPdf: boolean;
}

const ADMIN_EMAIL = (process.env.NEXT_PUBLIC_ADMIN_EMAIL ?? "")
  .trim()
  .toLowerCase();

function checkAdminAccess(prof: Profile, email?: string | null): boolean {
  if (prof.role === "admin") return true;
  if (ADMIN_EMAIL && email && email.trim().toLowerCase() === ADMIN_EMAIL) {
    return true;
  }
  return false;
}

export default function AdminPage() {
  const { t } = useLanguage();
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [userEmail, setUserEmail] = useState<string>("");

  const [owners, setOwners] = useState<Profile[]>([]);
  const [kycRows, setKycRows] = useState<RiderKyc[]>([]);
  const [contactMsgs, setContactMsgs] = useState<ContactMessage[]>([]);
  const [rides, setRides] = useState<Ride[]>([]);
  const [rateCards, setRateCards] =
    useState<Record<VehicleType, RateCard>>(DEFAULT_RATE_CARDS);

  const [opsTab, setOpsTab] = useState<"bike" | "parcel" | "food" | "grocery" | "others">("bike");
  const [parcelOrders, setParcelOrders] = useState<Record<string, any>[]>([]);
  const [groceryOrders, setGroceryOrders] = useState<Record<string, any>[]>([]);
  const [kycTab, setKycTab] = useState<KycStatus>("pending");
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [kycBusyId, setKycBusyId] = useState<string | null>(null);
  const [docLoadingKey, setDocLoadingKey] = useState<string | null>(null);
  const [docPreview, setDocPreview] = useState<DocPreviewState | null>(null);

  const [savingRate, setSavingRate] = useState<VehicleType | null>(null);
  const [savedRate, setSavedRate] = useState<VehicleType | null>(null);
  const [tickerDraft, setTickerDraft] = useState("");
  const [tickerLang, setTickerLang] = useState<"all" | LangCode>("all");
  const [tickerData, setTickerData] = useState<SiteAnnouncement | null>(null);
  const [tickerBusy, setTickerBusy] = useState(false);
  const [togglingOwner, setTogglingOwner] = useState<string | null>(null);
  const [togglingBillingId, setTogglingBillingId] = useState<string | null>(null);
  const [paymentsLedger, setPaymentsLedger] = useState<PaymentHistoryRow[]>([]);
  const [totalCustomersCount, setTotalCustomersCount] = useState<number>(0);
  const [riderSearch, setRiderSearch] = useState("");
  const [riderStateFilter, setRiderStateFilter] = useState("all");
  const [riderCityFilter, setRiderCityFilter] = useState("all");
  const [riderStatusFilter, setRiderStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setRefreshing(true);
    setError(null);

    try {
      const [ownersRes, kycRes, ridesRes, ratesRes, msgRes, tickerRes, custCountRes, parcelRes, groceryRes] =
        await Promise.all([
          supabase
            .from("profiles")
            .select("*")
            .eq("role", "rider")
            .order("created_at", { ascending: false }),
          supabase
            .from("rider_kyc")
            .select("*")
            .order("submitted_at", { ascending: false }),
          supabase
            .from("rides")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(30),
          supabase.from("rate_cards").select("*"),
          supabase
            .from("contact_messages")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(30),
          supabase
            .from("site_settings")
            .select("*")
            .eq("id", "announcement")
            .maybeSingle(),
          supabase
            .from("profiles")
            .select("id", { count: "exact", head: true })
            .eq("role", "customer"),
          supabase
            .from("parcel_orders")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(100),
          supabase
            .from("commerce_orders")
            .select("*")
            .eq("order_type", "grocery")
            .order("created_at", { ascending: false })
            .limit(100),
        ]);
      if (typeof custCountRes.count === "number") {
        setTotalCustomersCount(custCountRes.count);
      }
      if (parcelRes.data) setParcelOrders(parcelRes.data as Record<string, any>[]);
      if (groceryRes.data) setGroceryOrders(groceryRes.data as Record<string, any>[]);

      if (ownersRes.error) throw ownersRes.error;
      if (ridesRes.error) throw ridesRes.error;

      if (ownersRes.data) setOwners(ownersRes.data as Profile[]);
      if (kycRes.data) setKycRows(kycRes.data as RiderKyc[]);
      if (ridesRes.data) setRides(ridesRes.data as Ride[]);
      if (!msgRes.error && msgRes.data) {
        setContactMsgs(msgRes.data as ContactMessage[]);
      }
      if (!tickerRes.error) {
        const ann = (tickerRes.data as SiteAnnouncement) ?? null;
        setTickerData(ann);
        setTickerDraft(ann?.ticker_message ?? "");
      }
      try {
        const { data: sessData } = await supabase.auth.getSession();
        const token = sessData.session?.access_token;
        if (token) {
          const ledRes = await fetch("/api/razorpay/admin-ledger", {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (ledRes.ok) {
            const ledJson = (await ledRes.json()) as { payments?: PaymentHistoryRow[] };
            setPaymentsLedger(ledJson.payments ?? []);
          }
        }
      } catch {
        // Non-blocking ledger fetch
      }
      if (ratesRes.data && ratesRes.data.length > 0) {
        const next: Record<VehicleType, RateCard> = { ...DEFAULT_RATE_CARDS };
        for (const row of ratesRes.data as RateCard[]) {
          if (row.vehicle_type in next) {
            next[row.vehicle_type] = {
              vehicle_type: row.vehicle_type,
              base_fare: Number(row.base_fare),
              per_km_rate: Number(row.per_km_rate),
              min_fare: Number(row.min_fare),
            };
          }
        }
        setRateCards(next);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Dashboard load nahi hua."
      );
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    async function init() {
      if (!isSupabaseConfigured) {
        if (mounted) setAuthLoading(false);
        return;
      }

      const { data: sessionData } = await supabase.auth.getSession();
      const user = sessionData.session?.user;
      if (!user) {
        if (mounted) setAuthLoading(false);
        return;
      }

      const { data: prof } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();

      if (mounted && prof) {
        const p = prof as Profile;
        const emailVal = user.email ?? "";
        setProfile(p);
        setUserEmail(emailVal);
        if (checkAdminAccess(p, emailVal)) {
          await loadDashboard();
        }
      }
      if (mounted) setAuthLoading(false);
    }
    init();
    return () => {
      mounted = false;
    };
  }, [loadDashboard]);

  const isAuthorizedAdmin = profile
    ? checkAdminAccess(profile, userEmail)
    : false;

  // Realtime monitor for rides, owners, and rider_kyc (only for authorized admin)
  useEffect(() => {
    if (!profile || !isAuthorizedAdmin || !isSupabaseConfigured) return;

    const channel = supabase
      .channel("admin-live-monitor")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rides" },
        () => {
          void loadDashboard();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "profiles" },
        () => {
          void loadDashboard();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "rider_kyc" },
        () => {
          void loadDashboard();
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "contact_messages" },
        () => {
          void loadDashboard();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [profile, isAuthorizedAdmin, loadDashboard]);

  const ownersById = useMemo(() => {
    const map = new Map<string, Profile>();
    for (const o of owners) map.set(o.id, o);
    return map;
  }, [owners]);

  const kycCounts = useMemo(() => {
    return {
      pending: kycRows.filter((r) => r.kyc_status === "pending").length,
      approved: kycRows.filter((r) => r.kyc_status === "approved").length,
      rejected: kycRows.filter((r) => r.kyc_status === "rejected").length,
    };
  }, [kycRows]);

  const filteredKyc = useMemo(
    () => kycRows.filter((r) => r.kyc_status === kycTab),
    [kycRows, kycTab]
  );

  async function handleViewDoc(
    riderId: string,
    riderName: string,
    label: string,
    path: string
  ) {
    const key = `${riderId}-${label}`;
    setDocLoadingKey(key);
    setError(null);
    try {
      const signedUrl = await createKycSignedUrl(path, 60);
      const isPdf = path.toLowerCase().endsWith(".pdf");
      setDocPreview({
        title: label,
        riderName,
        url: signedUrl,
        isPdf,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Document preview failed."
      );
    } finally {
      setDocLoadingKey(null);
    }
  }

  async function handleApproveKyc(kyc: RiderKyc) {
    setKycBusyId(kyc.rider_id);
    setError(null);
    const nowIso = new Date().toISOString();
    const owner = ownersById.get(kyc.rider_id);

    try {
      const [{ error: kycErr }, { error: profErr }] = await Promise.all([
        supabase
          .from("rider_kyc")
          .update({
            kyc_status: "approved",
            rejection_reason: null,
            reviewed_at: nowIso,
            updated_at: nowIso,
          })
          .eq("rider_id", kyc.rider_id),
        supabase
          .from("profiles")
          .update({ is_verified: true })
          .eq("id", kyc.rider_id),
      ]);

      if (kycErr) throw kycErr;
      if (profErr) throw profErr;

      // Update local state immediately
      setKycRows((prev) =>
        prev.map((row) =>
          row.rider_id === kyc.rider_id
            ? {
                ...row,
                kyc_status: "approved",
                rejection_reason: null,
                reviewed_at: nowIso,
                updated_at: nowIso,
              }
            : row
        )
      );
      setOwners((prev) =>
        prev.map((o) =>
          o.id === kyc.rider_id ? { ...o, is_verified: true } : o
        )
      );

      // Non-blocking sheet sync
      syncSheetNonBlocking({
        target: "rider",
        action: "kyc_approved",
        rider_id: kyc.rider_id,
        full_name: kyc.full_name,
        father_name: kyc.father_name,
        dob: kyc.dob,
        phone: owner?.phone ?? "",
        vehicle_type: owner?.vehicle_type ?? "",
        vehicle_number: owner?.vehicle_number ?? kyc.rc_number,
        upi_id: owner?.upi_id ?? "",
        aadhaar_number: kyc.aadhaar_number,
        pan_number: kyc.pan_number,
        rc_number: kyc.rc_number,
        dl_number: kyc.dl_number ?? "",
        insurance_number: kyc.insurance_number ?? "",
        puc_number: kyc.puc_number ?? "",
        optional_docs_due_at: kyc.optional_docs_due_at,
        kyc_status: "approved",
        reviewed_at: nowIso,
      });

      showToast(`✅ ${kyc.full_name} ka KYC approve ho gaya!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approve KYC failed.");
    } finally {
      setKycBusyId(null);
    }
  }

  async function handleRejectKyc(kyc: RiderKyc) {
    const reason = rejectionReason.trim();
    if (!reason) {
      setError("Kripya reject karne ka reason likhein.");
      return;
    }

    setKycBusyId(kyc.rider_id);
    setError(null);
    const nowIso = new Date().toISOString();
    const owner = ownersById.get(kyc.rider_id);

    try {
      const [{ error: kycErr }, { error: profErr }] = await Promise.all([
        supabase
          .from("rider_kyc")
          .update({
            kyc_status: "rejected",
            rejection_reason: reason,
            reviewed_at: nowIso,
            updated_at: nowIso,
          })
          .eq("rider_id", kyc.rider_id),
        supabase
          .from("profiles")
          .update({ is_verified: false, is_online: false })
          .eq("id", kyc.rider_id),
      ]);

      if (kycErr) throw kycErr;
      if (profErr) throw profErr;

      setKycRows((prev) =>
        prev.map((row) =>
          row.rider_id === kyc.rider_id
            ? {
                ...row,
                kyc_status: "rejected",
                rejection_reason: reason,
                reviewed_at: nowIso,
                updated_at: nowIso,
              }
            : row
        )
      );
      setOwners((prev) =>
        prev.map((o) =>
          o.id === kyc.rider_id
            ? { ...o, is_verified: false, is_online: false }
            : o
        )
      );

      syncSheetNonBlocking({
        target: "rider",
        action: "kyc_rejected",
        rider_id: kyc.rider_id,
        full_name: kyc.full_name,
        phone: owner?.phone ?? "",
        vehicle_type: owner?.vehicle_type ?? "",
        vehicle_number: owner?.vehicle_number ?? kyc.rc_number,
        upi_id: owner?.upi_id ?? "",
        kyc_status: "rejected",
        rejection_reason: reason,
        reviewed_at: nowIso,
      });

      setRejectingId(null);
      setRejectionReason("");
      showToast(`❌ ${kyc.full_name} ka KYC reject kar diya gaya.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reject KYC failed.");
    } finally {
      setKycBusyId(null);
    }
  }

  async function handleSaveRate(v: VehicleType) {
    setSavingRate(v);
    setSavedRate(null);
    setError(null);
    const card = rateCards[v];

    const { error: upsertErr } = await supabase.from("rate_cards").upsert(
      {
        vehicle_type: v,
        base_fare: Number(card.base_fare),
        per_km_rate: Number(card.per_km_rate),
        min_fare: Number(card.min_fare),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "vehicle_type" }
    );

    if (upsertErr) {
      setError(upsertErr.message);
    } else {
      setSavedRate(v);
      setTimeout(() => setSavedRate(null), 2000);
    }
    setSavingRate(null);
  }

  async function handleToggleOwnerVerify(owner: Profile) {
    setTogglingOwner(owner.id);
    setError(null);
    const nextVerified = !owner.is_verified;

    const { error: updateErr } = await supabase
      .from("profiles")
      .update({
        is_verified: nextVerified,
        is_online: nextVerified ? owner.is_online : false,
      })
      .eq("id", owner.id);

    if (updateErr) {
      setError(updateErr.message);
    } else {
      setOwners((prev) =>
        prev.map((o) =>
          o.id === owner.id
            ? {
                ...o,
                is_verified: nextVerified,
                is_online: nextVerified ? o.is_online : false,
              }
            : o
        )
      );
    }
    setTogglingOwner(null);
  }

  async function handleToggleMsgStatus(msg: ContactMessage) {
    const nextStatus: "new" | "resolved" =
      msg.status === "new" ? "resolved" : "new";
    const { error: updateErr } = await supabase
      .from("contact_messages")
      .update({ status: nextStatus })
      .eq("id", msg.id);

    if (!updateErr) {
      setContactMsgs((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, status: nextStatus } : m))
      );
    }
  }

  async function handleSaveTicker() {
    const clean = tickerDraft.trim();
    if (!clean) {
      setError("Please enter an announcement message.");
      return;
    }
    setTickerBusy(true);
    setError(null);
    const existingI18n: Partial<Record<LangCode, string>> = {
      ...(tickerData?.ticker_i18n ?? {}),
    };
    const payload: SiteAnnouncement = {
      id: "announcement",
      ticker_message:
        tickerLang === "all" ? clean : (tickerData?.ticker_message ?? null),
      ticker_i18n:
        tickerLang === "all"
          ? existingI18n
          : { ...existingI18n, [tickerLang]: clean },
      updated_at: new Date().toISOString(),
    };

    const { data, error: saveErr } = await supabase
      .from("site_settings")
      .upsert(payload, { onConflict: "id" })
      .select("*")
      .single();

    if (saveErr) {
      setError(saveErr.message);
    } else if (data) {
      setTickerData(data as SiteAnnouncement);
      showToast("Announcement ticker updated live!");
    }
    setTickerBusy(false);
  }

  async function handleResetTicker() {
    setTickerBusy(true);
    setError(null);
    const { error: delErr } = await supabase
      .from("site_settings")
      .delete()
      .eq("id", "announcement");

    if (delErr) {
      setError(delErr.message);
    } else {
      setTickerData(null);
      setTickerDraft("");
      setTickerLang("all");
      showToast("Reset to default Welcome message (all 8 languages)!");
    }
    setTickerBusy(false);
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
    setProfile(null);
    setUserEmail("");
  }

  const onlineNow = owners.filter((o) => o.is_online && o.is_verified).length;
  const activeRidesCount = rides.filter((r) =>
    ["searching", "accepted", "arrived", "started"].includes(r.status)
  ).length;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <AppHeader
        userName={profile?.full_name}
        onSignOut={profile ? handleSignOut : undefined}
      />

      <main className="mx-auto max-w-5xl px-4 pb-16 pt-6 space-y-6">
        {authLoading ? (
          <div className="flex flex-col items-center justify-center py-24 text-slate-400">
            <Loader2 className="mb-3 h-7 w-7 animate-spin text-emerald-400" />
            <p className="text-sm">{t.loading}</p>
          </div>
        ) : !profile ? (
          <AuthPanel
            defaultRole="customer"
            allowRoleSwitch={false}
            hideSignup={true}
            title={t.authAdminTitle}
            subtitle={t.authAdminSubtitle}
            footerNote={t.authAdminFooter}
            onAuthenticated={async (prof, email) => {
              const emailVal = email ?? "";
              setProfile(prof);
              setUserEmail(emailVal);
              if (checkAdminAccess(prof, emailVal)) {
                await loadDashboard();
              }
            }}
          />
        ) : !isAuthorizedAdmin ? (
          <div className="mx-auto max-w-md rounded-3xl border border-red-500/35 bg-slate-900/90 p-6 text-center shadow-xl space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/15 text-red-400">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white">
                {t.admAccessDenied}
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                {t.admSignedInAs}{" "}
                <strong className="text-slate-200">
                  {userEmail || profile.full_name}
                </strong>{" "}
                (<code className="text-amber-300">{profile.role}</code>).
              </p>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-950 p-3.5 text-center text-xs text-slate-300">
              <p>{t.admPromoteHint}</p>
              <a
                href="mailto:crwosupport@gmail.com"
                className="mt-1.5 inline-block font-semibold text-emerald-400 hover:underline"
              >
                crwosupport@gmail.com
              </a>
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              className="w-full rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-white hover:bg-slate-700"
            >
              {t.admSignOutSwitch}
            </button>
          </div>
        ) : (
          <>
            {/* Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-black tracking-tight text-white">
                  {t.admTitle}
                </h1>
                <p className="text-xs text-slate-400">{t.admSubtitle}</p>
              </div>
              <button
                type="button"
                onClick={loadDashboard}
                disabled={refreshing}
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/20"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                />
                {t.refresh}
              </button>
            </div>

            {toast && (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-4 py-2.5 text-xs font-semibold text-emerald-200">
                {toast}
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
                {error}
              </div>
            )}

            {/* Live Stats */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                {
                  label: "Total Customers",
                  value: totalCustomersCount,
                  icon: Users,
                  tone: "text-sky-300",
                },
                {
                  label: "Total Riders",
                  value: owners.length,
                  icon: Car,
                  tone: "text-white",
                },
                {
                  label: "Active Riders",
                  value: owners.filter((o) => o.is_verified).length,
                  icon: BadgeCheck,
                  tone: "text-emerald-400",
                },
                {
                  label: "Inactive Riders",
                  value: owners.filter((o) => !o.is_verified).length,
                  icon: Ban,
                  tone: "text-red-300",
                },
                {
                  label: t.admStatOnline,
                  value: onlineNow,
                  icon: Radio,
                  tone: "text-emerald-300",
                },
                {
                  label: t.admStatPendingKyc,
                  value: kycCounts.pending,
                  icon: Clock,
                  tone: "text-amber-300",
                },
                {
                  label: t.admStatRidesComm,
                  value: `${rides.length} (${activeRidesCount}) • ₹0`,
                  icon: IndianRupee,
                  tone: "text-emerald-400",
                },
              ].map((stat) => {
                const Icon = stat.icon;
                return (
                  <div
                    key={stat.label}
                    className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4"
                  >
                    <div className="flex items-center justify-between text-slate-400">
                      <span className="text-[11px] font-medium">
                        {stat.label}
                      </span>
                      <Icon className="h-4 w-4 text-emerald-400" />
                    </div>
                    <p className={`mt-2 text-lg font-black ${stat.tone}`}>
                      {stat.value}
                    </p>
                  </div>
                );
              })}
            </section>

            {/* Segmented Operations Tabs: Bike | Parcel | Food | Grocery | Others */}
            <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-800 bg-slate-900/90 p-2">
              {([
                ["bike", "🏍️ Bike"],
                ["parcel", "📦 Parcel"],
                ["food", "🍔 Food"],
                ["grocery", "🛒 Grocery"],
                ["others", "⚙️ Others"],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setOpsTab(key)}
                  className={`flex-1 min-w-[96px] rounded-xl px-3 py-2.5 text-xs font-black transition ${
                    opsTab === key
                      ? key === "food"
                        ? "bg-amber-400 text-slate-950"
                        : key === "parcel"
                          ? "bg-sky-400 text-slate-950"
                          : "bg-emerald-500 text-slate-950"
                      : "border border-slate-800 bg-slate-950 text-slate-300 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {opsTab === "parcel" && (
              <section className="rounded-3xl border border-sky-500/30 bg-slate-900/85 p-5 space-y-4">
                <h2 className="text-lg font-black text-sky-300">📦 Parcel Operations ({parcelOrders.length})</h2>
                {parcelOrders.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">No parcel orders yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[900px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                          <th className="pb-2 pr-3">ID</th>
                          <th className="pb-2 pr-3">Sender / Receiver</th>
                          <th className="pb-2 pr-3">Vehicle</th>
                          <th className="pb-2 pr-3">Dist / Fare</th>
                          <th className="pb-2 pr-3">OTPs (P/D)</th>
                          <th className="pb-2 pr-3">Status</th>
                          <th className="pb-2 pr-3">Cancel Reason</th>
                          <th className="pb-2">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {parcelOrders.map((po) => {
                          const isDone = po.status === "delivered" || po.status === "completed";
                          const isCanc = po.status === "cancelled";
                          return (
                            <tr key={String(po.id)} className="hover:bg-slate-800/30">
                              <td className="py-2.5 pr-3 font-mono text-sky-300">#{String(po.id).slice(0, 8)}</td>
                              <td className="py-2.5 pr-3 text-slate-200">{String(po.pickup_name || "Sender")} → {String(po.drop_name || "Receiver")}</td>
                              <td className="py-2.5 pr-3 uppercase text-slate-300">{String(po.vehicle_type || "")}</td>
                              <td className="py-2.5 pr-3 font-mono text-white">{String(po.distance_km || 0)} km · ₹{String(po.fare_amount || 0)}</td>
                              <td className="py-2.5 pr-3 font-mono text-amber-200">{String(po.pickup_otp || "—")} / {String(po.drop_otp || "—")}</td>
                              <td className="py-2.5 pr-3">
                                <span className={`rounded-full border px-2 py-0.5 text-[9px] font-black uppercase ${isDone ? "border-emerald-500/40 bg-emerald-500/20 text-emerald-300" : isCanc ? "border-red-500/40 bg-red-500/20 text-red-300" : "border-amber-500/40 bg-amber-500/20 text-amber-300"}`}>
                                  {String(po.status)}
                                </span>
                              </td>
                              <td className="py-2.5 pr-3 text-red-300">{String(po.cancel_reason || "—")}</td>
                              <td className="py-2.5 text-slate-400">{formatIndianDate(String(po.created_at || ""))}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {opsTab === "grocery" && (
              <section className="rounded-3xl border border-emerald-500/30 bg-slate-900/85 p-5 space-y-4">
                <h2 className="text-lg font-black text-emerald-300">🛒 Grocery Operations ({groceryOrders.length})</h2>
                {groceryOrders.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">Grocery operations ready — no grocery orders yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[700px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                          <th className="pb-2 pr-3">ID</th>
                          <th className="pb-2 pr-3">Amount</th>
                          <th className="pb-2 pr-3">Status</th>
                          <th className="pb-2 pr-3">Cancel Reason</th>
                          <th className="pb-2">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {groceryOrders.map((go) => {
                          const isDone = go.status === "delivered" || go.status === "completed";
                          const isCanc = go.status === "cancelled";
                          return (
                            <tr key={String(go.id)}>
                              <td className="py-2.5 pr-3 font-mono text-emerald-300">#{String(go.id).slice(0, 8)}</td>
                              <td className="py-2.5 pr-3 font-mono text-white">₹{String(go.total_amount || 0)}</td>
                              <td className="py-2.5 pr-3">
                                <span className={`rounded-full border px-2 py-0.5 text-[9px] font-black uppercase ${isDone ? "border-emerald-500/40 bg-emerald-500/20 text-emerald-300" : isCanc ? "border-red-500/40 bg-red-500/20 text-red-300" : "border-amber-500/40 bg-amber-500/20 text-amber-300"}`}>
                                  {String(go.status)}
                                </span>
                              </td>
                              <td className="py-2.5 pr-3 text-red-300">{String(go.cancel_reason || "—")}</td>
                              <td className="py-2.5 text-slate-400">{formatIndianDate(String(go.created_at || ""))}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {opsTab === "others" && (<>
            {/* Live Moving Announcement Bar Editor */}
            <section className="rounded-3xl border border-emerald-500/25 bg-slate-900/85 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-bold text-white">
                    <Megaphone className="h-5 w-5 text-emerald-400" />
                    Moving Notification Ticker
                  </h2>
                  <p className="text-xs text-slate-400">
                    Runs left-to-right across every page. Delete anytime to
                    restore the default 8-language welcome greeting.
                  </p>
                </div>
                <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-[10px] font-bold text-emerald-300">
                  {tickerData ? "Custom Active" : "Default Welcome Active"}
                </span>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row">
                <select
                  value={tickerLang}
                  onChange={(e) => {
                    const next = e.target.value as "all" | LangCode;
                    setTickerLang(next);
                    if (next === "all") {
                      setTickerDraft(tickerData?.ticker_message ?? "");
                    } else {
                      setTickerDraft(tickerData?.ticker_i18n?.[next] ?? "");
                    }
                  }}
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs font-semibold text-white focus:border-emerald-500 focus:outline-none sm:w-44"
                >
                  <option value="all">All Languages</option>
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.nativeLabel} ({l.englishName})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={tickerDraft}
                  onChange={(e) => setTickerDraft(e.target.value)}
                  placeholder={
                    tickerLang === "all"
                      ? DEFAULT_WELCOME_TICKER.en
                      : DEFAULT_WELCOME_TICKER[tickerLang]
                  }
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={tickerBusy}
                  onClick={handleSaveTicker}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                >
                  {tickerBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Publish Live Notice
                </button>
                <button
                  type="button"
                  disabled={tickerBusy}
                  onClick={handleResetTicker}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-2 text-xs font-bold text-red-300 hover:bg-red-500/20 disabled:opacity-60"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete &amp; Restore Welcome
                </button>
              </div>
            </section>

            {/* ================= KYC APPROVAL QUEUE ================= */}
            <section className="rounded-3xl border border-emerald-500/25 bg-slate-900/85 p-5 shadow-xl">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-bold text-white">
                    <ShieldCheck className="h-5 w-5 text-emerald-400" />
                    {t.admKycQueueTitle}
                  </h2>
                  <p className="text-xs text-slate-400">{t.admKycQueueSub}</p>
                </div>

                {/* Filter Tabs */}
                <div className="flex rounded-xl border border-slate-800 bg-slate-950 p-1">
                  {(
                    [
                      { key: "pending", label: t.admTabPending, count: kycCounts.pending },
                      { key: "approved", label: t.admTabApproved, count: kycCounts.approved },
                      { key: "rejected", label: t.admTabRejected, count: kycCounts.rejected },
                    ] as const
                  ).map((tab) => {
                    const active = kycTab === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => {
                          setKycTab(tab.key);
                          setRejectingId(null);
                          setRejectionReason("");
                        }}
                        className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                          active
                            ? "bg-emerald-500 text-slate-950"
                            : "text-slate-400 hover:text-white"
                        }`}
                      >
                        {tab.label} ({tab.count})
                      </button>
                    );
                  })}
                </div>
              </div>

              {filteredKyc.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">
                  {t.admNoKyc}
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredKyc.map((kyc) => {
                    const owner = ownersById.get(kyc.rider_id);
                    const isRejectOpen = rejectingId === kyc.rider_id;
                    const busy = kycBusyId === kyc.rider_id;

                    const compulsoryDocs = [
                      {
                        label: "Aadhaar",
                        number: kyc.aadhaar_number,
                        path: kyc.aadhaar_doc_path,
                      },
                      {
                        label: "PAN",
                        number: kyc.pan_number,
                        path: kyc.pan_doc_path,
                      },
                      {
                        label: "RC",
                        number: kyc.rc_number,
                        path: kyc.rc_doc_path,
                      },
                    ];

                    const optionalDocs = [
                      {
                        label: "DL",
                        number: kyc.dl_number,
                        path: kyc.dl_doc_path,
                      },
                      {
                        label: "Insurance",
                        number: kyc.insurance_number,
                        path: kyc.insurance_doc_path,
                      },
                      {
                        label: "PUC",
                        number: kyc.puc_number,
                        path: kyc.puc_doc_path,
                      },
                    ];

                    return (
                      <div
                        key={kyc.rider_id}
                        className="rounded-2xl border border-slate-800 bg-slate-950/80 p-4 space-y-4"
                      >
                        {/* Rider Summary Header */}
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-base font-bold text-white">
                                {kyc.full_name}
                              </h3>
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                  kyc.kyc_status === "approved"
                                    ? "bg-emerald-500/15 text-emerald-300"
                                    : kyc.kyc_status === "rejected"
                                      ? "bg-red-500/15 text-red-300"
                                      : "bg-amber-500/15 text-amber-300"
                                }`}
                              >
                                {kyc.kyc_status}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
                              <span>
                                Father:{" "}
                                <strong className="text-slate-200">
                                  {kyc.father_name}
                                </strong>
                              </span>
                              <span>
                                DOB:{" "}
                                <strong className="text-slate-200">
                                  {formatIndianDate(kyc.dob)}
                                </strong>
                              </span>
                              <span>
                                Phone:{" "}
                                <strong className="text-slate-200">
                                  {owner?.phone || "—"}
                                </strong>
                              </span>
                              <span>
                                Vehicle:{" "}
                                <strong className="text-slate-200">
                                  {owner?.vehicle_type
                                    ? `${VEHICLE_META[owner.vehicle_type].emoji} ${VEHICLE_META[owner.vehicle_type].label}`
                                    : "—"}{" "}
                                  ({owner?.vehicle_number || kyc.rc_number})
                                </strong>
                              </span>
                              <span>
                                UPI:{" "}
                                <strong className="text-emerald-300">
                                  {owner?.upi_id || "—"}
                                </strong>
                              </span>
                            </div>
                          </div>

                          <div className="text-right text-[10px] text-slate-500">
                            <p>Submitted: {formatIndianDate(kyc.submitted_at)}</p>
                            {kyc.reviewed_at && (
                              <p>Reviewed: {formatIndianDate(kyc.reviewed_at)}</p>
                            )}
                          </div>
                        </div>

                        {/* Compulsory Docs Grid */}
                        <div>
                          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                            Compulsory Documents
                          </p>
                          <div className="grid gap-2 sm:grid-cols-3">
                            {compulsoryDocs.map((doc) => {
                              const loadingKey = `${kyc.rider_id}-${doc.label}`;
                              return (
                                <div
                                  key={doc.label}
                                  className="flex flex-col justify-between gap-2 rounded-xl border border-emerald-500/20 bg-slate-900/90 p-3"
                                >
                                  <div>
                                    <div className="flex items-center justify-between">
                                      <span className="text-xs font-bold text-white">
                                        {doc.label}
                                      </span>
                                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                                        COMPULSORY
                                      </span>
                                    </div>
                                    <p className="mt-1 font-mono text-xs text-slate-200">
                                      {doc.number}
                                    </p>
                                  </div>

                                  <div className="flex flex-wrap gap-1.5">
                                    {(doc.path || "").split("|").filter(Boolean).map((pItem, pIdx, pArr) => (
                                      <button
                                        key={pItem}
                                        type="button"
                                        disabled={docLoadingKey === loadingKey}
                                        onClick={() =>
                                          handleViewDoc(
                                            kyc.rider_id,
                                            kyc.full_name,
                                            pArr.length > 1 ? `${doc.label} (${pIdx === 0 ? "Front" : "Back"})` : doc.label,
                                            pItem
                                          )
                                        }
                                        className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 py-1.5 px-2 text-[11px] font-bold text-emerald-300 transition hover:bg-emerald-500 hover:text-slate-950"
                                      >
                                        <Eye className="h-3 w-3" />
                                        {pArr.length > 1 ? (pIdx === 0 ? "Front" : "Back") : t.admViewDoc}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Optional Docs Grid */}
                        <div>
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                              Optional Documents (12-Month Window)
                            </p>
                            <span className="text-[10px] text-slate-400">
                              Due: {formatIndianDate(kyc.optional_docs_due_at)}
                            </span>
                          </div>
                          <div className="grid gap-2 sm:grid-cols-3">
                            {optionalDocs.map((doc) => {
                              const uploaded = Boolean(doc.number && doc.path);
                              const loadingKey = `${kyc.rider_id}-${doc.label}`;
                              return (
                                <div
                                  key={doc.label}
                                  className="flex flex-col justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3"
                                >
                                  <div>
                                    <div className="flex items-center justify-between">
                                      <span className="text-xs font-bold text-white">
                                        {doc.label}
                                      </span>
                                      <span
                                        className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                          uploaded
                                            ? "bg-emerald-500/15 text-emerald-300"
                                            : "bg-amber-500/15 text-amber-300"
                                        }`}
                                      >
                                        OPTIONAL
                                      </span>
                                    </div>
                                    {uploaded ? (
                                      <p className="mt-1 font-mono text-xs text-slate-200">
                                        {doc.number}
                                      </p>
                                    ) : (
                                      <p className="mt-1 text-[10px] text-amber-200/80">
                                        {t.admPending} ({formatIndianDate(
                                          kyc.optional_docs_due_at
                                        )})
                                      </p>
                                    )}
                                  </div>

                                  {uploaded && doc.path && (
                                    <div className="flex flex-wrap gap-1.5">
                                      {doc.path.split("|").filter(Boolean).map((pItem, pIdx, pArr) => (
                                        <button
                                          key={pItem}
                                          type="button"
                                          disabled={docLoadingKey === loadingKey}
                                          onClick={() =>
                                            handleViewDoc(
                                              kyc.rider_id,
                                              kyc.full_name,
                                              pArr.length > 1 ? `${doc.label} (${pIdx === 0 ? "Front" : "Back"})` : doc.label,
                                              pItem
                                            )
                                          }
                                          className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-950 py-1.5 px-2 text-[11px] font-bold text-slate-200 transition hover:border-emerald-500/40 hover:text-emerald-300"
                                        >
                                          <Eye className="h-3 w-3" />
                                          {pArr.length > 1 ? (pIdx === 0 ? "Front" : "Back") : t.admViewDoc}
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {kyc.kyc_status === "rejected" &&
                          kyc.rejection_reason && (
                            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                              {t.kycReasonLabel}:{" "}
                              <strong>{kyc.rejection_reason}</strong>
                            </div>
                          )}

                        {/* Action Buttons */}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {kyc.kyc_status !== "approved" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleApproveKyc(kyc)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-black text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
                            >
                              {busy ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <FileCheck2 className="h-4 w-4" />
                              )}
                              {t.admApproveKyc}
                            </button>
                          )}

                          {!isRejectOpen ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setRejectingId(kyc.rider_id);
                                setRejectionReason(kyc.rejection_reason || "");
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs font-bold text-red-300 transition hover:bg-red-500/20 disabled:opacity-60"
                            >
                              <XCircle className="h-4 w-4" />
                              {t.admReject}
                            </button>
                          ) : (
                            <div className="flex w-full flex-col gap-2 rounded-2xl border border-red-500/30 bg-red-950/20 p-3 sm:flex-row">
                              <input
                                type="text"
                                value={rejectionReason}
                                onChange={(e) =>
                                  setRejectionReason(e.target.value)
                                }
                                placeholder={t.admRejectReasonPh}
                                className="flex-1 rounded-xl border border-red-500/30 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none"
                              />
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleRejectKyc(kyc)}
                                  className="rounded-xl bg-red-500 px-4 py-2 text-xs font-bold text-white hover:bg-red-400 disabled:opacity-60"
                                >
                                  {t.admConfirmReject}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectingId(null);
                                    setRejectionReason("");
                                  }}
                                  className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:text-white"
                                >
                                  {t.cancel}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Live Rate Card Editor */}
            </>)}
            {opsTab === "bike" && (<>
            <section className="rounded-3xl border border-emerald-500/20 bg-slate-900/80 p-5">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold text-white">
                    {t.admRateEditorTitle}
                  </h2>
                  <p className="text-xs text-slate-400">{t.admRateEditorSub}</p>
                </div>
                <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-[10px] font-bold text-emerald-300">
                  {t.zeroComm}
                </span>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                {(["bike", "auto", "cab"] as VehicleType[]).map((v) => {
                  const card = rateCards[v];
                  const meta = VEHICLE_META[v];
                  return (
                    <div
                      key={v}
                      className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/80 p-4"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-xl">{meta.emoji}</span>
                        <h3 className="text-sm font-bold text-white">
                          {getVehicleLabel(t, v)}
                        </h3>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-[11px]">
                        <label className="space-y-1">
                          <span className="text-slate-400">{t.admBaseFare}</span>
                          <input
                            type="number"
                            min={0}
                            value={card.base_fare}
                            onChange={(e) =>
                              setRateCards((prev) => ({
                                ...prev,
                                [v]: {
                                  ...prev[v],
                                  base_fare: Number(e.target.value),
                                },
                              }))
                            }
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-white focus:border-emerald-500 focus:outline-none"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-slate-400">{t.admPerKm}</span>
                          <input
                            type="number"
                            min={0}
                            value={card.per_km_rate}
                            onChange={(e) =>
                              setRateCards((prev) => ({
                                ...prev,
                                [v]: {
                                  ...prev[v],
                                  per_km_rate: Number(e.target.value),
                                },
                              }))
                            }
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-white focus:border-emerald-500 focus:outline-none"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-slate-400">{t.admMinFare}</span>
                          <input
                            type="number"
                            min={0}
                            value={card.min_fare}
                            onChange={(e) =>
                              setRateCards((prev) => ({
                                ...prev,
                                [v]: {
                                  ...prev[v],
                                  min_fare: Number(e.target.value),
                                },
                              }))
                            }
                            className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-white focus:border-emerald-500 focus:outline-none"
                          />
                        </label>
                      </div>

                      <button
                        type="button"
                        disabled={savingRate === v}
                        onClick={() => handleSaveRate(v)}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
                      >
                        {savingRate === v ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : savedRate === v ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        {savedRate === v ? t.saved : t.admSaveRate}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Owner Verification List with Search & Filters */}
            <section className="rounded-3xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-white">
                  {t.admOwnersTitle} ({owners.length})
                </h2>
                <span className="text-xs text-slate-400">
                  Active: <strong className="text-emerald-400">{owners.filter((o) => o.is_verified).length}</strong> • Inactive:{" "}
                  <strong className="text-red-300">{owners.filter((o) => !o.is_verified).length}</strong>
                </span>
              </div>

              <div className="grid gap-2 sm:grid-cols-4">
                <input
                  type="text"
                  value={riderSearch}
                  onChange={(e) => setRiderSearch(e.target.value)}
                  placeholder="Search Name, Phone, or CRWO ID..."
                  className="sm:col-span-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 outline-none focus:border-emerald-500"
                />
                <select
                  value={riderStateFilter}
                  onChange={(e) => setRiderStateFilter(e.target.value)}
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  <option value="all">All States</option>
                  {Array.from(new Set(owners.map((o) => (o.state || "").trim()).filter(Boolean))).map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
                <div className="flex gap-1.5">
                  <select
                    value={riderCityFilter}
                    onChange={(e) => setRiderCityFilter(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white"
                  >
                    <option value="all">All Cities</option>
                    {Array.from(new Set(owners.map((o) => (o.city || "").trim()).filter(Boolean))).map((ct) => (
                      <option key={ct} value={ct}>{ct}</option>
                    ))}
                  </select>
                  <select
                    value={riderStatusFilter}
                    onChange={(e) => setRiderStatusFilter(e.target.value as "all" | "active" | "inactive")}
                    className="rounded-xl border border-slate-700 bg-slate-950 px-2 py-2 text-xs text-white"
                  >
                    <option value="all">All</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>

              {(() => {
                const q = riderSearch.trim().toLowerCase();
                const filteredOwners = owners.filter((o) => {
                  if (riderStatusFilter === "active" && !o.is_verified) return false;
                  if (riderStatusFilter === "inactive" && o.is_verified) return false;
                  if (riderStateFilter !== "all" && (o.state || "").trim() !== riderStateFilter) return false;
                  if (riderCityFilter !== "all" && (o.city || "").trim() !== riderCityFilter) return false;
                  if (q) {
                    const hay = `${o.full_name} ${o.phone} ${o.crwo_id || ""} ${o.city || ""} ${o.state || ""} ${o.pincode || ""}`.toLowerCase();
                    if (!hay.includes(q)) return false;
                  }
                  return true;
                });
                if (filteredOwners.length === 0) {
                  return (
                    <div className="rounded-2xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">
                      No matching riders found.
                    </div>
                  );
                }
                return (
                <div className="space-y-2.5">
                  {filteredOwners.map((owner) => (
                    <div
                      key={owner.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950/75 p-4"
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
                          <Car className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-white">
                              {owner.full_name}
                            </p>
                            {owner.crwo_id && (
                              <span className="rounded-full border border-sky-500/35 bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                                {owner.crwo_id}
                              </span>
                            )}
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                owner.is_verified
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : "bg-amber-500/15 text-amber-300"
                              }`}
                            >
                              {owner.is_verified ? t.admVerified : t.admPending}
                            </span>
                            {owner.is_online && (
                              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                ● {t.capOnline}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-400">
                            {owner.phone || "—"} •{" "}
                            {owner.vehicle_type
                              ? getVehicleLabel(t, owner.vehicle_type)
                              : "—"}{" "}
                            •{" "}
                            <span className="font-mono text-slate-200">
                              {owner.vehicle_number ?? "—"}
                            </span>{" "}
                            • UPI: {owner.upi_id ?? "—"}
                            {(owner.city || owner.state || owner.pincode) && (
                              <> • {[owner.city, owner.state, owner.pincode].filter(Boolean).join(", ")}</>
                            )}
                          </p>
                          <p className="mt-1 text-[11px] text-slate-400">
                            Plan:{" "}
                            <strong className="text-emerald-300">
                              {owner.plan_type === "subscription_99" ? "₹99/mo" : "2%"}
                            </strong>{" "}
                            • Wallet Due:{" "}
                            <strong className="text-amber-300">
                              ₹{Number(owner.maintenance_due_balance ?? 0).toFixed(2)}
                            </strong>{" "}
                            • Sub Expiry:{" "}
                            <strong className="text-slate-200">
                              {owner.subscription_expires_at
                                ? new Date(owner.subscription_expires_at).toLocaleDateString("en-IN")
                                : "—"}
                            </strong>{" "}
                            • Total Verified:{" "}
                            <strong className="text-emerald-400">
                              ₹
                              {paymentsLedger
                                .filter((p) => p.user_id === owner.id)
                                .reduce((s, p) => s + Number(p.amount_inr || 0), 0)
                                .toFixed(2)}
                            </strong>
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] font-bold text-slate-200">
                          <input
                            type="checkbox"
                            disabled={togglingBillingId === owner.id}
                            checked={Boolean(owner.billing_enabled)}
                            onChange={async () => {
                              setTogglingBillingId(owner.id);
                              const next = !owner.billing_enabled;
                              const { data, error: bErr } = await supabase
                                .from("profiles")
                                .update({ billing_enabled: next })
                                .eq("id", owner.id)
                                .select("*")
                                .single();
                              if (!bErr && data) {
                                setOwners((prev) =>
                                  prev.map((o) => (o.id === owner.id ? (data as Profile) : o))
                                );
                                showToast(
                                  next
                                    ? `Support Access enabled for ${owner.full_name}`
                                    : `Support Access hidden for ${owner.full_name}`
                                );
                              }
                              setTogglingBillingId(null);
                            }}
                            className="h-4 w-4 accent-emerald-500"
                          />
                          <span>Show Subscription &amp; 2% Plan (Support Access)</span>
                        </label>

                        <button
                          type="button"
                          disabled={togglingOwner === owner.id}
                          onClick={() => handleToggleOwnerVerify(owner)}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition disabled:opacity-50 ${
                            owner.is_verified
                              ? "border border-red-500/35 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                              : "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                          }`}
                        >
                          {togglingOwner === owner.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : owner.is_verified ? (
                            <Ban className="h-3.5 w-3.5" />
                          ) : (
                            <BadgeCheck className="h-3.5 w-3.5" />
                          )}
                          {owner.is_verified ? t.admBlock : t.admApprove}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                );
              })()}
            </section>

            {/* Read-only Verified Razorpay Payments Ledger */}
            </>)}
            {opsTab === "others" && (<>
            <section className="rounded-3xl border border-emerald-500/25 bg-slate-900/80 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-lg font-bold text-white">
                    <ShieldCheck className="h-5 w-5 text-emerald-400" />
                    Verified Razorpay Payments Ledger ({paymentsLedger.length})
                  </h2>
                  <p className="text-xs text-slate-400">
                    Read-only cryptographic ledger across all Captains
                  </p>
                </div>
              </div>
              {paymentsLedger.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                  No verified Razorpay payments recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                        <th className="pb-2 pr-3">Captain</th>
                        <th className="pb-2 pr-3">Label</th>
                        <th className="pb-2 pr-3">Amount</th>
                        <th className="pb-2 pr-3">Payment ID</th>
                        <th className="pb-2">Paid At (IST)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {paymentsLedger.map((pay) => {
                        const cap = owners.find((o) => o.id === pay.user_id);
                        return (
                          <tr key={pay.id}>
                            <td className="py-2.5 pr-3 font-semibold text-white">
                              {cap?.full_name || pay.user_id.slice(0, 8)}
                            </td>
                            <td className="py-2.5 pr-3">
                              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                {pay.display_label}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3 font-mono font-bold text-white">
                              ₹{Number(pay.amount_inr).toFixed(2)}
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-400">
                              {pay.razorpay_payment_id}
                            </td>
                            <td className="py-2.5 text-slate-400">
                              {new Date(pay.paid_at).toLocaleString("en-IN", {
                                timeZone: "Asia/Kolkata",
                                dateStyle: "short",
                                timeStyle: "short",
                              })}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            </>)}
            {opsTab === "bike" && (
            <section className="rounded-3xl border border-slate-800 bg-slate-900/80 p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-lg font-bold text-white">
                  <Activity className="h-5 w-5 text-emerald-400" />
                  {t.admRidesTitle} ({rides.length})
                </h2>
              </div>

              {rides.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">
                  {t.admNoRides}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                        <th className="pb-2.5 pr-3">Vehicle</th>
                        <th className="pb-2.5 pr-3">Rider</th>
                        <th className="pb-2.5 pr-3">Route</th>
                        <th className="pb-2.5 pr-3">Dist.</th>
                        <th className="pb-2.5 pr-3">Fare</th>
                        <th className="pb-2.5 pr-3">Comm.</th>
                        <th className="pb-2.5 pr-3">Status</th>
                        <th className="pb-2.5">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {rides.map((r) => {
                        const riderObj = r.rider_id ? owners.find((o) => o.id === r.rider_id) : null;
                        return (
                        <tr key={r.id} className="text-slate-300">
                          <td className="py-3 pr-3 font-semibold text-white">
                            {VEHICLE_META[r.vehicle_type].emoji}{" "}
                            {VEHICLE_META[r.vehicle_type].label}
                          </td>
                          <td className="py-3 pr-3">
                            {riderObj ? (
                              <div>
                                <p className="font-bold text-white">{riderObj.full_name}</p>
                                <p className="text-[10px] text-sky-300 font-mono">{riderObj.crwo_id || riderObj.vehicle_number || "—"}</p>
                                <p className="text-[10px] text-slate-400">{riderObj.phone || "—"}</p>
                              </div>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                          <td className="max-w-[240px] py-3 pr-3">
                            <p className="truncate text-emerald-300">
                              {r.pickup_address}
                            </p>
                            <p className="truncate text-slate-400">
                              → {r.drop_address}
                            </p>
                          </td>
                          <td className="py-3 pr-3">{r.distance_km} km</td>
                          <td className="py-3 pr-3 font-bold text-white">
                            ₹{r.fare_amount}
                          </td>
                          <td className="py-3 pr-3 font-bold text-emerald-400">
                            ₹{r.company_commission ?? 0}
                          </td>
                          <td className="py-3 pr-3">
                            <span
                              className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                                STATUS_BADGE[r.status] ??
                                "border-slate-700 bg-slate-800 text-slate-300"
                              }`}
                            >
                              {r.status}
                            </span>
                          </td>
                          <td className="py-3 text-slate-500">
                            {new Date(r.created_at).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            )}
            {opsTab === "others" && (<>
            <section className="rounded-3xl border border-slate-800 bg-slate-900/80 p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-lg font-bold text-white">
                  <Mail className="h-5 w-5 text-emerald-400" />
                  Support Inbox ({contactMsgs.filter((m) => m.status === "new").length}{" "}
                  new)
                </h2>
                <span className="text-xs font-semibold text-emerald-400">
                  crwosupport@gmail.com
                </span>
              </div>

              {contactMsgs.length === 0 ? (
                <div className="rounded-2xl border border-emerald-500/20 bg-emerald-950/20 p-5 text-center text-xs text-slate-300">
                  Contact Us messages are delivered directly to{" "}
                  <strong className="text-emerald-400">
                    crwosupport@gmail.com
                  </strong>
                  .
                </div>
              ) : (
                <div className="space-y-2.5">
                  {contactMsgs.map((msg) => (
                    <div
                      key={msg.id}
                      className="rounded-2xl border border-slate-800 bg-slate-950/75 p-4 space-y-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold text-white">
                              {msg.name}
                            </p>
                            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                              {msg.topic}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                msg.status === "new"
                                  ? "bg-amber-500/15 text-amber-300"
                                  : "bg-emerald-500/15 text-emerald-300"
                              }`}
                            >
                              {msg.status}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-emerald-400">
                            {msg.email}
                          </p>
                        </div>
                        <span className="text-[10px] text-slate-500">
                          {new Date(msg.created_at).toLocaleString()}
                        </span>
                      </div>

                      <p className="text-xs leading-relaxed text-slate-300">
                        {msg.message}
                      </p>

                      <div className="flex flex-wrap gap-2 pt-1">
                        <a
                          href={`mailto:${msg.email}?subject=${encodeURIComponent(
                            `Re: [CRWO Support] ${msg.topic}`
                          )}`}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-emerald-400"
                        >
                          <Mail className="h-3 w-3" />
                          Reply
                        </a>
                        <button
                          type="button"
                          onClick={() => handleToggleMsgStatus(msg)}
                          className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-300 hover:border-emerald-500/40 hover:text-white"
                        >
                          {msg.status === "new"
                            ? "Mark Resolved"
                            : "Reopen"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <AdminSupportInbox />
            </>)}

            {opsTab === "food" && (
              <FoodAdminSection adminId={profile.id} onToast={showToast} />
            )}
          </>
        )}
      </main>

      {/* Signed URL Secure Document Preview Modal */}
      {docPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl rounded-3xl border border-emerald-500/30 bg-slate-900 p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white">
                  {docPreview.title} — {docPreview.riderName}
                </h3>
                <p className="text-[11px] text-amber-300">
                  {t.admSignedUrlNote}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={docPreview.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500 hover:text-slate-950"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {t.admOpenTab}
                </a>
                <button
                  type="button"
                  onClick={() => setDocPreview(null)}
                  className="rounded-xl border border-slate-700 p-1.5 text-slate-400 hover:text-white"
                  aria-label="Close preview"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-2xl border border-slate-800 bg-slate-950 p-2">
              {docPreview.isPdf ? (
                <iframe
                  src={docPreview.url}
                  title={docPreview.title}
                  className="h-[62vh] w-full rounded-xl"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={docPreview.url}
                  alt={`${docPreview.riderName} ${docPreview.title}`}
                  className="max-h-[65vh] w-auto rounded-xl object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
