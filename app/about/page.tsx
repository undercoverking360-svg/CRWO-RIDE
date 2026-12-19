"use client";

import Link from "next/link";
import {
  ArrowLeft,
  HeartHandshake,
  IndianRupee,
  ShieldCheck,
  Smartphone,
  Target,
} from "lucide-react";
import AppHeader from "@/components/AppHeader";
import SiteFooter from "@/components/SiteFooter";
import { useLanguage } from "@/components/LanguageProvider";

const ABOUT_COPY = {
  en: {
    back: "Back to Home",
    badge: "About CRWO",
    title: "Built so the person driving keeps every rupee.",
    lead: "CRWO (Commission-free Ride With Owners) connects commuters directly with verified vehicle owners — bikes, autos, and cabs — without surge pricing or heavy platform commissions.",
    missionTitle: "Our Mission",
    missionBody:
      "Traditional ride-hailing platforms deduct 25%–30% on every trip while charging riders surge fees. CRWO replaces that model with direct peer-to-peer rides, 0% commission in the first year, and transparent per-kilometer rate cards.",
    p1Title: "100% Direct Earnings",
    p1Desc: "Passengers pay vehicle owners directly via Cash or UPI with zero gateway cuts or locked wallets.",
    p2Title: "Verified Safety First",
    p2Desc: "Mandatory Aadhaar, PAN, and RC verification plus 4-digit ride OTP, live GPS, in-app privacy chat, and 1-tap SOS (112).",
    p3Title: "Smart Mapping & Routing",
    p3Desc: "Fast address search, live map previews, accurate road distances, and turn-by-turn navigation keep fares fair and low.",
    p4Title: "Community Trust",
    p4Desc: "Passengers can save trusted Favorite Owners for repeat daily commutes in their own neighborhood.",
  },
  hi: {
    back: "मुख्य पृष्ठ पर वापस",
    badge: "CRWO के बारे में",
    title: "गाड़ी चलाने वाला हर रुपया अपने पास रखे।",
    lead: "CRWO (वाहन मालिकों के साथ कमीशन-मुक्त सवारी) यात्रियों को सीधे सत्यापित बाइक, ऑटो और कार मालिकों से जोड़ता है — बिना किसी सर्ज शुल्क या भारी कमीशन के।",
    missionTitle: "हमारा उद्देश्य",
    missionBody:
      "पारंपरिक ऐप हर सवारी पर 25%–30% कमीशन काटते हैं। CRWO प्रथम वर्ष 0% कमीशन, पारदर्शी प्रति-किमी दर सूची और सीधे नकद/यूपीआई भुगतान के साथ इस व्यवस्था को बदलता है।",
    p1Title: "100% सीधी आय",
    p1Desc: "यात्री बिना किसी शुल्क के सीधे नकद या यूपीआई से वाहन मालिक को पूरा किराया देते हैं।",
    p2Title: "सत्यापित सुरक्षा",
    p2Desc: "अनिवार्य आधार, पैन व आरसी सत्यापन, 4-अंकीय ओटीपी, निजी चैट और 112 आपातकालीन सहायता।",
    p3Title: "शून्य-लागत तकनीक",
    p3Desc: "ओपनस्ट्रीटमैप, लीफलेट, ओएसआरएम और गूगल मैप्स के निःशुल्क उपयोग से लागत न्यूनतम रहती है।",
    p4Title: "आपसी विश्वास",
    p4Desc: "यात्री दैनिक यात्रा के लिए अपने पसंदीदा वाहन मालिक को सहेज सकते हैं।",
  },
};

export default function AboutPage() {
  const { lang } = useLanguage();
  const c = lang === "hi" ? ABOUT_COPY.hi : ABOUT_COPY.en;

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      <AppHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 pb-16 pt-10">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {c.back}
        </Link>

        <div className="mt-5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
            {c.badge}
          </span>
          <h1 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-5xl">
            {c.title}
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-400">
            {c.lead}
          </p>
        </div>

        <section className="mt-10 rounded-3xl border border-emerald-500/20 bg-slate-900/75 p-6">
          <div className="flex items-center gap-2.5 text-emerald-400">
            <Target className="h-5 w-5" />
            <h2 className="text-lg font-bold text-white">{c.missionTitle}</h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            {c.missionBody}
          </p>
        </section>

        <section className="mt-8 grid gap-4 sm:grid-cols-2">
          {[
            { icon: IndianRupee, title: c.p1Title, desc: c.p1Desc },
            { icon: ShieldCheck, title: c.p2Title, desc: c.p2Desc },
            { icon: Smartphone, title: c.p3Title, desc: c.p3Desc },
            { icon: HeartHandshake, title: c.p4Title, desc: c.p4Desc },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-3 text-base font-bold text-white">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  {item.desc}
                </p>
              </div>
            );
          })}
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
