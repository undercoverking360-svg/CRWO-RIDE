"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Banknote,
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  FileText,
  IndianRupee,
  KeyRound,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  Power,
  ShieldCheck,
  Upload,
  Wallet,
} from "lucide-react";
import AppHeader from "@/components/AppHeader";
import AuthPanel from "@/components/AuthPanel";
import CaptainSupportBilling from "@/components/CaptainSupportBilling";
import { CaptainRideProofBox } from "@/components/RidePaymentProof";
import RideChat from "@/components/RideChat";
import CancelRideModal from "@/components/CancelRideModal";
import RiderIdCard from "@/components/RiderIdCard";
import RiderKycForm from "@/components/RiderKycForm";
import RiderWalletProfile from "@/components/RiderWalletProfile";
import { useLanguage } from "@/components/LanguageProvider";
import { getVehicleLabel } from "@/lib/i18n";
import {
  VEHICLE_META,
  isSupabaseConfigured,
  supabase,
  type Profile,
  type Ride,
  type RiderKyc,
} from "@/lib/supabase";
import { formatIndianDate, getMissingOptionalDocs } from "@/lib/kyc";
import { approxRoadDistanceKm, getGoogleMapsNavUrl } from "@/lib/maps";
import {
  playOnlineTapTone,
  startIncomingBellRingtone,
  stopIncomingBellRingtone,
  unlockRingtoneAudio,
} from "@/lib/ringtone";

