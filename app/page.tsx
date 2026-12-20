"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bike,
  MapPin,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { useLanguage } from "@/components/LanguageProvider";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import ThemeToggle from "@/components/ThemeToggle";
import SiteFooter from "@/components/SiteFooter";
import AnnouncementBar from "@/components/AnnouncementBar";
import {
  DEFAULT_RATE_CARDS,
  isSupabaseConfigured,
  supabase,
  type RateCard,
  type VehicleType,
} from "@/lib/supabase";
import { getVehicleLabel } from "@/lib/i18n";
import { LANDING_EXTRA } from "@/lib/locales/landing_extra";

export default function HomePage() {
  const { lang, t } = useLanguage();
  const extra = LANDING_EXTRA[lang] ?? LANDING_EXTRA.en;

  const [sampleFare, setSampleFare] = useState(180);
  const [rateCards, setRateCards] =
    useState<Record<VehicleType, RateCard>>(DEFAULT_RATE_CARDS);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    async function loadRates() {
      const { data } = await supabase.from("rate_cards").select("*");
      if (active && data && data.length > 0) {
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
    }
    void loadRates();
    return () => {
      active = false;
    };
  }, []);

  const appCut = Math.round(sampleFare * 0.25);
  const otherKeeps = sampleFare - appCut;
  const monthlyExtra = appCut * 200;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* ================= STICKY TOP NAVBAR ================= */}
      <header className="sticky top-0 z-50 border-b border-emerald-500/10 bg-slate-950/90 backdrop-blur-lg">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Link href="/" className="flex shrink-0 items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/25">
              <Zap className="h-4 w-4 fill-current" />
            </span>
            <span className="text-lg font-black tracking-tight text-white">
              CRWO
            </span>
          </Link>

          <nav className="hidden items-center gap-6 text-xs font-medium text-slate-300 md:flex">
            <a href="#savings" className="transition hover:text-emerald-400">
              {extra.navSavings}
            </a>
            <a href="#how-it-works" className="transition hover:text-emerald-400">
              {extra.navHow}
            </a>
            <Link href="/captain" className="transition hover:text-emerald-400">
              {t.navCaptain}
            </Link>
            <Link href="/admin" className="transition hover:text-emerald-400">
              {t.navAdmin}
            </Link>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <ThemeToggle />
            <LanguageSwitcher />
            <Link
              href="/ride"
              className="hidden whitespace-nowrap rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 sm:inline-flex"
            >
              {t.bookRideShort}
            </Link>
          </div>
        </div>
        <AnnouncementBar />
      </header>

      <main>
        {/* ================= HERO SECTION (Full-bleed Photo) ================= */}
        <section className="crwo-hero-section relative overflow-hidden border-b border-emerald-500/15 bg-slate-950">
          {/* Background Image */}
          <div
            className="absolute inset-0 bg-cover bg-center bg-no-repeat"
            style={{ backgroundImage: "url('/images/hero-street.jpg')" }}
          />
          {/* Rich Left-to-Right Cinematic Overlay */}
          <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/88 to-slate-950/45" />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-slate-950/35" />

          <div className="relative z-10 mx-auto max-w-6xl px-4 pb-16 pt-20 sm:pb-24 sm:pt-28">
            <div className="max-w-2xl">
              <p className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3.5 py-1 text-xs font-semibold text-emerald-300 backdrop-blur">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                {t.firstYearBadge} · {t.landingBadge}
              </p>

              <h1 className="mt-6 text-4xl font-black leading-[1.08] tracking-tight text-white sm:text-6xl">
                <span className="text-emerald-400">
                  {t.landingHeroHighlight}
                </span>{" "}
                {t.landingHeroLine1}{" "}
                <span className="block">{t.landingHeroLine2}</span>
              </h1>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
                {t.landingHeroDesc}
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link
                  href="/ride"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 py-3.5 text-sm font-extrabold text-slate-950 shadow-xl shadow-emerald-500/25 transition hover:bg-emerald-400"
                >
                  {t.landingBookCta}
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/captain"
                  className="crwo-hero-secondary-btn inline-flex items-center justify-center gap-2 rounded-xl border border-slate-500/40 bg-slate-900/75 px-6 py-3.5 text-sm font-bold text-white backdrop-blur transition hover:border-emerald-400 hover:bg-slate-800/80"
                >
                  {t.landingOwnerCta} ({t.zeroComm})
                </Link>
              </div>

              {/* Live Rate Strip */}
              <div className="mt-10 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-300">
                {(["bike", "auto", "cab"] as VehicleType[]).map((v, idx) => (
                  <span key={v} className="inline-flex items-center gap-2">
                    {idx > 0 && (
                      <span className="hidden h-1 w-1 rounded-full bg-slate-500 sm:inline-block" />
                    )}
                    <strong className="text-white">
                      {getVehicleLabel(t, v)}
                    </strong>
                    <span>
                      · ₹{rateCards[v].base_fare} {extra.baseLabel} · ₹
                      {rateCards[v].per_km_rate}/km
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ================= INTERACTIVE FARE SAVINGS CALCULATOR ================= */}
        <section
          id="savings"
          className="border-b border-slate-800/70 bg-slate-950 py-16 sm:py-20"
        >
          <div className="mx-auto max-w-6xl px-4">
            <div className="grid items-center gap-8 lg:grid-cols-12">
              {/* Slider Column */}
              <div className="lg:col-span-5">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  {extra.calcEyebrow}
                </p>
                <h2 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">
                  {extra.calcTitle}
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-slate-400">
                  {extra.calcSub}
                </p>

                <div className="mt-6 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-400">
                      {extra.calcExample}
                    </span>
                    <span className="font-mono text-2xl font-black text-white">
                      ₹{sampleFare}
                    </span>
                  </div>

                  <input
                    type="range"
                    min={40}
                    max={600}
                    step={10}
                    value={sampleFare}
                    onChange={(e) => setSampleFare(Number(e.target.value))}
                    aria-label={extra.calcExample}
                    className="crwo-slider mt-4 w-full"
                  />

                  <div className="mt-2 flex justify-between font-mono text-[10px] text-slate-500">
                    <span>₹40</span>
                    <span>₹300</span>
                    <span>₹600</span>
                  </div>
                </div>
              </div>

              {/* Comparison Cards */}
              <div className="grid gap-4 sm:grid-cols-2 lg:col-span-7">
                {/* Typical Ride Apps */}
                <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/75 p-6">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      {extra.calcTypicalLabel}
                    </p>
                    <h3 className="mt-1 text-lg font-bold text-white">
                      {extra.calcTypicalTitle}
                    </h3>

                    <div className="mt-6 space-y-3 text-xs">
                      <div className="flex justify-between text-slate-400">
                        <span>{extra.calcPassengerPays}</span>
                        <span className="font-mono font-semibold text-white">
                          ₹{sampleFare}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-400">
                        <span>{extra.calcAppComm}</span>
                        <span className="font-mono font-bold text-red-400">
                          -₹{appCut}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-slate-800 pt-3 text-sm font-bold">
                        <span className="text-white">
                          {extra.calcOwnerKeeps}
                        </span>
                        <span className="font-mono text-white">
                          ₹{otherKeeps}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-6 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-slate-500 transition-all duration-300"
                      style={{ width: "75%" }}
                    />
                  </div>
                </div>

                {/* CRWO */}
                <div className="flex flex-col justify-between rounded-2xl border border-emerald-500/45 bg-gradient-to-b from-emerald-500/10 to-slate-900/90 p-6 shadow-xl shadow-emerald-950/30">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                      CRWO
                    </p>
                    <h3 className="mt-1 text-lg font-bold text-white">
                      {extra.calcCrwoTitle}
                    </h3>

                    <div className="mt-6 space-y-3 text-xs">
                      <div className="flex justify-between text-slate-400">
                        <span>{extra.calcPassengerPays}</span>
                        <span className="font-mono font-semibold text-white">
                          ₹{sampleFare}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-400">
                        <span>{extra.calcCrwoComm}</span>
                        <span className="font-mono font-bold text-emerald-400">
                          ₹0
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-slate-800 pt-3 text-sm font-bold">
                        <span className="text-white">
                          {extra.calcOwnerKeeps}
                        </span>
                        <span className="font-mono text-emerald-400">
                          ₹{sampleFare}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-6">
                    <div className="h-2 w-full overflow-hidden rounded-full bg-emerald-950">
                      <div className="h-full w-full rounded-full bg-emerald-400" />
                    </div>
                    <p className="mt-2.5 text-[11px] font-bold text-emerald-400">
                      +₹{appCut} {extra.calcPerRide} · +₹
                      {monthlyExtra.toLocaleString("en-IN")}{" "}
                      {extra.calcPerMonth}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================= HOW CRWO WORKS (Editorial Portrait + 3 Steps) ================= */}
        <section
          id="how-it-works"
          className="border-b border-slate-800/70 bg-slate-950 py-16 sm:py-20"
        >
          <div className="mx-auto max-w-6xl px-4">
            <div className="grid items-center gap-10 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <div className="overflow-hidden rounded-3xl border border-emerald-500/20 bg-slate-900 shadow-2xl shadow-black/40">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/owner-scooter.jpg"
                    alt="Verified CRWO vehicle owner standing beside his scooter"
                    className="h-[340px] w-full object-cover sm:h-[400px]"
                  />
                </div>
              </div>

              <div className="lg:col-span-7">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  {extra.howEyebrow}
                </p>
                <h2 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">
                  {extra.howTitle}
                </h2>

                <div className="mt-8 divide-y divide-slate-800/80">
                  {[
                    {
                      num: "01.",
                      title: extra.s1Title,
                      desc: extra.s1Desc,
                    },
                    {
                      num: "02.",
                      title: extra.s2Title,
                      desc: extra.s2Desc,
                    },
                    {
                      num: "03.",
                      title: extra.s3Title,
                      desc: extra.s3Desc,
                    },
                  ].map((step) => (
                    <div key={step.num} className="flex gap-5 py-5 first:pt-0">
                      <span className="font-mono text-sm font-black text-emerald-400">
                        {step.num}
                      </span>
                      <div>
                        <h3 className="text-base font-bold text-white">
                          {step.title}
                        </h3>
                        <p className="mt-1 text-sm leading-relaxed text-slate-400">
                          {step.desc}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================= OPEN A CRWO PORTAL ================= */}
        <section id="portals" className="bg-slate-950 py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4">
            <h2 className="text-3xl font-black tracking-tight text-white">
              {extra.portalsTitle}
            </h2>
            <p className="mt-2 text-sm text-slate-400">{extra.portalsSub}</p>

            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {[
                {
                  href: "/ride",
                  badge: t.landingPortalCustomerBadge,
                  title: t.landingPortalCustomerTitle,
                  desc: t.landingPortalCustomerDesc,
                  cta: t.landingPortalCustomerCta,
                  icon: MapPin,
                },
                {
                  href: "/captain",
                  badge: t.landingPortalOwnerBadge,
                  title: t.landingPortalOwnerTitle,
                  desc: t.landingPortalOwnerDesc,
                  cta: t.landingPortalOwnerCta,
                  icon: Bike,
                },
                {
                  href: "/admin",
                  badge: t.landingPortalAdminBadge,
                  title: t.landingPortalAdminTitle,
                  desc: t.landingPortalAdminDesc,
                  cta: t.landingPortalAdminCta,
                  icon: ShieldCheck,
                },
              ].map((portal) => {
                const Icon = portal.icon;
                return (
                  <Link
                    key={portal.href}
                    href={portal.href}
                    className="group flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/75 p-6 transition hover:border-emerald-500/45 hover:bg-slate-900"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                          {portal.badge}
                        </span>
                        <Icon className="h-5 w-5 text-slate-500 transition group-hover:text-emerald-400" />
                      </div>
                      <h3 className="mt-4 text-xl font-bold text-white">
                        {portal.title}
                      </h3>
                      <p className="mt-2 text-xs leading-relaxed text-slate-400">
                        {portal.desc}
                      </p>
                    </div>

                    <span className="mt-6 inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400">
                      {portal.cta}
                      <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-1" />
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
