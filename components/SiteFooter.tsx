"use client";

import Link from "next/link";
import { Zap } from "lucide-react";
import { useLanguage } from "./LanguageProvider";

const FOOTER_LABELS = {
  en: {
    tagline: "Commission-free Ride With Owners",
    about: "About Us",
    contact: "Contact Us",
    privacy: "Privacy Policy",
    terms: "Terms & Conditions",
  },
  hi: {
    tagline: "वाहन मालिकों के साथ कमीशन-मुक्त सवारी",
    about: "हमारे बारे में",
    contact: "संपर्क करें",
    privacy: "गोपनीयता नीति",
    terms: "नियम और शर्तें",
  },
  or: {
    tagline: "ମାଲିକଙ୍କ ସହ କମିଶନ-ମୁକ୍ତ ଯାତ୍ରା",
    about: "ଆମ ବିଷୟରେ",
    contact: "ଯୋଗାଯୋଗ",
    privacy: "ଗୋପନୀୟତା ନୀତି",
    terms: "ନିୟମ ଓ ସର୍ତ୍ତାବଳୀ",
  },
  bn: {
    tagline: "মালিকের সাথে কমিশন-মুক্ত যাত্রা",
    about: "আমাদের সম্পর্কে",
    contact: "যোগাযোগ করুন",
    privacy: "গোপনীয়তা নীতি",
    terms: "শর্তাবলী",
  },
  gu: {
    tagline: "માલિક સાથે કમિશન-મુક્ત સવારી",
    about: "અમારા વિશે",
    contact: "સંપર્ક કરો",
    privacy: "ગોપનીયતા નીતિ",
    terms: "નિયમો અને શરતો",
  },
  ta: {
    tagline: "உரிமையாளருடன் கமிஷன் இல்லா பயணம்",
    about: "எங்களைப் பற்றி",
    contact: "தொடர்பு கொள்ள",
    privacy: "தனியுரிமைக் கொள்கை",
    terms: "விதிமுறைகள் & நிபந்தனைகள்",
  },
  te: {
    tagline: "యజమానితో కమీషన్ లేని ప్రయాణం",
    about: "మా గురించి",
    contact: "సంప్రదించండి",
    privacy: "గోప్యతా విధానం",
    terms: "నిబంధనలు & షరతులు",
  },
  mr: {
    tagline: "मालकासोबत कमिशन-मुक्त प्रवास",
    about: "आमच्याबद्दल",
    contact: "संपर्क साधा",
    privacy: "गोपनीयता धोरण",
    terms: "अटी व शर्ती",
  },
};

export default function SiteFooter() {
  const { lang, t } = useLanguage();
  const labels = FOOTER_LABELS[lang] ?? FOOTER_LABELS.en;

  return (
    <footer className="border-t border-slate-800/80 bg-slate-950/95">
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500 text-slate-950">
              <Zap className="h-4 w-4 fill-current" />
            </span>
            <div>
              <span className="text-sm font-black tracking-tight text-white">
                CRWO
              </span>
              <span className="mx-2 text-slate-600">•</span>
              <span className="text-xs text-slate-400">{labels.tagline}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-slate-400">
            <Link href="/ride" className="transition hover:text-emerald-400">
              {t.navRide}
            </Link>
            <Link href="/captain" className="transition hover:text-emerald-400">
              {t.navCaptain}
            </Link>
            <Link href="/admin" className="transition hover:text-emerald-400">
              {t.navAdmin}
            </Link>
            <span className="hidden h-3 w-px bg-slate-700 sm:inline-block" />
            <Link href="/about" className="transition hover:text-emerald-400">
              {labels.about}
            </Link>
            <Link href="/contact" className="transition hover:text-emerald-400">
              {labels.contact}
            </Link>
            <Link href="/privacy" className="transition hover:text-emerald-400">
              {labels.privacy}
            </Link>
            <Link href="/terms" className="transition hover:text-emerald-400">
              {labels.terms}
            </Link>
          </div>
        </div>

        <p className="mt-6 border-t border-slate-800/60 pt-4 text-center text-[11px] text-slate-500 sm:text-left">
          © 2026 CRWO — {labels.tagline}
        </p>
      </div>
    </footer>
  );
}
