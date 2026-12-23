"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Heart,
  Loader2,
  LocateFixed,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";
import AppHeader from "@/components/AppHeader";
import CustomerFoodTab from "@/components/CustomerFoodTab";
import AuthPanel from "@/components/AuthPanel";
import CustomerPanelExtras from "@/components/CustomerPanelExtras";
import HelpSupportBox from "@/components/HelpSupportBox";
import RideChat from "@/components/RideChat";
import CancelRideModal from "@/components/CancelRideModal";
import { useLanguage } from "@/components/LanguageProvider";
import { getVehicleLabel, getVehicleSub } from "@/lib/i18n";
import {
  DEFAULT_RATE_CARDS,
  VEHICLE_META,
  isSupabaseConfigured,
  supabase,
  type Profile,
  type RateCard,
  type Ride,
  type RideStatus,
  type VehicleType,
} from "@/lib/supabase";
import {
  calculateFare,
  getGoogleMapsNavUrl,
  getRoadDistanceAndEta,
  getUpiPayUrl,
  reverseGeocode,
  searchAddress,
  type PlaceSuggestion,
  type RouteEstimate,
} from "@/lib/maps";

const FreeMap = dynamic(() => import("@/components/FreeMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-64 w-full items-center justify-center rounded-2xl border border-emerald-500/20 bg-slate-900 text-xs text-slate-400">
      <Loader2 className="mr-2 h-4 w-4 animate-spin text-emerald-400" />
      Map load ho raha hai...
    </div>
  ),
});

const TIMELINE_STEPS: { key: RideStatus; label: string; sub: string }[] = [
  { key: "searching", label: "Searching", sub: "Nearby owners ko bheja" },
  { key: "accepted", label: "Accepted", sub: "Owner aa raha hai" },
  { key: "arrived", label: "Arrived", sub: "Pickup par pahunch gaye" },
  { key: "started", label: "Started", sub: "Safar shuru hai" },
  { key: "completed", label: "Completed", sub: "Safar poora hua" },
];