export default function CaptainPage() {
  const { t } = useLanguage();
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [authInitialMode, setAuthInitialMode] = useState<"signin" | "signup">(
    "signin"
  );
  const [riderKyc, setRiderKyc] = useState<RiderKyc | null>(null);
  const [kycLoaded, setKycLoaded] = useState(false);
  const [showOptionalDocsModal, setShowOptionalDocsModal] = useState(false);

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [incomingRides, setIncomingRides] = useState<Ride[]>([]);
  const [activeRide, setActiveRide] = useState<Ride | null>(null);
  const [customerProfile, setCustomerProfile] = useState<Profile | null>(null);

  const [stats, setStats] = useState({ totalRides: 0, totalEarned: 0 });
  const [riderRatingStats, setRiderRatingStats] = useState<{ avg: number; count: number } | null>(null);
  const [ratingModalRideId, setRatingModalRideId] = useState<string | null>(null);
  const [liveGps, setLiveGps] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string>("GPS Standby");
  const [togglingOnline, setTogglingOnline] = useState(false);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [kycNotice, setKycNotice] = useState<string | null>(null);
  const [capTab, setCapTab] = useState<
    "radar" | "wallet" | "history" | "profile" | "idcard" | "support" | "payments"
  >("radar");
  const [showQrPanel, setShowQrPanel] = useState(false);
  const [showLimitPopup, setShowLimitPopup] = useState(false);
  const [lastCollected, setLastCollected] = useState<{ amount: number; method: "Cash" | "UPI" } | null>(null);
  const [rejectedIds, setRejectedIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem("crwo_rejected_ids");
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.slice(-200) : [];
    } catch {
      return [];
    }
  });

  const soundRef = useRef(soundEnabled);
  const activeRideRef = useRef<Ride | null>(activeRide);
  const rejectedIdsRef = useRef<string[]>(rejectedIds);
  const rungIdsRef = useRef<Set<string>>(new Set());
  const profileRef = useRef<Profile | null>(profile);
  useEffect(() => {
    soundRef.current = soundEnabled;
  }, [soundEnabled]);
  useEffect(() => {
    activeRideRef.current = activeRide;
  }, [activeRide]);
  useEffect(() => {
    rejectedIdsRef.current = rejectedIds;
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("crwo_rejected_ids", JSON.stringify(rejectedIds.slice(-200)));
      } catch {}
    }
  }, [rejectedIds]);
  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  const matchesServiceMode = useCallback((ride: Ride & { service_type?: string | null }, prof: Profile | null) => {
    if (!prof) return true;
    const p = prof as Profile & {
      mode_ride?: boolean;
      mode_parcel?: boolean;
      mode_food?: boolean;
      mode_grocery?: boolean;
    };
    const st = String(ride.service_type || "ride").toLowerCase();
    if (st === "parcel" && p.mode_parcel === false) return false;
    if (st === "food" && p.mode_food === false) return false;
    if (st === "grocery" && p.mode_grocery === false) return false;
    if ((st === "ride" || !ride.service_type) && p.mode_ride === false) return false;
    return true;
  }, []);

  useEffect(() => {
    const unlock = () => {
      unlockRingtoneAudio();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  const loadStats = useCallback(async (riderId: string) => {
    const { data } = await supabase
      .from("rides")
      .select("id, fare_amount, status")
      .eq("rider_id", riderId)
      .eq("status", "completed");

    if (data) {
      const totalEarned = data.reduce(
        (sum, r) => sum + Number(r.fare_amount || 0),
        0
      );
      setStats({ totalRides: data.length, totalEarned });
      const ids = data.map((r: { id: string }) => r.id);
      if (ids.length > 0) {
        const { data: rm } = await supabase
          .from("ride_messages")
          .select("message")
          .in("ride_id", ids.slice(0, 100))
          .neq("sender_id", riderId)
          .like("message", "__CRWO_RATING__:%");
        const vals = (rm ?? [])
          .map((x: { message: string }) => Number(String(x.message).split(":")[1]))
          .filter((n: number) => n >= 1 && n <= 5);
        const cnt = vals.length;
        setRiderRatingStats({
          avg: cnt > 0 ? vals.reduce((a: number, b: number) => a + b, 0) / cnt : 0,
          count: cnt,
        });
      } else {
        setRiderRatingStats({ avg: 0, count: 0 });
      }
    }
  }, []);

  const loadKyc = useCallback(async (riderId: string) => {
    const { data } = await supabase
      .from("rider_kyc")
      .select("*")
      .eq("rider_id", riderId)
      .maybeSingle();
    setRiderKyc((data as RiderKyc) ?? null);
    setKycLoaded(true);
  }, []);

  const loadCustomer = useCallback(async (customerId: string) => {
    const { data } = await supabase
      .from("profiles")
      .select("id, full_name, phone")
      .eq("id", customerId)
      .maybeSingle();
    if (data) setCustomerProfile(data as Profile);
  }, []);

  const loadIncomingRides = useCallback(async (vehicleType: string) => {
    // Phase 1 Security: fetch safe pre-accept fields via RPC
    const rpcRes = await supabase.rpc("get_searching_rides_safe", {
      p_vehicle_type: vehicleType,
    });
    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      setIncomingRides(rpcRes.data as Ride[]);
      return;
    }
    const { data } = await supabase
      .from("rides")
      .select("id, vehicle_type, service_type, distance_km, fare_amount, pickup_lat, pickup_lng, pickup_address, drop_address, status, created_at")
      .eq("status", "searching")
      .eq("vehicle_type", vehicleType)
      .order("created_at", { ascending: false });

    if (data) setIncomingRides(data as unknown as Ride[]);
  }, []);

  // Init auth + profile + KYC + active ride + earnings
  useEffect(() => {
    let mounted = true;
    async function init() {
      if (!isSupabaseConfigured) {
        if (mounted) {
          setAuthLoading(false);
          setKycLoaded(true);
        }
        return;
      }

      const { data: sessionData } = await supabase.auth.getSession();
      const user = sessionData.session?.user;
      if (!user) {
        if (mounted) {
          setAuthLoading(false);
          setKycLoaded(true);
        }
        return;
      }

      const { data: prof } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();

      if (mounted && prof) {
        const p = prof as Profile;
        setProfile(p);
        // Fetch KYC, active ride, stats, and incoming rides in parallel for fast login
        const [, , rideRes] = await Promise.all([
          loadStats(p.id),
          loadKyc(p.id),
          supabase
            .from("rides")
            .select("*")
            .eq("rider_id", p.id)
            .in("status", ["accepted", "arrived", "started"])
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
          p.vehicle_type ? loadIncomingRides(p.vehicle_type) : Promise.resolve(),
        ]);

        if (mounted && rideRes.data) {
          const r = rideRes.data as Ride;
          setActiveRide(r);
          void loadCustomer(r.customer_id);
        }
      } else if (mounted) {
        setKycLoaded(true);
      }
      if (mounted) setAuthLoading(false);
    }
    init();
    return () => {
      mounted = false;
    };
  }, [loadCustomer, loadIncomingRides, loadKyc, loadStats]);

  // Listen to profile & rider_kyc changes in real time (single deduplicated channel)
  const profileId = profile?.id;
  useEffect(() => {
    if (!profileId || !isSupabaseConfigured) return;

    const channel = supabase
      .channel(`captain-profile-kyc-${profileId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "profiles",
          filter: `id=eq.${profileId}`,
        },
        (payload) => {
          if (payload.new) {
            const nextP = payload.new as Profile;
            setProfile(nextP);
            if (
              nextP.billing_enabled &&
              (nextP.plan_type ?? "commission_2pct") === "commission_2pct" &&
              Number(nextP.maintenance_due_balance ?? 0) > 99
            ) {
              stopIncomingBellRingtone();
              setIncomingRides([]);
              setShowLimitPopup(true);
            }
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "rider_kyc",
          filter: `rider_id=eq.${profileId}`,
        },
        (payload) => {
          if (payload.eventType === "DELETE") {
            setRiderKyc(null);
          } else {
            setRiderKyc(payload.new as RiderKyc);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [profileId]);

  // Strict GPS updater every 15s only for real online verified riders
  const isOnline = Boolean(profile?.role === "rider" && profile?.is_online);
  const hasActiveRide = Boolean(activeRide);
  useEffect(() => {
    if (!profileId || (!isOnline && !hasActiveRide) || !isSupabaseConfigured) {
      return;
    }

    const lastWrite: { lat: number; lng: number; at: number } = { lat: NaN, lng: NaN, at: 0 };
    const saveCoords = async (latitude: number, longitude: number) => {
      setLiveGps({ lat: latitude, lng: longitude });
      const now = Date.now();
      const movedKm = Number.isFinite(lastWrite.lat)
        ? approxRoadDistanceKm(lastWrite.lat, lastWrite.lng, latitude, longitude)
        : Infinity;
      const elapsedMs = now - lastWrite.at;
      if (movedKm >= 0.1 || elapsedMs >= 60_000) {
        lastWrite.lat = latitude;
        lastWrite.lng = longitude;
        lastWrite.at = now;
        await supabase
          .from("profiles")
          .update({
            current_lat: latitude,
            current_lng: longitude,
            last_location_at: new Date(now).toISOString(),
          })
          .eq("id", profileId);
      }

      setGpsStatus(
        `Live GPS (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`
      );
    };

    const pushLocation = () => {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        setGpsStatus("GPS Unavailable");
        return;
      }

      navigator.geolocation.getCurrentPosition(
        (pos) => void saveCoords(pos.coords.latitude, pos.coords.longitude),
        () => {
          navigator.geolocation.getCurrentPosition(
            (pos) => void saveCoords(pos.coords.latitude, pos.coords.longitude),
            () => setGpsStatus("GPS permission denied"),
            { enableHighAccuracy: true, timeout: 4000, maximumAge: 15000 }
          );
        },
        { enableHighAccuracy: false, timeout: 2000, maximumAge: 20000 }
      );
    };

    pushLocation();
    const timer = setInterval(pushLocation, 15000);
    return () => clearInterval(timer);
  }, [profileId, isOnline, hasActiveRide]);

  // Real-time incoming searching rides matching vehicle_type
  const vehicleType = profile?.vehicle_type;
  const isVerified = Boolean(profile?.is_verified);

  useEffect(() => {
    if (!vehicleType || (!isOnline && !hasActiveRide) || !isSupabaseConfigured) return;

    const channel = supabase
      .channel(`captain-rides-${vehicleType}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "rides",
          filter: `vehicle_type=eq.${vehicleType}`,
        },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const newRide = payload.new as Ride & { service_type?: string | null };
            const capLat = profileRef.current?.current_lat;
            const capLng = profileRef.current?.current_lng;
            const ageSec = (Date.now() - new Date(newRide.created_at).getTime()) / 1000;
            const waveMax = !Number.isFinite(ageSec) || ageSec < 15 ? 1.5 : ageSec < 30 ? 3.0 : 5.0;
            const withinWave =
              capLat == null || capLng == null || !newRide.pickup_lat || !newRide.pickup_lng
                ? false
                : approxRoadDistanceKm(capLat, capLng, newRide.pickup_lat, newRide.pickup_lng) <= waveMax;
            if (
              newRide.status === "searching" &&
              newRide.vehicle_type === vehicleType &&
              isOnline &&
              !activeRideRef.current &&
              !rejectedIdsRef.current.includes(newRide.id) &&
              matchesServiceMode(newRide, profileRef.current) &&
              withinWave
            ) {
              setIncomingRides((prev) =>
                prev.some((r) => r.id === newRide.id)
                  ? prev
                  : [newRide, ...prev]
              );
              if (
                soundRef.current &&
                isVerified &&
                !rungIdsRef.current.has(newRide.id)
              ) {
                rungIdsRef.current.add(newRide.id);
                startIncomingBellRingtone();
              }
            }
          } else if (payload.eventType === "UPDATE") {
            const updated = payload.new as Ride;
            if (updated.status !== "searching") {
              setIncomingRides((prev) =>
                prev.filter((r) => r.id !== updated.id)
              );
            }
            setActiveRide((curr) => {
              if (!curr || curr.id !== updated.id) return curr;
              if (updated.status === "cancelled") {
                setCustomerProfile(null);
                setShowQrPanel(false);
                setActionError("Customer cancelled the ride.");
                return null;
              }
              return updated;
            });
          } else if (payload.eventType === "DELETE") {
            const removed = payload.old as Partial<Ride>;
            if (removed?.id) {
              setIncomingRides((prev) => prev.filter((r) => r.id !== removed.id));
            }
          }
        }
      )
      .subscribe();

    const pollIncoming = setInterval(async () => {
      const currActive = activeRideRef.current;
      if (currActive?.id) {
        const { data: ar } = await supabase
          .from("rides")
          .select("*")
          .eq("id", currActive.id)
          .maybeSingle();
        if (ar) {
          if (ar.status === "cancelled") {
            setActiveRide(null);
            setCustomerProfile(null);
            setShowQrPanel(false);
            setActionError("Customer cancelled the ride.");
          } else if (
            ar.status !== currActive.status ||
            ar.payment_mode !== currActive.payment_mode ||
            ar.payment_utr !== currActive.payment_utr ||
            ar.payment_proof_path !== currActive.payment_proof_path ||
            Boolean(ar.payment_verified_by_rider) !== Boolean(currActive.payment_verified_by_rider)
          ) {
            setActiveRide(ar as Ride);
          }
        } else {
          setActiveRide(null);
          setCustomerProfile(null);
          setShowQrPanel(false);
        }
      }
      if (!isOnline || !isVerified || activeRideRef.current) return;
      const rpcRes = await supabase.rpc("get_searching_rides_safe", {
        p_vehicle_type: vehicleType,
      });
      const data =
        !rpcRes.error && Array.isArray(rpcRes.data)
          ? rpcRes.data
          : (
              await supabase
                .from("rides")
                .select("id, vehicle_type, service_type, distance_km, fare_amount, pickup_lat, pickup_lng, pickup_address, drop_address, status, created_at")
                .eq("status", "searching")
                .eq("vehicle_type", vehicleType)
                .order("created_at", { ascending: false })
            ).data;
      if (data) {
        const filtered = (data as (Ride & { service_type?: string | null })[]).filter(
          (r) => !rejectedIdsRef.current.includes(r.id) && matchesServiceMode(r, profileRef.current)
        );
        const hasNewUnrung = filtered.some((x) => !rungIdsRef.current.has(x.id));
        if (hasNewUnrung && soundRef.current) {
          filtered.forEach((x) => rungIdsRef.current.add(x.id));
          startIncomingBellRingtone();
        }
        setIncomingRides(filtered);
      }
    }, 25000);

    return () => {
      clearInterval(pollIncoming);
      supabase.removeChannel(channel);
    };
  }, [vehicleType, isOnline, isVerified, matchesServiceMode]);

  async function handleToggleOnline() {
    if (!profile || togglingOnline) return;
    setActionError(null);
    const nextState = !profile.is_online;
    if (nextState && billingBlocked) {
      setShowLimitPopup(true);
      setActionError(
        billingBlockedDue
          ? `⚠️ Maintenance Wallet ₹99 की लिमिट से ऊपर (₹${maintenanceDue.toFixed(2)}) है। Support Us टैब में क्लियर करें!`
          : "⚠️ Monthly Subscription (₹99) inactive/expired है। Support Us टैब में रिन्यू करें या 2% प्लान चुनें!"
      );
      return;
    }
    setTogglingOnline(true);
    const { data, error } = await supabase
      .from("profiles")
      .update({ is_online: nextState })
      .eq("id", profile.id)
      .select("*")
      .single();

    if (error) {
      setActionError(error.message);
    } else if (data) {
      setProfile(data as Profile);
      if (nextState && data.vehicle_type) {
        unlockRingtoneAudio();
        if (soundEnabled) playOnlineTapTone();
        await loadIncomingRides(data.vehicle_type);
      } else {
        stopIncomingBellRingtone();
        setGpsStatus("Offline");
      }
    }
    setTogglingOnline(false);
  }

  // Race-condition safe Accept (.eq('status', 'searching'))
  async function handleAcceptRide(ride: Ride) {
    if (!profile || acceptingId) return;
    stopIncomingBellRingtone();
    setActionError(null);
    setAcceptingId(ride.id);

    const { data, error } = await supabase
      .from("rides")
      .update({
        rider_id: profile.id,
        status: "accepted",
        accepted_at: new Date().toISOString(),
      })
      .eq("id", ride.id)
      .eq("status", "searching")
      .select("*")
      .maybeSingle();

    if (error) {
      setActionError(error.message);
    } else if (!data) {
      setActionError("Yeh ride pehle hi kisi dusre Owner ne accept kar li!");
      setIncomingRides((prev) => prev.filter((r) => r.id !== ride.id));
    } else {
      const accepted = data as Ride;
      setActiveRide(accepted);
      setIncomingRides((prev) => prev.filter((r) => r.id !== ride.id));
      await loadCustomer(accepted.customer_id);
    }
    setAcceptingId(null);
  }

  async function handleMarkArrived() {
    if (!activeRide || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    const { data, error } = await supabase
      .from("rides")
      .update({ status: "arrived" })
      .eq("id", activeRide.id)
      .select("*")
      .single();
    if (error) setActionError(error.message);
    else if (data) setActiveRide(data as Ride);
    setActionBusy(false);
  }

  async function handleStartRideWithOtp() {
    if (!activeRide || actionBusy) return;
    setActionError(null);
    if (otpInput.trim() !== activeRide.otp_code) {
      setActionError("Galat OTP! Customer se 4-digit OTP dobara puchein.");
      return;
    }

    setActionBusy(true);
    const { data, error } = await supabase
      .from("rides")
      .update({
        status: "started",
        started_at: new Date().toISOString(),
      })
      .eq("id", activeRide.id)
      .select("*")
      .single();

    if (error) setActionError(error.message);
    else if (data) {
      setActiveRide(data as Ride);
      setOtpInput("");
    }
    setActionBusy(false);
  }

  async function handleRiderSafetyReport(type: "SOS" | "Report Customer") {
    if (!activeRide || !profile) return;
    const reason =
      type === "SOS"
        ? "EMERGENCY SOS TRIGGERED BY RIDER"
        : window.prompt("Customer misbehavior / payment / safety issue likhein:") || "";
    if (!reason.trim()) return;
    const proof = `Rider: ${profile.full_name} (${profile.phone}, ${profile.vehicle_number}) | Customer: ${customerProfile?.full_name ?? "—"} (${customerProfile?.phone ?? "—"}) | GPS: ${profile.current_lat ?? "?"}, ${profile.current_lng ?? "?"} | Details: ${reason.trim()}`;
    await supabase.from("support_messages").insert({
      user_id: profile.id,
      ride_id: activeRide.id,
      sender_role: "rider",
      name: profile.full_name,
      email: `${profile.phone}@crwo.in`,
      topic: `Rider Safety: ${type} (#${activeRide.id.slice(0, 8)})`,
      message: proof,
      status: "open",
    });
    await fetch("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: `${profile.full_name} (Rider Safety)`,
        email: "crwosupport@gmail.com",
        topic: `Rider Safety: ${type} (#${activeRide.id.slice(0, 8)})`,
        message: proof,
      }),
    }).catch(() => {});
    setKycNotice(
      type === "SOS"
        ? "🚨 SOS Proof logged with Admin & GPS! Dialing 112..."
        : "⚠️ Customer safety report & GPS proof saved for Admin action."
    );
  }

  async function handleCompleteRide(method: "Cash" | "UPI" = "Cash") {
    if (!activeRide || !profile || actionBusy) return;
    setActionBusy(true);
    setActionError(null);
    const fareAmt = Number(activeRide.fare_amount || 0);

    const updPayload: Record<string, unknown> = {
      status: "completed",
      completed_at: new Date().toISOString(),
    };
    if (activeRide.payment_proof_path || activeRide.payment_mode === "online_paid") {
      updPayload.payment_verified_by_rider = true;
      updPayload.payment_verified_at = new Date().toISOString();
    }
    const { error } = await supabase
      .from("rides")
      .update(updPayload)
      .eq("id", activeRide.id);

    if (error) {
      setActionError(error.message);
    } else {
      const doneId = activeRide.id;
      await loadStats(profile.id);
      setActiveRide(null);
      setCustomerProfile(null);
      setShowQrPanel(false);
      setLastCollected({ amount: fareAmt, method });
      setRatingModalRideId(doneId);
      if (profile.vehicle_type) await loadIncomingRides(profile.vehicle_type);
    }
    setActionBusy(false);
  }

  async function handleCaptainCancelRide(reason: string) {
    if (!activeRide || actionBusy) return;
    const cleanReason = reason.trim() || "Cancelled by rider";
    setShowCancelModal(false);
    setActionBusy(true);
    setActionError(null);
    let { error } = await supabase
      .from("rides")
      .update({
        status: "cancelled",
        cancel_reason: cleanReason,
        cancelled_by: "rider",
      })
      .eq("id", activeRide.id)
      .in("status", ["accepted", "arrived"]);
    if (error) {
      const em = String(error.message || "");
      if (em.includes("cancel_reason") || em.includes("cancelled_by") || error.code === "42703") {
        const fb = await supabase
          .from("rides")
          .update({ status: "cancelled" })
          .eq("id", activeRide.id)
          .in("status", ["accepted", "arrived"]);
        error = fb.error;
      }
    }
    if (error) {
      setActionError(error.message);
    } else {
      setActiveRide(null);
      setCustomerProfile(null);
      setShowQrPanel(false);
      if (profile?.vehicle_type) await loadIncomingRides(profile.vehicle_type);
    }
    setActionBusy(false);
  }

  async function handleSignOut(nextMode: "signin" | "signup" = "signin") {
    if (profile?.is_online) {
      await supabase
        .from("profiles")
        .update({ is_online: false })
        .eq("id", profile.id);
    }
    await supabase.auth.signOut();
    setAuthInitialMode(nextMode);
    setProfile(null);
    setRiderKyc(null);
    setKycLoaded(false);
    setActiveRide(null);
    setIncomingRides([]);
  }

  const isRiderRole = profile?.role === "rider";
  const missingOptionalDocs = getMissingOptionalDocs(riderKyc);
  const needsKycForm =
    isRiderRole &&
    kycLoaded &&
    (!riderKyc || riderKyc.kyc_status === "rejected");
  const isKycPending =
    isRiderRole && kycLoaded && riderKyc?.kyc_status === "pending";
  const isKycApproved =
    isRiderRole && kycLoaded && riderKyc?.kyc_status === "approved";
  const billingEnabled = Boolean(profile?.billing_enabled);
  const planType = profile?.plan_type ?? "commission_2pct";
  const maintenanceDue = Number(profile?.maintenance_due_balance ?? 0);
  const subActive =
    planType === "subscription_99" &&
    Boolean(profile?.subscription_expires_at) &&
    new Date(profile?.subscription_expires_at as string).getTime() > Date.now();
  const billingBlockedDue =
    billingEnabled && planType === "commission_2pct" && maintenanceDue > 99;
  const billingBlockedSub =
    billingEnabled && planType === "subscription_99" && !subActive;
  const billingBlocked = billingBlockedDue || billingBlockedSub;
  const canGoOnline = Boolean(
    isRiderRole &&
      isKycApproved &&
      profile?.is_verified &&
      profile?.vehicle_type &&
      !billingBlocked
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <AppHeader
        userName={profile?.full_name}
        onSignOut={profile ? () => void handleSignOut("signin") : undefined}
      />

      <main className="mx-auto max-w-2xl px-4 pb-16 pt-6 space-y-4">
        {authLoading ? (
          <div className="flex flex-col items-center justify-center py-24 text-slate-400">
            <Loader2 className="mb-3 h-7 w-7 animate-spin text-emerald-400" />
            <p className="text-sm">{t.loading}</p>
          </div>
        ) : !profile ? (
          <AuthPanel
            key={authInitialMode}
            defaultRole="rider"
            initialMode={authInitialMode}
            allowRoleSwitch={false}
            title={t.authCaptainTitle}
            subtitle={t.authCaptainSubtitle}
            onAuthenticated={async (prof) => {
              setProfile(prof);
              setKycLoaded(false);
              await Promise.all([loadStats(prof.id), loadKyc(prof.id)]);
              if (prof.vehicle_type) await loadIncomingRides(prof.vehicle_type);
            }}
          />
        ) : !isRiderRole ? (
          <div className="mx-auto max-w-md rounded-3xl border border-emerald-500/30 bg-slate-900/90 p-6 text-center shadow-xl space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white">
                {t.authCaptainTitle}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                You are currently signed in as{" "}
                <strong className="text-white">{profile.full_name}</strong> (
                <code className="text-amber-300">{profile.role}</code>). Please
                sign out to log in or create a dedicated{" "}
                <strong className="text-emerald-400">{t.authOwner}</strong>{" "}
                account.
              </p>
            </div>
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => void handleSignOut("signup")}
                className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400"
              >
                {t.authSubmitOwner}
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut("signin")}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-bold text-slate-200 transition hover:border-emerald-500/40 hover:text-white"
              >
                {t.authSignIn}
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Captain Sub-Tabs: Live Radar | Wallet | History | Profile | ID Card | Support Us | Payment History */}
            <div className="grid grid-cols-4 gap-1 rounded-2xl border border-slate-800 bg-slate-900/90 p-1 sm:grid-cols-7">
              {(
                [
                  { id: "radar", label: "Radar" },
                  { id: "wallet", label: "Wallet ₹0" },
                  { id: "history", label: "History" },
                  { id: "profile", label: "Profile" },
                  { id: "idcard", label: "ID Card" },
                  { id: "support", label: "Support Us" },
                  { id: "payments", label: "Payments" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCapTab(item.id)}
                  className={`rounded-xl py-2 px-1 text-[11px] font-bold transition ${
                    capTab === item.id
                      ? "bg-emerald-500 text-slate-950 shadow"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {lastCollected && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-500/15 px-4 py-3 text-xs text-emerald-200">
                <span>
                  ✅ <strong>₹{lastCollected.amount}</strong> collected via{" "}
                  <strong>{lastCollected.method}</strong> (₹0 Comm. • Added to Today&apos;s Wallet)
                </span>
                <button
                  type="button"
                  onClick={() => setLastCollected(null)}
                  className="text-[11px] font-bold text-emerald-300 underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            {capTab === "idcard" ? (
              <RiderIdCard
                profile={profile}
                riderKyc={riderKyc}
                onProfileUpdated={(p) => setProfile(p)}
              />
            ) : capTab === "support" || capTab === "payments" ? (
              <CaptainSupportBilling
                tab={capTab}
                profile={profile}
                onProfileUpdated={(p) => setProfile(p)}
              />
            ) : capTab !== "radar" ? (
              <RiderWalletProfile
                tab={capTab}
                profile={profile}
                riderKyc={riderKyc}
                onProfileUpdated={(p) => setProfile(p)}
                onOpenOptionalDocs={() => setShowOptionalDocsModal(true)}
              />
            ) : (
              <>
            {billingBlocked && (
              <div className="rounded-2xl border border-red-500/45 bg-red-950/35 p-4 text-xs text-red-200 space-y-2.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <p className="font-semibold leading-relaxed">
                    {billingBlockedDue
                      ? `⚠️ Maintenance Wallet ₹99 की लिमिट से ऊपर (₹${maintenanceDue.toFixed(2)}) है। ऑनलाइन जाने के लिए कम से कम ₹${Math.max(1, Math.ceil(maintenanceDue - 98))} पे करके वॉलेट ₹98 या ₹0 तक क्लियर करें!`
                      : "⚠️ आपका ₹99 Monthly Subscription अभी active नहीं है। ऑनलाइन जाने के लिए Support Us में ₹99 पे करें या 2% Plan चुनें!"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCapTab("support")}
                  className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-black text-slate-950 hover:bg-amber-300"
                >
                  Go to Support Us &amp; Clear Now
                </button>
              </div>
            )}
            {/* Captain Header + Earnings Dashboard */}
            <div className="rounded-3xl border border-emerald-500/20 bg-slate-900/85 p-5 shadow-xl">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-xl font-black text-white">
                      {profile.full_name}
                    </h1>
                    {profile.is_verified && (
                      <BadgeCheck className="h-5 w-5 text-emerald-400" />
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {profile.vehicle_type
                      ? `${VEHICLE_META[profile.vehicle_type].emoji} ${getVehicleLabel(t, profile.vehicle_type)}`
                      : "—"}{" "}
                    •{" "}
                    <span className="font-mono text-slate-200">
                      {profile.vehicle_number ?? "—"}
                    </span>
                  </p>
                  {profile.upi_id && (
                    <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-emerald-300">
                      <Wallet className="h-3 w-3" /> UPI: {profile.upi_id}
                    </p>
                  )}
                  {riderRatingStats && (
                    <p className="mt-1 inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
                      ★{" "}
                      {riderRatingStats.count > 0
                        ? `${riderRatingStats.avg.toFixed(1)} (${riderRatingStats.count})`
                        : "New"}{" "}
                      • {stats.totalRides} Completed Rides
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !soundEnabled;
                      setSoundEnabled(next);
                      unlockRingtoneAudio();
                      if (next) playOnlineTapTone();
                      else stopIncomingBellRingtone();
                    }}
                    title="Toggle Beep Alert"
                    className={`flex h-10 w-10 items-center justify-center rounded-xl border transition ${
                      soundEnabled
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                        : "border-slate-800 bg-slate-950 text-slate-500"
                    }`}
                  >
                    {soundEnabled ? (
                      <Bell className="h-4 w-4" />
                    ) : (
                      <BellOff className="h-4 w-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={togglingOnline || !canGoOnline}
                    onClick={handleToggleOnline}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition disabled:opacity-50 ${
                      profile.is_online && canGoOnline
                        ? "bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/25"
                        : "border border-slate-700 bg-slate-950 text-slate-200 hover:border-emerald-500/40"
                    }`}
                  >
                    {togglingOnline ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Power className="h-4 w-4" />
                    )}
                    {profile.is_online && canGoOnline
                      ? t.capOnline
                      : t.capGoOnline}
                  </button>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-950/70 px-3 py-2 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      profile.is_online
                        ? "bg-emerald-400 animate-pulse"
                        : "bg-slate-600"
                    }`}
                  />
                  {profile.is_online ? gpsStatus : t.capOfflineHint}
                </span>
                <span className="font-semibold text-emerald-400">
                  {t.capGpsSync}
                </span>
              </div>

              {/* Earnings Grid */}
              <div className="mt-4 grid grid-cols-3 gap-2.5">
                <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-3 text-center">
                  <p className="text-xl font-black text-white">
                    {stats.totalRides}
                  </p>
                  <p className="text-[10px] text-slate-400">{t.capTotalRides}</p>
                </div>
                <div className="rounded-2xl border border-emerald-500/25 bg-emerald-950/30 p-3 text-center">
                  <p className="text-xl font-black text-emerald-400">
                    ₹{stats.totalEarned}
                  </p>
                  <p className="text-[10px] text-emerald-300/80">
                    {t.capTotalEarned}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-3 text-center">
                  <p className="text-xl font-black text-emerald-400">₹0</p>
                  <p className="text-[10px] text-slate-400">{t.capCommPaid}</p>
                </div>
              </div>
            </div>

            {kycNotice && (
              <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                {kycNotice}
              </div>
            )}

            {/* ================= KYC WORKFLOW ================= */}
            {!kycLoaded ? (
              <div className="flex items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/50 py-8 text-xs text-slate-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-emerald-400" />
                KYC status check ho raha hai...
              </div>
            ) : needsKycForm ? (
              <RiderKycForm
                profile={profile}
                existingKyc={riderKyc}
                mode="full"
                onSubmitted={(saved) => {
                  setRiderKyc(saved);
                  setKycNotice(
                    "KYC successfully submit ho gaya! Admin review ke baad aap rides accept kar payenge."
                  );
                }}
              />
            ) : isKycPending && riderKyc ? (
              <div className="rounded-3xl border border-amber-500/35 bg-amber-500/10 p-5 space-y-3">
                <div className="flex items-start gap-3">
                  <Clock className="mt-0.5 h-6 w-6 shrink-0 text-amber-400" />
                  <div>
                    <h2 className="text-base font-black text-amber-200">
                      ⏳ {t.capKycPendingTitle}
                    </h2>
                    <p className="mt-1 text-xs text-amber-100/80">
                      {t.capKycSubmittedOn}:{" "}
                      {formatIndianDate(riderKyc.submitted_at)} •{" "}
                      {t.capKycPendingDesc}
                    </p>
                  </div>
                </div>

                <div className="grid gap-2 rounded-2xl border border-amber-500/20 bg-slate-950/70 p-3.5 text-xs sm:grid-cols-2">
                  <div>
                    <span className="text-slate-400">{t.kycFullName}:</span>{" "}
                    <span className="font-semibold text-white">
                      {riderKyc.full_name}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">{t.kycFatherName}:</span>{" "}
                    <span className="font-semibold text-white">
                      {riderKyc.father_name}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">{t.kycDob}:</span>{" "}
                    <span className="font-semibold text-white">
                      {formatIndianDate(riderKyc.dob)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">{t.kycAadhaar}:</span>{" "}
                    <span className="font-mono text-emerald-300">
                      XXXX-XXXX-{riderKyc.aadhaar_number.slice(-4)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">{t.kycPan}:</span>{" "}
                    <span className="font-mono text-emerald-300">
                      {riderKyc.pan_number}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">{t.kycRc}:</span>{" "}
                    <span className="font-mono text-emerald-300">
                      {riderKyc.rc_number}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-300">
                    <FileText className="h-3 w-3" /> {t.capKycCompUploaded}
                  </span>
                  {missingOptionalDocs.length > 0 && (
                    <span className="rounded-full bg-amber-500/20 px-2.5 py-1 font-semibold text-amber-200">
                      {t.optional}: {missingOptionalDocs.join(", ")}
                    </span>
                  )}
                </div>
              </div>
            ) : isKycApproved && riderKyc ? (
              <>
                {/* 12-Month Optional Docs Reminder Banner */}
                {missingOptionalDocs.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs text-amber-100">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                      <div>
                        <p className="font-bold text-amber-200">
                          ⚠️ {t.capKycOptPendingBanner} (
                          {formatIndianDate(riderKyc.optional_docs_due_at)})
                        </p>
                        <p className="mt-1 text-[11px] text-amber-100/80">
                          <strong>{missingOptionalDocs.join(", ")}</strong> •{" "}
                          {t.capOptionalNote}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowOptionalDocsModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 transition hover:bg-amber-400"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {t.capKycUpdateDocsBtn}
                    </button>
                  </div>
                )}

                {/* Blocked notice if KYC approved but Admin turned off is_verified */}
                {!profile.is_verified && (
                  <div className="flex items-start gap-3 rounded-2xl border border-red-500/35 bg-red-500/10 p-4 text-xs text-red-200">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
                    <div>
                      <p className="font-bold text-red-300">
                        {t.capAccountPausedTitle}
                      </p>
                      <p className="mt-1 text-red-100/80">
                        {t.capAccountPausedDesc}
                      </p>
                    </div>
                  </div>
                )}
              </>
            ) : null}

            {actionError && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-300">
                {actionError}
              </div>
            )}

            {/* ================= ACTIVE RIDE CONTROLS ================= */}
            {activeRide ? (
              <div className="space-y-4">
                <div className="rounded-3xl border border-emerald-500/35 bg-slate-900/90 p-5 shadow-xl">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {t.capActive} • {activeRide.status}
                    </span>
                    <span className="inline-flex items-center gap-1 text-lg font-black text-emerald-400">
                      <IndianRupee className="h-4 w-4" />
                      {activeRide.fare_amount}
                    </span>
                  </div>

                  {/* Zero-Surprise Route Card */}
                  <div className="mt-4 space-y-2.5 rounded-2xl bg-slate-950/80 p-3.5 text-xs">
                    <div className="flex items-start gap-2">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                      <div>
                        <p className="text-[10px] font-bold uppercase text-emerald-400">
                          {t.capPickup}
                        </p>
                        <p className="text-slate-200">
                          {activeRide.pickup_address}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                      <div>
                        <p className="text-[10px] font-bold uppercase text-red-400">
                          {t.capDrop} ({activeRide.distance_km} km)
                        </p>
                        <p className="text-slate-200">
                          {activeRide.drop_address}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Customer Info & Call */}
                  {customerProfile && (
                    <div className="mt-3 flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5">
                      <div>
                        <p className="text-[10px] text-slate-400">
                          {t.capCustomer}
                        </p>
                        <p className="text-sm font-bold text-white">
                          {customerProfile.full_name}
                        </p>
                        {!customerProfile.phone?.trim() && (
                          <p className="text-[10px] text-slate-400">
                            Number Hidden (Privacy Mode)
                          </p>
                        )}
                      </div>
                      {customerProfile.phone?.trim() ? (
                        <a
                          href={`tel:${customerProfile.phone}`}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500 hover:text-slate-950"
                        >
                          <Phone className="h-3.5 w-3.5" />
                          {t.rideCall}
                        </a>
                      ) : (
                        <span className="rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[10px] font-bold text-slate-400">
                          Chat Only
                        </span>
                      )}
                    </div>
                  )}

                  {/* Rider Safety: 1-Tap SOS 112 & Report Customer Proof */}
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <a
                      href="tel:112"
                      onClick={() => void handleRiderSafetyReport("SOS")}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/15 py-2 text-xs font-bold text-red-300 hover:bg-red-500 hover:text-white"
                    >
                      🚨 SOS 112 (Log Proof)
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleRiderSafetyReport("Report Customer")}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 py-2 text-xs font-bold text-amber-300 hover:bg-amber-500/25"
                    >
                      ⚠️ Report Customer
                    </button>
                  </div>

                  {/* Step Controls */}
                  <div className="mt-4 space-y-2.5">
                    {(activeRide.status === "accepted" ||
                      activeRide.status === "arrived") && (
                      <a
                        href={getGoogleMapsNavUrl(
                          activeRide.pickup_lat,
                          activeRide.pickup_lng
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 py-3 text-xs font-bold text-sky-300 transition hover:bg-sky-500/25"
                      >
                        <Navigation className="h-4 w-4" />
                        {t.capNavPickup}
                      </a>
                    )}

                    {activeRide.status === "accepted" && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleMarkArrived}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 py-3 text-sm font-extrabold text-slate-950 transition hover:bg-amber-400 disabled:opacity-60"
                      >
                        {actionBusy && (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        )}
                        {t.capReachedPickup}
                      </button>
                    )}

                    {(activeRide.status === "accepted" ||
                      activeRide.status === "arrived") && (
                      <>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => setShowCancelModal(true)}
                          className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-500/35 bg-red-500/10 py-2.5 text-xs font-bold text-red-300 transition hover:bg-red-500/20"
                        >
                          Cancel Ride
                        </button>
                        <CancelRideModal
                          open={showCancelModal}
                          role="rider"
                          busy={actionBusy}
                          onClose={() => setShowCancelModal(false)}
                          onConfirm={handleCaptainCancelRide}
                        />
                      </>
                    )}

                    {activeRide.status === "arrived" && (
                      <div className="space-y-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-950/30 p-3.5">
                        <label className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                          <KeyRound className="h-4 w-4" />
                          {t.capEnterOtp}
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            maxLength={4}
                            inputMode="numeric"
                            value={otpInput}
                            onChange={(e) =>
                              setOtpInput(e.target.value.replace(/\D/g, ""))
                            }
                            placeholder="1234"
                            className="flex-1 rounded-xl border border-emerald-500/40 bg-slate-950 px-4 py-2.5 text-center font-mono text-lg font-black tracking-[0.35em] text-white focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={otpInput.length !== 4 || actionBusy}
                            onClick={handleStartRideWithOtp}
                            className="rounded-xl bg-emerald-500 px-5 text-xs font-black text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                          >
                            {t.capStartRide}
                          </button>
                        </div>
                      </div>
                    )}

                    <CaptainRideProofBox
                      ride={activeRide}
                      onRideUpdated={(upd) => setActiveRide(upd)}
                    />

                    {activeRide.status === "started" && (
                      <>
                        <a
                          href={getGoogleMapsNavUrl(
                            activeRide.drop_lat,
                            activeRide.drop_lng
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 py-3 text-xs font-bold text-sky-300 transition hover:bg-sky-500/25"
                        >
                          <Navigation className="h-4 w-4" />
                          {t.capNavDrop}
                        </a>

                        {!showQrPanel ? (
                          <button
                            type="button"
                            onClick={() => setShowQrPanel(true)}
                            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3.5 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:bg-emerald-400"
                          >
                            <MapPin className="h-4 w-4" />
                            Reached Drop (Show QR &amp; Collect ₹{activeRide.fare_amount})
                          </button>
                        ) : (() => {
                          const origFare = Number(activeRide.fare_amount || 0);
                          const bookedKm = Number(activeRide.distance_km || 0);
                          let payFare = origFare;
                          let drvKm = bookedKm;
                          let isEarly = false;
                          const oLat = Number(profile.current_lat || 0);
                          const oLng = Number(profile.current_lng || 0);
                          const pLat = Number(activeRide.pickup_lat || 0);
                          const pLng = Number(activeRide.pickup_lng || 0);
                          if (activeRide.status === "started" && oLat && oLng && pLat && pLng && bookedKm > 0) {
                            const R = 6371;
                            const dLat = ((oLat - pLat) * Math.PI) / 180;
                            const dLng = ((oLng - pLng) * Math.PI) / 180;
                            const a =
                              Math.sin(dLat / 2) ** 2 +
                              Math.cos((pLat * Math.PI) / 180) *
                                Math.cos((oLat * Math.PI) / 180) *
                                Math.sin(dLng / 2) ** 2;
                            drvKm = Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1.25 * 10) / 10;
                            if (drvKm >= 0.3 && drvKm < bookedKm * 0.85) {
                              const minF = activeRide.vehicle_type === "cab" ? 60 : activeRide.vehicle_type === "auto" ? 30 : 20;
                              payFare = Math.min(origFare, Math.max(minF, Math.round(origFare * (drvKm / bookedKm))));
                              isEarly = payFare < origFare;
                            }
                          }
                          return (
                          <div className="rounded-2xl border border-emerald-500/35 bg-slate-950/90 p-4 space-y-3">
                            <div className="text-center">
                              <p className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                                Reached Drop • Collect ₹{payFare} (₹0 Comm.)
                              </p>
                              {isEarly && (
                                <p className="mt-1.5 inline-block rounded-xl border border-amber-400/40 bg-gradient-to-r from-amber-500/15 via-emerald-500/15 to-sky-500/15 px-3 py-1 text-[11px] font-bold text-amber-200">
                                  ⚡ QR Auto-Updated: ₹{payFare} for {drvKm} / {bookedKm} km{" "}
                                  <span className="ml-1 text-slate-400 line-through">₹{origFare}</span>
                                </p>
                              )}
                              <p className="mt-1 text-[11px] text-slate-400">
                                Customer UPI QR scan karein ya Cash dein — dono ke liye niche Collect Cash dabayein
                              </p>
                            </div>

                            {profile.upi_id && (
                              <div className="flex flex-col items-center rounded-2xl border border-emerald-500/25 bg-white p-3 text-slate-900">
                                <img
                                  src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                                    `upi://pay?pa=${profile.upi_id}&pn=${profile.full_name}&am=${payFare.toFixed(2)}&cu=INR&tn=CRWO+Ride`
                                  )}`}
                                  alt="UPI Payment QR"
                                  className="h-44 w-44 rounded-lg"
                                />
                                <p className="mt-2 text-xs font-black">
                                  Scan &amp; Pay ₹{payFare}
                                </p>
                                <p className="font-mono text-[11px] text-slate-600">
                                  {profile.upi_id}
                                </p>
                              </div>
                            )}

                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => void handleCompleteRide("Cash")}
                              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3.5 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:bg-emerald-400 disabled:opacity-60"
                            >
                              <Banknote className="h-5 w-5" />
                              Collect Cash ₹{payFare}
                            </button>
                          </div>
                          );
                        })()}
                      </>
                    )}
                  </div>
                </div>

                {/* In-App Privacy Chat */}
                <RideChat
                  rideId={activeRide.id}
                  currentUserId={profile.id}
                  peerName={customerProfile?.full_name ?? "Customer"}
                />
              </div>
            ) : !needsKycForm && !isKycPending ? (
              /* ================= INCOMING REQUESTS ================= */
              <div className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300">
                    {t.capIncomingRides} ({incomingRides.length})
                  </h2>
                  <span className="text-[11px] font-semibold text-emerald-400">
                    {t.capZeroSurprise}
                  </span>
                </div>

                {!profile.is_online ? (
                  <div className="rounded-3xl border border-dashed border-slate-800 bg-slate-900/40 p-8 text-center">
                    <Power className="mx-auto mb-2 h-8 w-8 text-slate-600" />
                    <p className="text-sm font-semibold text-slate-300">
                      {t.capOfflineTitle}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {t.capOfflineDesc}
                    </p>
                  </div>
                ) : incomingRides.length === 0 ? (
                  <div className="rounded-3xl border border-emerald-500/15 bg-slate-900/40 p-8 text-center">
                    <Loader2 className="mx-auto mb-2 h-7 w-7 animate-spin text-emerald-400/70" />
                    <p className="text-sm font-semibold text-slate-200">
                      {t.capWaitingTitle}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {t.capWaitingDesc}
                    </p>
                  </div>
                ) : (() => {
                  const capLat = liveGps?.lat ?? profile.current_lat;
                  const capLng = liveGps?.lng ?? profile.current_lng;
                  if (capLat == null || capLng == null) {
                    return (
                      <div className="rounded-3xl border border-amber-500/25 bg-slate-900/60 p-6 text-center space-y-2">
                        <Loader2 className="mx-auto h-6 w-6 animate-spin text-amber-400" />
                        <p className="text-xs font-semibold text-amber-200">
                          Detecting your GPS location (5 km radius filter)...
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.geolocation?.getCurrentPosition(
                              (pos) => setLiveGps({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
                              () => {},
                              { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 }
                            );
                          }}
                          className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200"
                        >
                          Refresh GPS
                        </button>
                      </div>
                    );
                  }
                  const nowMs = Date.now();
                  const maxWaveKm = (createdAt: string) => {
                    const ageSec = (nowMs - new Date(createdAt).getTime()) / 1000;
                    if (!Number.isFinite(ageSec) || ageSec < 15) return 1.5;
                    if (ageSec < 30) return 3.0;
                    return 5.0;
                  };
                  const nearby = incomingRides
                    .filter((ride) => !rejectedIds.includes(ride.id) && matchesServiceMode(ride as Ride & { service_type?: string | null }, profile))
                    .map((ride) => ({
                      ride,
                      pickupAwayKm: approxRoadDistanceKm(
                        capLat,
                        capLng,
                        ride.pickup_lat,
                        ride.pickup_lng
                      ),
                      waveMax: maxWaveKm(ride.created_at),
                    }))
                    .filter((x) => x.pickupAwayKm <= x.waveMax)
                    .sort((a, b) => a.pickupAwayKm - b.pickupAwayKm);

                  if (nearby.length === 0) {
                    return (
                      <div className="rounded-3xl border border-emerald-500/15 bg-slate-900/40 p-8 text-center">
                        <Loader2 className="mx-auto mb-2 h-7 w-7 animate-spin text-emerald-400/70" />
                        <p className="text-sm font-semibold text-slate-200">
                          No rides within 5 km right now
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Only pickups within 5 km of your live location are shown.
                        </p>
                      </div>
                    );
                  }

                  return nearby.map(({ ride, pickupAwayKm }) => (
                    <div
                      key={ride.id}
                      className="rounded-3xl border border-emerald-500/35 bg-slate-900/90 p-5 shadow-xl shadow-emerald-950/30"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-full border border-sky-500/30 bg-sky-500/15 px-2.5 py-0.5 text-[10px] font-bold text-sky-300">
                              📍 Pickup: {pickupAwayKm} km away
                            </span>
                            {(ride as Ride & { service_type?: string }).service_type === "parcel" && (
                              <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-black uppercase text-amber-300">
                                📦 PARCEL
                              </span>
                            )}
                            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                              {VEHICLE_META[ride.vehicle_type].emoji} Drop Trip:{" "}
                              {ride.distance_km} km • {t.zeroComm}
                            </span>
                          </div>
                          <p className="mt-2 text-2xl font-black text-emerald-400">
                            ₹{ride.fare_amount}
                            <span className="ml-1.5 text-xs font-medium text-slate-400">
                              {t.capFullYours}
                            </span>
                          </p>
                        </div>
                        <span className="text-[10px] text-slate-500">
                          {new Date(ride.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>

                      <div className="mt-3 space-y-2 rounded-2xl bg-slate-950/80 p-3 text-xs">
                        <div className="flex items-start gap-2">
                          <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                          <p className="text-slate-300">
                            {ride.pickup_address}
                          </p>
                        </div>
                        <div className="flex items-start gap-2">
                          <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-red-400" />
                          <p className="font-medium text-white">
                            {ride.drop_address}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            stopIncomingBellRingtone();
                            setRejectedIds((prev) =>
                              prev.includes(ride.id) ? prev : [...prev, ride.id]
                            );
                          }}
                          className="rounded-xl border border-red-500/35 bg-red-500/10 py-3.5 text-xs font-bold text-red-300 transition hover:bg-red-500/20"
                        >
                          Reject
                        </button>
                        <button
                          type="button"
                          disabled={
                            acceptingId === ride.id || !profile.is_verified
                          }
                          onClick={() => handleAcceptRide(ride)}
                          className="col-span-2 flex items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3.5 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-50"
                        >
                          {acceptingId === ride.id && (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          )}
                          {t.capAcceptRide} (₹{ride.fare_amount})
                        </button>
                      </div>
                    </div>
                  ));
                })()}
              </div>
            ) : null}
              </>
            )}
          </>
        )}
      </main>

      {/* Update Pending Optional Docs Modal */}
      {showOptionalDocsModal && profile && riderKyc && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-3 backdrop-blur-sm sm:items-center">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto">
            <RiderKycForm
              profile={profile}
              existingKyc={riderKyc}
              mode="optional_only"
              onCancel={() => setShowOptionalDocsModal(false)}
              onSubmitted={(updated) => {
                setRiderKyc(updated);
                setShowOptionalDocsModal(false);
                setKycNotice(
                  "Pending documents successfully save ho gaye! Aapka verified status active hai."
                );
              }}
            />
          </div>
        </div>
      )}

      {/* 5-Star Rate Customer Modal */}
      {ratingModalRideId && profile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-amber-500/35 bg-slate-900 p-6 text-center space-y-4">
            <h3 className="text-base font-black text-white">Rate Customer</h3>
            <p className="text-xs text-slate-400">
              How was your experience with the passenger?
            </p>
            <div className="flex justify-center gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={async () => {
                    const rid = ratingModalRideId;
                    setRatingModalRideId(null);
                    await supabase.from("ride_messages").insert({
                      ride_id: rid,
                      sender_id: profile.id,
                      message: `__CRWO_RATING__:${n}`,
                    });
                  }}
                  className="h-11 w-11 rounded-2xl border border-amber-400/40 bg-amber-500/10 text-xl font-black text-amber-300 transition hover:bg-amber-400 hover:text-slate-950"
                >
                  ★
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setRatingModalRideId(null)}
              className="text-xs font-semibold text-slate-400 hover:text-slate-200"
            >
              Skip
            </button>
          </div>
        </div>
      )}

      {showLimitPopup && profile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-red-500/45 bg-slate-900 p-6 text-center space-y-4 shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-500/15 text-red-400">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h3 className="text-base font-black text-white">
              Account Temporarily Offline
            </h3>
            <p className="text-xs leading-relaxed text-slate-300">
              {billingBlockedDue
                ? `Aapka Maintenance Wallet ₹99 ki limit se upar (₹${maintenanceDue.toFixed(2)}) ho gaya hai. Online aane ke liye kam se कम ₹${Math.max(1, Math.ceil(maintenanceDue - 98))} clear karein.`
                : "Aapka ₹99 Monthly Subscription inactive/expired hai. Online aane ke liye Support Us mein pay karein ya 2% plan chunein."}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowLimitPopup(false)}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-bold text-slate-300"
              >
                Later
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowLimitPopup(false);
                  setCapTab("support");
                }}
                className="flex-1 rounded-xl bg-amber-400 py-2.5 text-xs font-black text-slate-950 hover:bg-amber-300"
              >
                Pay &amp; Go Online
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
