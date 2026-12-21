"use client";

import { useState, FormEvent } from "react";
import {
  ShieldCheck,
  Car,
  User,
  Phone,
  Mail,
  Lock,
  Wallet,
  Hash,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import {
  supabase,
  isSupabaseConfigured,
  type Profile,
  type UserRole,
  type VehicleType,
  VEHICLE_META,
} from "@/lib/supabase";
import { getVehicleLabel } from "@/lib/i18n";
import { useLanguage } from "./LanguageProvider";

interface AuthPanelProps {
  defaultRole?: Exclude<UserRole, "admin">;
  initialMode?: "signin" | "signup";
  allowRoleSwitch?: boolean;
  hideSignup?: boolean;
  title?: string;
  subtitle?: string;
  footerNote?: string;
  onAuthenticated: (profile: Profile, userEmail?: string) => void;
}

export default function AuthPanel({
  defaultRole = "customer",
  initialMode = "signin",
  allowRoleSwitch = false,
  hideSignup = false,
  title,
  subtitle,
  footerNote,
  onAuthenticated,
}: AuthPanelProps) {
  const { t } = useLanguage();
  const [mode, setMode] = useState<"signin" | "signup">(
    hideSignup ? "signin" : initialMode
  );
  const [role, setRole] = useState<Exclude<UserRole, "admin">>(defaultRole);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [vehicleType, setVehicleType] = useState<VehicleType>("bike");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [upiId, setUpiId] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [pincode, setPincode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function fetchOrCreateProfile(userId: string): Promise<Profile> {
    const { data: existing, error: fetchErr } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (existing) return existing as Profile;

    const fallbackProfile = {
      id: userId,
      role,
      full_name: fullName.trim() || email.split("@")[0] || "CRWO User",
      phone: phone.trim(),
      vehicle_type: role === "rider" ? vehicleType : null,
      vehicle_number:
        role === "rider" ? vehicleNumber.trim().toUpperCase() : null,
      upi_id: role === "rider" ? upiId.trim() : null,
      is_verified: role === "customer",
      is_online: false,
    };

    const { data: created, error: insertErr } = await supabase
      .from("profiles")
      .insert(fallbackProfile)
      .select("*")
      .single();

    if (insertErr) throw insertErr;
    return created as Profile;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!isSupabaseConfigured) {
      setError(t.authSupabaseMissing);
      return;
    }

    setLoading(true);
    try {
      if (mode === "signin" || hideSignup) {
        const { data, error: signInErr } =
          await supabase.auth.signInWithPassword({
            email: email.trim(),
            password,
          });
        if (signInErr) throw signInErr;
        if (!data.user) throw new Error("Sign in failed. Please try again.");

        const profile = await fetchOrCreateProfile(data.user.id);
        onAuthenticated(profile, data.user.email ?? email.trim());
      } else {
        if (!fullName.trim()) {
          throw new Error(t.authFullName);
        }
        if (!phone.trim() || phone.trim().length < 10) {
          throw new Error(t.authPhone);
        }
        if (role === "rider") {
          if (!vehicleNumber.trim()) {
            throw new Error(t.authVehicleNo);
          }
          if (!upiId.trim() || !upiId.includes("@")) {
            throw new Error(t.authUpiId);
          }
          if (!address.trim() || !city.trim() || !stateName.trim()) {
            throw new Error("Please enter Address, City, and State.");
          }
          if (!/^\d{6}$/.test(pincode.trim())) {
            throw new Error("Please enter a valid 6-digit PIN code.");
          }
        }

        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (signUpErr) throw signUpErr;

        if (!data.user) {
          throw new Error("Account creation failed. Please try again.");
        }

        if (!data.session) {
          setNotice(
            "Account created. Please verify your email address and sign in."
          );
          setMode("signin");
          return;
        }

        const payload = {
          id: data.user.id,
          role,
          full_name: fullName.trim(),
          phone: phone.trim(),
          vehicle_type: role === "rider" ? vehicleType : null,
          vehicle_number:
            role === "rider" ? vehicleNumber.trim().toUpperCase() : null,
          upi_id: role === "rider" ? upiId.trim() : null,
          address: role === "rider" ? address.trim() : null,
          city: role === "rider" ? city.trim() : null,
          state: role === "rider" ? stateName.trim() : null,
          pincode: role === "rider" ? pincode.trim() : null,
          is_verified: role === "customer",
          is_online: false,
        };

        const { data: savedProfile, error: upsertErr } = await supabase
          .from("profiles")
          .upsert(payload, { onConflict: "id" })
          .select("*")
          .single();

        if (upsertErr) throw upsertErr;
        onAuthenticated(savedProfile as Profile, data.user.email ?? email.trim());
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Authentication error occurred.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md rounded-3xl border border-emerald-500/20 bg-slate-900/80 p-6 shadow-2xl shadow-emerald-950/30 backdrop-blur">
      <div className="mb-5 text-center">
        <div className="relative mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400 ring-2 ring-emerald-500/35">
          {loading && (
            <span className="absolute -inset-1 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent" />
          )}
          {role === "rider" ? (
            <Car className="h-6 w-6" />
          ) : (
            <ShieldCheck className="h-6 w-6" />
          )}
        </div>
        <h2 className="text-xl font-bold tracking-tight text-white">
          {title ?? (role === "rider" ? t.authCaptainTitle : t.authRideTitle)}
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          {subtitle ??
            (role === "rider" ? t.authCaptainSubtitle : t.authRideSubtitle)}
        </p>
      </div>

      {!isSupabaseConfigured && (
        <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>{t.authSupabaseMissing}</span>
        </div>
      )}

      {hideSignup ? (
        <div className="mb-4 flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 py-2 text-xs font-semibold text-emerald-300">
          <Lock className="h-3.5 w-3.5" />
          {t.authAuthorizedOnly}
        </div>
      ) : (
        <div className="mb-4 grid grid-cols-2 rounded-xl border border-slate-800 bg-slate-950 p-1">
          <button
            type="button"
            onClick={() => {
              setMode("signin");
              setError(null);
            }}
            className={`rounded-lg py-2 text-sm font-semibold transition ${
              mode === "signin"
                ? "bg-emerald-500 text-slate-950 shadow"
                : "text-slate-400 hover:text-white"
            }`}
          >
            {t.authSignIn}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("signup");
              setError(null);
            }}
            className={`rounded-lg py-2 text-sm font-semibold transition ${
              mode === "signup"
                ? "bg-emerald-500 text-slate-950 shadow"
                : "text-slate-400 hover:text-white"
            }`}
          >
            {t.authSignUp}
          </button>
        </div>
      )}

      {!hideSignup && mode === "signup" && allowRoleSwitch && (
        <div className="mb-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setRole("customer")}
            className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              role === "customer"
                ? "border-emerald-500 bg-emerald-500/15 text-emerald-300"
                : "border-slate-800 bg-slate-950/60 text-slate-400"
            }`}
          >
            <User className="h-3.5 w-3.5" />
            {t.authCustomer}
          </button>
          <button
            type="button"
            onClick={() => setRole("rider")}
            className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
              role === "rider"
                ? "border-emerald-500 bg-emerald-500/15 text-emerald-300"
                : "border-slate-800 bg-slate-950/60 text-slate-400"
            }`}
          >
            <Car className="h-3.5 w-3.5" />
            {t.authOwner}
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        {!hideSignup && mode === "signup" && (
          <>
            <div className="relative">
              <User className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t.authFullName}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="relative">
              <Phone className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t.authPhone}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </>
        )}

        <div className="relative">
          <Mail className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t.authEmail}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="relative">
          <Lock className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t.authPassword}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        {!hideSignup && mode === "signup" && role === "rider" && (
          <div className="space-y-3 rounded-2xl border border-emerald-500/20 bg-emerald-950/20 p-3">
            <p className="text-xs font-semibold text-emerald-300">
              {t.authVehicleTitle}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(["bike", "auto", "cab"] as VehicleType[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setVehicleType(v)}
                  className={`flex flex-col items-center rounded-xl border py-2 text-xs font-semibold transition ${
                    vehicleType === v
                      ? "border-emerald-500 bg-emerald-500/20 text-emerald-200"
                      : "border-slate-800 bg-slate-950 text-slate-400"
                  }`}
                >
                  <span className="text-base">{VEHICLE_META[v].emoji}</span>
                  <span>{getVehicleLabel(t, v)}</span>
                </button>
              ))}
            </div>

            <div className="relative">
              <Hash className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
              <input
                type="text"
                required
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                placeholder={t.authVehicleNo}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3 text-sm uppercase text-white placeholder:normal-case placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="relative">
              <Wallet className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-500" />
              <input
                type="text"
                required
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder={t.authUpiId}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Full Address (House / Street / Area) *"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="City *"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <input
                type="text"
                required
                value={stateName}
                onChange={(e) => setStateName(e.target.value)}
                placeholder="State *"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <input
                type="text"
                required
                maxLength={6}
                pattern="\d{6}"
                value={pincode}
                onChange={(e) => setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="PIN (6 digit) *"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        {notice && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            {notice}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-75"
        >
          {loading && (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-950 border-t-transparent" />
          )}
          {loading
            ? mode === "signin" || hideSignup
              ? "Signing in..."
              : "Creating account..."
            : mode === "signin" || hideSignup
              ? t.authSubmitSignIn
              : role === "rider"
                ? t.authSubmitOwner
                : t.authSubmitCustomer}
        </button>
      </form>

      {footerNote && (
        <p className="mt-4 text-center text-[11px] leading-relaxed text-slate-500">
          {footerNote}
        </p>
      )}
    </div>
  );
}