function generateOtp(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export default function RidePage() {
  const { t } = useLanguage();
  const [authLoading, setAuthLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [custTab, setCustTab] = useState<"book" | "history" | "profile">("book");
  const [authInitialMode, setAuthInitialMode] = useState<"signin" | "signup">(
    "signin"
  );

  // Rate cards
  const [rateCards, setRateCards] =
    useState<Record<VehicleType, RateCard>>(DEFAULT_RATE_CARDS);

  // Pickup & Drop
  const [pickup, setPickup] = useState<{
    address: string;
    lat: number;
    lng: number;
  } | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [editingPickup, setEditingPickup] = useState(false);
  const [pickupQuery, setPickupQuery] = useState("");
  const [pickupSuggestions, setPickupSuggestions] = useState<PlaceSuggestion[]>(
    []
  );

  const [dropQuery, setDropQuery] = useState("");
  const [dropSuggestions, setDropSuggestions] = useState<PlaceSuggestion[]>([]);
  const [dropSearching, setDropSearching] = useState(false);
  const [drop, setDrop] = useState<{
    address: string;
    lat: number;
    lng: number;
  } | null>(null);

  // Route & booking
  const [route, setRoute] = useState<RouteEstimate | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [customerSection, setCustomerSection] = useState<"ride" | "food">("ride");
  const [vehicleType, setVehicleType] = useState<VehicleType>("bike");
  const [booking, setBooking] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Active ride & owner info
  const [activeRide, setActiveRide] = useState<Ride | null>(null);
  const [assignedOwner, setAssignedOwner] = useState<Profile | null>(null);
  const [ownerStats, setOwnerStats] = useState<{ avg: number; count: number; completed: number } | null>(null);
  const [ratedRides, setRatedRides] = useState<Record<string, number>>({});
  const [isFavorite, setIsFavorite] = useState(false);
  const [favBusy, setFavBusy] = useState(false);
  const [upiCopied, setUpiCopied] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);

  const dropDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pickupDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bookingRef = useRef(false);
  const rideSessionSeqRef = useRef(0);
  const loadedOwnerRef = useRef<string | null>(null);
  const selfCancelledRef = useRef(false);

  // Load live rate cards
  const fetchRateCards = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    const { data } = await supabase.from("rate_cards").select("*");
    if (data && data.length > 0) {
      const next: Record<VehicleType, RateCard> = { ...DEFAULT_RATE_CARDS };
      for (const row of data as RateCard[]) {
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
  }, []);

  const loadOwnerAndFavorite = useCallback(
    async (riderId: string, customerId: string) => {
      const [{ data: ownerData }, { data: favData }] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, full_name, phone, vehicle_type, vehicle_number, upi_id, avatar_url, current_lat, current_lng, is_online, is_verified, last_location_at")
          .eq("id", riderId)
          .maybeSingle(),
        supabase
          .from("favorite_riders")
          .select("id")
          .eq("customer_id", customerId)
          .eq("rider_id", riderId)
          .maybeSingle(),
      ]);
      if (ownerData) setAssignedOwner(ownerData as Profile);
      setIsFavorite(Boolean(favData));
      const { data: compRides } = await supabase
        .from("rides")
        .select("id")
        .eq("rider_id", riderId)
        .eq("status", "completed")
        .limit(200);
      const ids = (compRides ?? []).map((x: { id: string }) => x.id);
      let avg = 0;
      let cnt = 0;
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
        cnt = vals.length;
        avg = cnt > 0 ? vals.reduce((a: number, b: number) => a + b, 0) / cnt : 0;
      }
      setOwnerStats({ avg, count: cnt, completed: ids.length });
    },
    []
  );

  // Initial auth + active ride restore
  useEffect(() => {
    let mounted = true;
    async function init() {
      await fetchRateCards();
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
        setProfile(prof as Profile);

        const { data: rideData } = await supabase
          .from("rides")
          .select("*")
          .eq("customer_id", user.id)
          .in("status", ["searching", "accepted", "arrived", "started"])
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (mounted && rideData) {
          const ride = rideData as Ride;
          setActiveRide(ride);
          if (ride.rider_id) {
            await loadOwnerAndFavorite(ride.rider_id, user.id);
          }
        }
      }
      if (mounted) setAuthLoading(false);
    }
    init();
    return () => {
      mounted = false;
    };
  }, [fetchRateCards, loadOwnerAndFavorite]);

  // Auto GPS pickup detection
  const detectPickup = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsError(
        "Browser GPS is not supported. Please search your pickup location manually."
      );
      return;
    }

    setGpsLoading(true);
    setGpsError(null);
    let bestAcc = Infinity;

    const applyWebCoords = async (latitude: number, longitude: number, accuracy: number) => {
      if (accuracy > bestAcc && bestAcc <= 150) return;
      bestAcc = accuracy;
      setPickup((prev) => ({
        address: prev?.address || "Current Location",
        lat: latitude,
        lng: longitude,
      }));
      setEditingPickup(false);
      setGpsLoading(false);
      const addr = await reverseGeocode(latitude, longitude);
      if (accuracy <= bestAcc) {
        setPickup({ address: addr, lat: latitude, lng: longitude });
      }
    };

    // Fast initial preview (<1s) if reasonably accurate (<=150m)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (pos.coords.accuracy <= 150) {
          void applyWebCoords(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
        }
      },
      () => {},
      { enableHighAccuracy: false, timeout: 2000, maximumAge: 15000 }
    );

    // High-accuracy GPS lock (refines pin silently if better)
    navigator.geolocation.getCurrentPosition(
      (pos) => void applyWebCoords(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy),
      () => {
        if (bestAcc === Infinity) {
          setGpsError(
            "Location permission denied or unavailable. Please allow GPS or search Pickup manually."
          );
          setEditingPickup(true);
          setGpsLoading(false);
        }
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 0 }
    );
  }, []);

  useEffect(() => {
    if (profile && !activeRide && !pickup) {
      const id = setTimeout(() => {
        detectPickup();
      }, 0);
      return () => clearTimeout(id);
    }
  }, [profile, activeRide, pickup, detectPickup]);

  // Drop autocomplete search (200ms debounce + AbortController)
  useEffect(() => {
    if (dropDebounceRef.current) clearTimeout(dropDebounceRef.current);
    const trimmed = dropQuery.trim();
    if (trimmed.length < 3 || (drop && drop.address === dropQuery)) {
      return;
    }

    const controller = new AbortController();
    dropDebounceRef.current = setTimeout(async () => {
      setDropSearching(true);
      try {
        const results = await searchAddress(
          trimmed,
          pickup?.lat,
          pickup?.lng,
          controller.signal
        );
        setDropSuggestions(results);
      } catch {
        // Ignore aborted requests
      } finally {
        if (!controller.signal.aborted) {
          setDropSearching(false);
        }
      }
    }, 200);

    return () => {
      if (dropDebounceRef.current) clearTimeout(dropDebounceRef.current);
      controller.abort();
    };
  }, [dropQuery, drop, pickup?.lat, pickup?.lng]);

  // Pickup manual search (200ms debounce + AbortController)
  useEffect(() => {
    if (pickupDebounceRef.current) clearTimeout(pickupDebounceRef.current);
    const trimmed = pickupQuery.trim();
    if (trimmed.length < 3) return;

    const controller = new AbortController();
    pickupDebounceRef.current = setTimeout(async () => {
      try {
        const results = await searchAddress(
          trimmed,
          pickup?.lat,
          pickup?.lng,
          controller.signal
        );
        setPickupSuggestions(results);
      } catch {
        // Ignore aborted requests
      }
    }, 200);

    return () => {
      if (pickupDebounceRef.current) clearTimeout(pickupDebounceRef.current);
      controller.abort();
    };
  }, [pickupQuery, pickup?.lat, pickup?.lng]);

  // Distance & ETA calculation via OSRM
  useEffect(() => {
    if (!pickup || !drop) return;
    let active = true;

    async function calcRoute() {
      if (!pickup || !drop) return;
      setRouteLoading(true);
      const estimate = await getRoadDistanceAndEta(
        pickup.lat,
        pickup.lng,
        drop.lat,
        drop.lng
      );
      if (active) {
        setRoute(estimate);
        setRouteLoading(false);
      }
    }
    calcRoute();
    return () => {
      active = false;
    };
  }, [pickup, drop]);

  // Realtime subscription on activeRide
  const activeRideId = activeRide?.id;
  const currentUserId = profile?.id;

  useEffect(() => {
    if (!activeRideId || !currentUserId || !isSupabaseConfigured) return;

    const mySeq = ++rideSessionSeqRef.current;
    let active = true;

    const channel = supabase
      .channel(`customer-ride-${activeRideId}-${mySeq}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "rides",
          filter: `id=eq.${activeRideId}`,
        },
        (payload) => {
          if (!active || mySeq !== rideSessionSeqRef.current) return;
          const updated = payload.new as Ride;
          setActiveRide(updated);
          if (updated.rider_id && loadedOwnerRef.current !== updated.rider_id) {
            loadedOwnerRef.current = updated.rider_id;
            void loadOwnerAndFavorite(updated.rider_id, currentUserId);
          }
        }
      )
      .subscribe();

    const poll = setInterval(async () => {
      if (!active || mySeq !== rideSessionSeqRef.current) return;
      const { data } = await supabase
        .from("rides")
        .select("*")
        .eq("id", activeRideId)
        .maybeSingle();
      if (!active || mySeq !== rideSessionSeqRef.current) return;
      if (data) {
        const latest = data as Ride;
        setActiveRide((curr) =>
          !curr || curr.id !== latest.id
            ? curr
            : curr.status === latest.status && curr.rider_id === latest.rider_id && curr.fare_amount === latest.fare_amount
              ? curr
              : latest
        );
        if (latest.rider_id && loadedOwnerRef.current !== latest.rider_id) {
          loadedOwnerRef.current = latest.rider_id;
          void loadOwnerAndFavorite(latest.rider_id, currentUserId);
        }
      }
    }, 25000);

    return () => {
      active = false;
      clearInterval(poll);
      supabase.removeChannel(channel);
    };
  }, [activeRideId, currentUserId, loadOwnerAndFavorite]);

  // Realtime subscription on assigned owner GPS position
  const assignedOwnerId = assignedOwner?.id;
  useEffect(() => {
    if (!assignedOwnerId || !isSupabaseConfigured) return;

    const channel = supabase
      .channel(`owner-live-${assignedOwnerId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "profiles",
          filter: `id=eq.${assignedOwnerId}`,
        },
        (payload) => {
          setAssignedOwner(payload.new as Profile);
        }
      )
      .subscribe();

    const pollOwner = setInterval(async () => {
      const { data } = await supabase
        .from("profiles")
        .select("id, full_name, phone, vehicle_type, vehicle_number, upi_id, avatar_url, current_lat, current_lng, is_online, is_verified, last_location_at")
        .eq("id", assignedOwnerId)
        .maybeSingle();
      if (data) setAssignedOwner(data as Profile);
    }, 25000);

    return () => {
      clearInterval(pollOwner);
      supabase.removeChannel(channel);
    };
  }, [assignedOwnerId]);

  // Auto-return customer to fresh booking screen 6s after ride completes, or immediately if cancelled
  const activeRideStatus = activeRide?.status;
  useEffect(() => {
    if (activeRideStatus === "cancelled") {
      rideSessionSeqRef.current += 1;
      loadedOwnerRef.current = null;
      setActiveRide(null);
      setAssignedOwner(null);
      setOwnerStats(null);
      if (!selfCancelledRef.current) {
        setActionError("Ride was cancelled.");
      }
      selfCancelledRef.current = false;
      return;
    }
    if (activeRideStatus !== "completed") return;
    const timer = setTimeout(() => {
      rideSessionSeqRef.current += 1;
      loadedOwnerRef.current = null;
      setActiveRide(null);
      setAssignedOwner(null);
      setDrop(null);
      setDropQuery("");
      setRoute(null);
      setActionError(null);
    }, 6000);
    return () => clearTimeout(timer);
  }, [activeRideStatus]);

  const fareByVehicle = useMemo(() => {
    const km = route?.distanceKm ?? 0;
    return {
      bike: calculateFare(km, rateCards.bike),
      auto: calculateFare(km, rateCards.auto),
      cab: calculateFare(km, rateCards.cab),
    };
  }, [route?.distanceKm, rateCards]);

  async function handleBookRide() {
    if (!profile || !pickup || !drop || !route || booking || bookingRef.current) return;
    bookingRef.current = true;
    setActionError(null);
    setBooking(true);

    try {
      // Prevent creating duplicate active rides
      const { data: existing } = await supabase
        .from("rides")
        .select("*")
        .eq("customer_id", profile.id)
        .in("status", ["searching", "accepted", "arrived", "started"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existing) {
        loadedOwnerRef.current = null;
        setActiveRide(existing as Ride);
        if ((existing as Ride).rider_id) {
          void loadOwnerAndFavorite((existing as Ride).rider_id as string, profile.id);
        }
        return;
      }

      const fareAmount = fareByVehicle[vehicleType];
      const otpCode = generateOtp();

      const { data, error } = await supabase
        .from("rides")
        .insert({
          customer_id: profile.id,
          vehicle_type: vehicleType,
          pickup_address: pickup.address,
          pickup_lat: pickup.lat,
          pickup_lng: pickup.lng,
          drop_address: drop.address,
          drop_lat: drop.lat,
          drop_lng: drop.lng,
          distance_km: route.distanceKm,
          fare_amount: fareAmount,
          company_commission: 0,
          otp_code: otpCode,
          status: "searching",
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23505") {
          const { data: activeRow } = await supabase
            .from("rides")
            .select("*")
            .eq("customer_id", profile.id)
            .in("status", ["searching", "accepted", "arrived", "started"])
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (activeRow) {
            setActiveRide(activeRow as Ride);
            return;
          }
        }
        throw error;
      }
      loadedOwnerRef.current = null;
      setActiveRide(data as Ride);
      setAssignedOwner(null);
      setIsFavorite(false);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Ride book nahi ho payi."
      );
    } finally {
      bookingRef.current = false;
      setBooking(false);
    }
  }

  async function handleCancelRide(reason: string) {
    if (!activeRide || cancelling) return;
    const targetId = activeRide.id;
    const cleanReason = reason.trim() || "Cancelled by customer";
    setShowCancelModal(false);
    setCancelling(true);
    setActionError(null);
    selfCancelledRef.current = true;
    rideSessionSeqRef.current += 1;

    const { data, error } = await supabase
      .from("rides")
      .update({
        status: "cancelled",
        cancel_reason: cleanReason,
        cancelled_by: "customer",
      })
      .eq("id", targetId)
      .in("status", ["searching", "accepted", "arrived"])
      .select("*")
      .maybeSingle();

    if (error) {
      // Fallback if optional cancel columns are unavailable
      const fb = await supabase
        .from("rides")
        .update({ status: "cancelled" })
        .eq("id", targetId)
        .in("status", ["searching", "accepted", "arrived"])
        .select("*")
        .maybeSingle();
      if (fb.error) {
        selfCancelledRef.current = false;
        setActionError(fb.error.message);
        setCancelling(false);
        return;
      }
      if (!fb.data) {
        selfCancelledRef.current = false;
        setActionError("Ride already started — cannot cancel after OTP verification.");
        setCancelling(false);
        return;
      }
    } else if (!data) {
      selfCancelledRef.current = false;
      const { data: latest } = await supabase
        .from("rides")
        .select("*")
        .eq("id", targetId)
        .maybeSingle();
      if (latest && latest.status === "cancelled") {
        loadedOwnerRef.current = null;
        setActiveRide(null);
        setAssignedOwner(null);
        setOwnerStats(null);
      } else {
        setActionError("Ride already started — cannot cancel after OTP verification.");
      }
      setCancelling(false);
      return;
    }

    loadedOwnerRef.current = null;
    setActiveRide(null);
    setAssignedOwner(null);
    setOwnerStats(null);
    setCancelling(false);
  }

  async function handleRateOwner(stars: number) {
    if (!activeRide || !profile || ratedRides[activeRide.id]) return;
    setRatedRides((prev) => ({ ...prev, [activeRide.id]: stars }));
    await supabase.from("ride_messages").insert({
      ride_id: activeRide.id,
      sender_id: profile.id,
      message: `__CRWO_RATING__:${stars}`,
    });
  }

  async function handleToggleFavorite() {
    if (!profile || !assignedOwner || favBusy) return;
    setFavBusy(true);
    if (isFavorite) {
      await supabase
        .from("favorite_riders")
        .delete()
        .eq("customer_id", profile.id)
        .eq("rider_id", assignedOwner.id);
      setIsFavorite(false);
    } else {
      const { error } = await supabase.from("favorite_riders").insert({
        customer_id: profile.id,
        rider_id: assignedOwner.id,
      });
      if (!error) setIsFavorite(true);
    }
    setFavBusy(false);
  }

  async function handleCopyUpi(upi: string) {
    try {
      await navigator.clipboard.writeText(upi);
      setUpiCopied(true);
      setTimeout(() => setUpiCopied(false), 2000);
    } catch {
      setUpiCopied(false);
    }
  }

  async function handleSignOut(nextMode: "signin" | "signup" = "signin") {
    await supabase.auth.signOut();
    setAuthInitialMode(nextMode);
    setProfile(null);
    setActiveRide(null);
    setAssignedOwner(null);
  }

  function handleResetNewRide() {
    setActiveRide(null);
    setAssignedOwner(null);
    setDrop(null);
    setDropQuery("");
    setDropSuggestions([]);
    setRoute(null);
    setIsFavorite(false);
    fetchRateCards();
  }

  const handleMapSelectDrop = useCallback(async (lat: number, lng: number) => {
    const fallbackLabel = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    setDrop({ address: fallbackLabel, lat, lng });
    setDropQuery(fallbackLabel);
    setDropSuggestions([]);

    const resolvedLabel = await reverseGeocode(lat, lng);
    setDrop((curr) =>
      curr && curr.lat === lat && curr.lng === lng
        ? { address: resolvedLabel, lat, lng }
        : curr
    );
    setDropQuery(resolvedLabel);
  }, []);

  const currentStepIndex = activeRide
    ? TIMELINE_STEPS.findIndex((s) => s.key === activeRide.status)
    : -1;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <AppHeader
        userName={profile?.full_name}
        onSignOut={profile ? () => void handleSignOut("signin") : undefined}
      />

      <main className="mx-auto max-w-2xl px-4 pb-16 pt-6">
        {authLoading ? (
          <div className="flex flex-col items-center justify-center py-24 text-slate-400">
            <Loader2 className="mb-3 h-7 w-7 animate-spin text-emerald-400" />
            <p className="text-sm">{t.loading}</p>
          </div>
        ) : !profile ? (
          <AuthPanel
            key={authInitialMode}
            defaultRole="customer"
            initialMode={authInitialMode}
            allowRoleSwitch={false}
            title={t.authRideTitle}
            subtitle={t.authRideSubtitle}
            onAuthenticated={(prof) => setProfile(prof)}
          />
        ) : customerSection === "food" ? (
          <div className="space-y-4">
            <div className="flex items-center gap-1 rounded-2xl border border-slate-800 bg-slate-900 p-1 text-xs font-black">
              <button
                type="button"
                onClick={() => setCustomerSection("ride")}
                className="flex-1 rounded-xl py-2 text-slate-400"
              >
                🚗 Book Ride
              </button>
              <button
                type="button"
                onClick={() => setCustomerSection("food")}
                className="flex-1 rounded-xl bg-amber-400 py-2 text-slate-950"
              >
                🍔 Order Food
              </button>
            </div>
            <CustomerFoodTab profile={profile} />
          </div>
        ) : activeRide ? (
          /* ================= ACTIVE / COMPLETED RIDE VIEW ================= */
          <div className="space-y-4">
            {/* Top Status Card */}
            <div className="rounded-3xl border border-emerald-500/25 bg-slate-900/90 p-5 shadow-xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                    {activeRide.status === "searching" && (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    )}
                    {activeRide.status === "completed" && (
                      <CheckCircle2 className="h-3 w-3" />
                    )}
                    {activeRide.status}
                  </span>
                  <h1 className="mt-2 text-xl font-black text-white">
                    {activeRide.status === "searching" && t.rideStatusSearching}
                    {activeRide.status === "accepted" && t.rideStatusAccepted}
                    {activeRide.status === "arrived" && t.rideStatusArrived}
                    {activeRide.status === "started" && t.rideStatusStarted}
                    {activeRide.status === "completed" && t.rideStatusCompleted}
                  </h1>
                </div>

                <a
                  href="tel:112"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-bold text-red-300 transition hover:bg-red-500 hover:text-white"
                >
                  <ShieldAlert className="h-4 w-4" />
                  SOS 112
                </a>
              </div>

              {/* OTP Banner (visible until ride starts) */}
              {["searching", "accepted", "arrived"].includes(
                activeRide.status
              ) && (
                <div className="mt-4 flex items-center justify-between rounded-2xl border border-emerald-500/30 bg-emerald-950/40 px-4 py-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                      {t.rideOtpTitle}
                    </p>
                    <p className="text-xs text-slate-400">{t.rideOtpSub}</p>
                  </div>
                  <p className="font-mono text-2xl font-black tracking-[0.25em] text-emerald-400">
                    {activeRide.otp_code}
                  </p>
                </div>
              )}

              {/* Timeline */}
              <div className="mt-5 grid grid-cols-5 gap-1.5">
                {TIMELINE_STEPS.map((step, idx) => {
                  const done = idx <= currentStepIndex;
                  const current = idx === currentStepIndex;
                  const stepLabel =
                    step.key === "searching"
                      ? t.rideTimelineSearching
                      : step.key === "accepted"
                        ? t.rideTimelineAccepted
                        : step.key === "arrived"
                          ? t.rideTimelineArrived
                          : step.key === "started"
                            ? t.rideTimelineStarted
                            : t.rideTimelineCompleted;
                  return (
                    <div key={step.key} className="text-center">
                      <div
                        className={`mx-auto mb-1.5 h-2 rounded-full transition ${
                          done
                            ? current
                              ? "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.7)]"
                              : "bg-emerald-600"
                            : "bg-slate-800"
                        }`}
                      />
                      <p
                        className={`text-[10px] font-semibold ${
                          done ? "text-emerald-300" : "text-slate-500"
                        }`}
                      >
                        {stepLabel}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Map Preview */}
            <FreeMap
              pickup={{
                lat: activeRide.pickup_lat,
                lng: activeRide.pickup_lng,
                label: activeRide.pickup_address,
              }}
              drop={{
                lat: activeRide.drop_lat,
                lng: activeRide.drop_lng,
                label: activeRide.drop_address,
              }}
              rider={
                assignedOwner?.current_lat != null &&
                assignedOwner?.current_lng != null &&
                Boolean(assignedOwner.last_location_at) &&
                Date.now() - Date.parse(assignedOwner.last_location_at!) <= 3 * 60 * 1000 &&
                ["accepted", "arrived", "started"].includes(activeRide.status)
                  ? {
                      lat: assignedOwner.current_lat,
                      lng: assignedOwner.current_lng,
                      label: assignedOwner.full_name,
                      vehicleType: activeRide.vehicle_type,
                    }
                  : null
              }
              className="h-56 w-full"
            />

            {/* Owner Info Card */}
            {assignedOwner && (
              <div className="rounded-3xl border border-slate-800 bg-slate-900/80 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    {assignedOwner.avatar_url ? (
                      <img
                        src={assignedOwner.avatar_url}
                        alt={assignedOwner.full_name || "Captain"}
                        className="h-14 w-14 shrink-0 rounded-2xl border-2 border-emerald-500/40 object-cover shadow-md"
                      />
                    ) : (
                      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border-2 border-emerald-500/30 bg-emerald-500/15 text-lg font-black text-emerald-300">
                        {(assignedOwner.full_name || "C").trim().charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                        {t.rideOwnerLabel}
                      </p>
                      <h2 className="truncate text-lg font-bold leading-tight text-white">
                        {assignedOwner.full_name}
                      </h2>
                      <p className="truncate text-xs text-slate-400">
                        {VEHICLE_META[activeRide.vehicle_type].emoji}{" "}
                        {getVehicleLabel(t, activeRide.vehicle_type)} •{" "}
                        <span className="font-mono font-semibold text-slate-200">
                          {assignedOwner.vehicle_number ?? "Verified"}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <button
                      type="button"
                      onClick={handleToggleFavorite}
                      disabled={favBusy}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        isFavorite
                          ? "border-pink-500/40 bg-pink-500/15 text-pink-300"
                          : "border-slate-700 bg-slate-950 text-slate-300 hover:border-pink-500/40 hover:text-pink-300"
                      }`}
                    >
                      <Heart
                        className={`h-3.5 w-3.5 ${isFavorite ? "fill-current" : ""}`}
                      />
                      {isFavorite ? t.rideFavorite : t.rideSaveOwner}
                    </button>
                    {ownerStats && (
                      <p className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
                        ★{" "}
                        {ownerStats.count > 0
                          ? `${ownerStats.avg.toFixed(1)} (${ownerStats.count})`
                          : "New"}{" "}
                        · {ownerStats.completed} Rides
                      </p>
                    )}
                  </div>
                </div>

                {/* Direct Call + Direct UPI */}
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {assignedOwner.phone && (
                    <a
                      href={`tel:${assignedOwner.phone}`}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500 hover:text-slate-950"
                    >
                      <Phone className="h-4 w-4" />
                      {t.rideCall} {assignedOwner.phone}
                    </a>
                  )}

                {assignedOwner.upi_id && (
                    <button
                      type="button"
                      onClick={() => handleCopyUpi(assignedOwner.upi_id ?? "")}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-emerald-500/40"
                    >
                      {upiCopied ? (
                        <Check className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <Copy className="h-4 w-4 text-emerald-400" />
                      )}
                      {upiCopied ? t.rideUpiCopied : assignedOwner.upi_id}
                    </button>
                  )}
                </div>

                {(activeRide.status === "arrived" ||
                  activeRide.status === "started") && (
                  <a
                    href={getGoogleMapsNavUrl(
                      activeRide.drop_lat,
                      activeRide.drop_lng
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-2.5 text-xs font-bold text-sky-300 transition hover:bg-sky-500/25"
                  >
                    <Navigation className="h-4 w-4" />
                    Navigate to Drop (Google Maps)
                  </a>
                )}

                {assignedOwner.upi_id && (() => {
                  const origFare = Number(activeRide.fare_amount || 0);
                  const bookedKm = Number(activeRide.distance_km || 0);
                  let earlyFare = origFare;
                  let drvKm = bookedKm;
                  let isEarly = false;
                  const oLat = Number(assignedOwner.current_lat || 0);
                  const oLng = Number(assignedOwner.current_lng || 0);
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
                      earlyFare = Math.min(origFare, Math.max(minF, Math.round(origFare * (drvKm / bookedKm))));
                      isEarly = earlyFare < origFare;
                    }
                  }
                  return (
                    <>
                      <a
                        href={getUpiPayUrl(
                          assignedOwner.upi_id,
                          assignedOwner.full_name,
                          origFare,
                          `CRWO Ride ${activeRide.id.slice(0, 8)}`
                        )}
                        className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400"
                      >
                        <Wallet className="h-4 w-4" />
                        {t.rideDirectUpiPay} ₹{origFare} ({t.zeroComm})
                      </a>
                      {isEarly && (
                        <a
                          href={getUpiPayUrl(
                            assignedOwner.upi_id,
                            assignedOwner.full_name,
                            earlyFare,
                            `CRWO Early Drop ${drvKm}km`
                          )}
                          className="mt-2 block w-full rounded-xl border border-amber-400/40 bg-gradient-to-r from-amber-500/15 via-emerald-500/15 to-sky-500/15 px-3 py-2 text-center text-[11px] font-bold text-amber-200"
                        >
                          ⚡ Early Drop Pay: ₹{earlyFare} ({drvKm} / {bookedKm} km)
                        </a>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {/* Free In-App Privacy Chat */}
            {assignedOwner && activeRide.status !== "completed" && (
              <RideChat
                rideId={activeRide.id}
                currentUserId={profile.id}
                peerName={assignedOwner.full_name}
              />
            )}

            {/* Transparency Receipt / Ride Summary */}
            <div className="rounded-3xl border border-slate-800 bg-slate-900/75 p-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">
                  {activeRide.status === "completed"
                    ? t.rideReceiptTitle
                    : t.rideFareBreakdown}
                </h3>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                  {t.zeroComm}
                </span>
              </div>

              <div className="space-y-2 text-xs text-slate-300">
                <div className="flex items-start gap-2">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                  <p className="text-slate-400">{activeRide.pickup_address}</p>
                </div>
                <div className="flex items-start gap-2">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-red-400" />
                  <p className="text-slate-200">{activeRide.drop_address}</p>
                </div>
              </div>

              <div className="mt-4 space-y-2 border-t border-slate-800 pt-3 text-xs">
                <div className="flex justify-between text-slate-400">
                  <span>{t.rideDistance}</span>
                  <span className="font-semibold text-slate-200">
                    {activeRide.distance_km} km
                  </span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>{t.rideCompanyComm}</span>
                  <span className="font-bold text-emerald-400">₹0 (0%)</span>
                </div>
                <div className="flex justify-between border-t border-slate-800 pt-2 text-sm font-black">
                  <span className="text-white">
                    {activeRide.status === "completed"
                      ? t.rideOwnerEarned
                      : t.ridePayDirect}
                  </span>
                  <span className="text-emerald-400">
                    ₹{activeRide.fare_amount}
                  </span>
                </div>
              </div>

              {activeRide.status === "completed" ? (
                <div className="mt-4 space-y-3">
                  <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-center space-y-2">
                    <p className="text-xs font-bold text-amber-300">
                      {ratedRides[activeRide.id]
                        ? `Thanks! You rated ${ratedRides[activeRide.id]}★`
                        : "Rate Your Owner / Rider"}
                    </p>
                    <div className="flex justify-center gap-2">
                      {[1, 2, 3, 4, 5].map((n) => {
                        const active = (ratedRides[activeRide.id] ?? 0) >= n;
                        return (
                          <button
                            key={n}
                            type="button"
                            onClick={() => void handleRateOwner(n)}
                            className={`h-9 w-9 rounded-xl border text-base font-black transition ${
                              active
                                ? "border-amber-400 bg-amber-400 text-slate-950"
                                : "border-slate-700 bg-slate-950 text-slate-400 hover:border-amber-400/60"
                            }`}
                          >
                            ★
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetNewRide}
                    className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-400"
                  >
                    {t.rideBookNew}
                  </button>
                </div>
              ) : (
                ["searching", "accepted", "arrived"].includes(
                  activeRide.status
                ) && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowCancelModal(true)}
                      disabled={cancelling}
                      className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 py-2.5 text-xs font-bold text-red-300 transition hover:bg-red-500/20"
                    >
                      {cancelling && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      {t.rideCancelRide}
                    </button>
                    <CancelRideModal
                      open={showCancelModal}
                      role="customer"
                      busy={cancelling}
                      onClose={() => setShowCancelModal(false)}
                      onConfirm={handleCancelRide}
                    />
                  </>
                )
              )}
            </div>

            {activeRide.status === "completed" && (
              <HelpSupportBox
                profile={profile}
                rideId={activeRide.id}
                rideSummary={`Ride ₹${activeRide.fare_amount} • ${activeRide.pickup_address} → ${activeRide.drop_address}`}
                compact
              />
            )}
          </div>
        ) : (
          /* ================= BOOKING / FOOD / HISTORY / PROFILE ================= */
          <div className="space-y-4">
            <div className="grid grid-cols-4 gap-1 rounded-2xl border border-slate-800 bg-slate-900/90 p-1">
              <button
                type="button"
                onClick={() => setCustomerSection("food")}
                className="rounded-xl py-2.5 text-xs font-bold text-amber-300 transition hover:bg-slate-800 hover:text-amber-200"
              >
                🍔 Food
              </button>
              {(
                [
                  { id: "book", label: "Book Ride" },
                  { id: "history", label: "History" },
                  { id: "profile", label: "Profile" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCustTab(item.id)}
                  className={`rounded-xl py-2 text-xs font-bold transition ${
                    custTab === item.id
                      ? "bg-emerald-500 text-slate-950 shadow"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {custTab !== "book" ? (
              <CustomerPanelExtras
                tab={custTab}
                profile={profile}
                onProfileUpdated={(p) => setProfile(p)}
                onRebookRoute={(r) => {
                  setPickup({
                    address: r.pickup_address,
                    lat: r.pickup_lat,
                    lng: r.pickup_lng,
                  });
                  setDrop({
                    address: r.drop_address,
                    lat: r.drop_lat,
                    lng: r.drop_lng,
                  });
                  setDropQuery(r.drop_address);
                  setVehicleType(r.vehicle_type);
                  setCustTab("book");
                }}
              />
            ) : (
              <>
            {profile.role !== "customer" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                <span>
                  Signed in as <strong>{profile.full_name}</strong> (
                  {profile.role})
                </span>
                <button
                  type="button"
                  onClick={() => void handleSignOut("signup")}
                  className="rounded-lg bg-emerald-500 px-3 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Switch / {t.authSignUp}
                </button>
              </div>
            )}

            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-2xl font-black tracking-tight text-white">
                  {t.rideWhereTo}
                </h1>
                <p className="text-xs text-slate-400">{t.rideSubtitle}</p>
              </div>
              <a
                href="tel:112"
                className="inline-flex items-center gap-1 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-[11px] font-bold text-red-300"
              >
                <ShieldAlert className="h-3.5 w-3.5" /> SOS
              </a>
            </div>

            {/* Pickup & Drop Form Card */}
            <div className="rounded-3xl border border-emerald-500/20 bg-slate-900/80 p-4 space-y-3 shadow-xl">
              {/* Pickup */}
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" />
                    {t.ridePickupLabel}
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingPickup((v) => !v)}
                      className="text-[11px] font-medium text-slate-400 hover:text-white"
                    >
                      {editingPickup ? t.close : t.rideEdit}
                    </button>
                    <button
                      type="button"
                      onClick={detectPickup}
                      disabled={gpsLoading}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/20"
                    >
                      {gpsLoading ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <LocateFixed className="h-3 w-3" />
                      )}
                      {t.rideRefreshGps}
                    </button>
                  </div>
                </div>

                {!editingPickup ? (
                  <div className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-xs">
                    <MapPin className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span className="truncate text-slate-200">
                      {gpsLoading
                        ? t.rideDetectingGps
                        : pickup?.address ?? t.ridePickupPlaceholder}
                    </span>
                  </div>
                ) : (
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                    <input
                      type="text"
                      value={pickupQuery}
                      onChange={(e) => setPickupQuery(e.target.value)}
                      placeholder={t.rideSearchPickup}
                      className="w-full rounded-xl border border-emerald-500/40 bg-slate-950 py-2.5 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:outline-none"
                    />
                    {pickupSuggestions.length > 0 && (
                      <ul className="mt-1 max-h-44 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 shadow-2xl">
                        {pickupSuggestions.map((s, i) => (
                          <li key={`${s.lat}-${s.lng}-${i}`}>
                            <button
                              type="button"
                              onClick={() => {
                                setPickup({
                                  address: s.label,
                                  lat: s.lat,
                                  lng: s.lng,
                                });
                                setPickupQuery("");
                                setPickupSuggestions([]);
                                setEditingPickup(false);
                                setGpsError(null);
                              }}
                              className="flex w-full items-start gap-2 border-b border-slate-800/70 px-3 py-2.5 text-left text-xs text-slate-200 hover:bg-emerald-500/10 last:border-b-0"
                            >
                              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                              <span>{s.label}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {gpsError && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {gpsError}
                  </p>
                )}
              </div>

              {/* Drop Search */}
              <div>
                <label className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-red-400">
                  <span className="h-2 w-2 rounded-full bg-red-400" />
                  {t.rideDropLabel}
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-500" />
                  <input
                    type="text"
                    value={dropQuery}
                    onChange={(e) => {
                      setDropQuery(e.target.value);
                      if (drop) {
                        setDrop(null);
                        setRoute(null);
                      }
                    }}
                    placeholder={t.rideDropPlaceholder}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-9 pr-9 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                  {dropSearching && (
                    <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-emerald-400" />
                  )}
                  {dropQuery && !dropSearching && (
                    <button
                      type="button"
                      onClick={() => {
                        setDropQuery("");
                        setDrop(null);
                        setDropSuggestions([]);
                        setRoute(null);
                      }}
                      className="absolute right-2.5 top-2.5 rounded-lg p-0.5 text-slate-500 hover:text-white"
                      aria-label="Clear drop"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {dropSuggestions.length > 0 && !drop && (
                  <ul className="mt-1.5 max-h-56 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-950 shadow-2xl">
                    {dropSuggestions.map((s, i) => (
                      <li key={`${s.lat}-${s.lng}-${i}`}>
                        <button
                          type="button"
                          onClick={() => {
                            setDrop({
                              address: s.label,
                              lat: s.lat,
                              lng: s.lng,
                            });
                            setDropQuery(s.label);
                            setDropSuggestions([]);
                          }}
                          className="flex w-full items-start justify-between gap-2.5 border-b border-slate-800/70 px-3 py-2.5 text-left text-xs text-slate-200 transition hover:bg-emerald-500/10 last:border-b-0"
                        >
                          <span className="flex items-start gap-2.5 min-w-0">
                            <Navigation className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                            <span className="min-w-0">
                              <strong className="block truncate text-white">
                                {s.mainText || s.shortName || s.label}
                              </strong>
                              <span className="block truncate text-[11px] text-slate-400">
                                {s.subText || s.label}
                              </span>
                            </span>
                          </span>
                          {typeof s.distanceKm === "number" && (
                            <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                              {s.distanceKm.toFixed(1)} km
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* Tap on Map helper + Free Leaflet Map Preview */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-1">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-300">
                  📍 Tap anywhere on map to set Drop
                </span>
              </div>
              <FreeMap
                pickup={
                  pickup
                    ? { lat: pickup.lat, lng: pickup.lng, label: pickup.address }
                    : null
                }
                drop={
                  drop
                    ? { lat: drop.lat, lng: drop.lng, label: drop.address }
                    : null
                }
                routeCoords={route?.routeCoords}
                onSelectDrop={handleMapSelectDrop}
                className="h-60 w-full"
              />
            </div>

            {/* Distance & ETA Bar */}
            {pickup && drop && (
              <div className="flex items-center justify-between rounded-2xl border border-emerald-500/20 bg-emerald-950/25 px-4 py-2.5 text-xs">
                {routeLoading ? (
                  <span className="flex items-center gap-2 text-emerald-300">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {t.rideCalcRoute}
                  </span>
                ) : route ? (
                  <>
                    <div className="flex items-center gap-3">
                      <span className="font-bold text-white">
                        {route.distanceKm} km
                      </span>
                      <span className="inline-flex items-center gap-1 text-emerald-300">
                        <Clock className="h-3.5 w-3.5" />~{route.durationMin}{" "}
                        min
                      </span>
                    </div>
                    <span className="rounded-full bg-slate-950/80 px-2 py-0.5 text-[10px] text-slate-400">
                      {route.source === "osrm" ? "Road" : "Est."}
                    </span>
                  </>
                ) : null}
              </div>
            )}

            {/* Vehicle Selector */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  {t.rideChooseVehicle}
                </p>
                <button
                  type="button"
                  onClick={fetchRateCards}
                  className="inline-flex items-center gap-1 text-[11px] text-emerald-400 hover:text-emerald-300"
                >
                  <RefreshCw className="h-3 w-3" /> {t.rideLiveRates}
                </button>
              </div>

              {(["bike", "auto", "cab"] as VehicleType[]).map((v) => {
                const meta = VEHICLE_META[v];
                const card = rateCards[v];
                const selected = vehicleType === v;
                const price = route ? fareByVehicle[v] : null;
                return (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setVehicleType(v)}
                    className={`flex w-full items-center justify-between rounded-2xl border p-4 text-left transition ${
                      selected
                        ? "border-emerald-500 bg-emerald-500/12 shadow-lg shadow-emerald-950/40"
                        : "border-slate-800 bg-slate-900/70 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center gap-3.5">
                      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-950 text-2xl ring-1 ring-white/10">
                        {meta.emoji}
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-base font-bold text-white">
                            {getVehicleLabel(t, v)}
                          </span>
                          <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                            {t.zeroComm}
                          </span>
                        </div>
                        <p className="text-xs text-slate-400">
                          {getVehicleSub(t, v)} •{" "}
                          {v === "bike"
                            ? t.seatSingular
                            : `${v === "auto" ? 3 : 4} ${t.seatPlural}`}
                        </p>
                        <p className="mt-0.5 text-[10px] text-slate-500">
                          ₹{card.base_fare} + ₹{card.per_km_rate}/km ({t.rideMinFare}{" "}
                          ₹{card.min_fare})
                        </p>
                      </div>
                    </div>

                    <div className="text-right">
                      {price !== null ? (
                        <>
                          <p className="text-xl font-black text-emerald-400">
                            ₹{price}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            {t.rideDirectPay}
                          </p>
                        </>
                      ) : (
                        <p className="text-xs font-semibold text-slate-500">
                          {t.rideMinFare} ₹{card.min_fare}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {actionError && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {actionError}
              </div>
            )}

            <button
              type="button"
              disabled={!pickup || !drop || !route || booking || routeLoading}
              onClick={handleBookRide}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-4 text-base font-black text-slate-950 shadow-xl shadow-emerald-500/25 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {booking ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Sparkles className="h-5 w-5" />
              )}
              {route
                ? `${t.rideBookBtn} ${getVehicleLabel(t, vehicleType)} • ₹${fareByVehicle[vehicleType]} (${t.zeroComm})`
                : t.ridePickLocationsBtn}
            </button>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
