"use client";

import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import AppHeader from "@/components/AppHeader";
import SiteFooter from "@/components/SiteFooter";
import { useLanguage } from "@/components/LanguageProvider";

export default function PrivacyPage() {
  const { lang } = useLanguage();
  const isHi = lang === "hi";

  const sections = isHi
    ? [
        {
          title: "1. हम कौन-सी जानकारी एकत्र करते हैं",
          body: "खाता नाम, मोबाइल नंबर, ईमेल पता, यात्रा पिकअप/गंतव्य निर्देशांक और वाहन मालिकों के लिए वाहन संख्या, यूपीआई आईडी तथा केवाईसी दस्तावेज़ (आधार, पैन, आरसी एवं वैकल्पिक रूप से ड्राइविंग लाइसेंस, बीमा व पीयूसी)।",
        },
        {
          title: "2. लोकेशन और जीपीएस डेटा का उपयोग",
          body: "यात्रियों का जीपीएस स्थान केवल पिकअप पता पहचानने और मार्ग दूरी निकालने के लिए उपयोग होता है। ऑनलाइन वाहन मालिकों का स्थान प्रत्येक 15 सेकंड में नजदीकी सवारी मिलान के लिए अद्यतन होता है।",
        },
        {
          title: "3. केवाईसी दस्तावेज़ों की सुरक्षा",
          body: "सभी अपलोड किए गए केवाईसी दस्तावेज़ सुरक्षित निजी क्लाउड स्टोरेज में एन्क्रिप्टेड रूप से रखे जाते हैं। अधिकृत प्रशासक उन्हें केवल अस्थायी सुरक्षित लिंक के माध्यम से सत्यापन हेतु देख सकते हैं।",
        },
        {
          title: "4. भुगतान जानकारी",
          body: "CRWO कोई क्रेडिट/डेबिट कार्ड या बैंक पासवर्ड संग्रहीत नहीं करता। सभी भुगतान यात्री और वाहन मालिक के बीच सीधे नकद या यूपीआई के माध्यम से होते हैं।",
        },
        {
          title: "5. डेटा साझाकरण और हटाने का अधिकार",
          body: "हम आपका व्यक्तिगत डेटा विज्ञापन कंपनियों को नहीं बेचते। आप crwosupport@gmail.com पर ईमेल करके अपने खाते और डेटा को हटाने का अनुरोध कर सकते हैं।",
        },
      ]
    : [
        {
          title: "1. Information We Collect",
          body: "We collect your name, phone number, email address, ride pickup/drop coordinates, and—for vehicle owners—vehicle type, vehicle number, direct UPI ID, and KYC verification documents (mandatory Aadhaar, PAN, and RC; optional DL, Insurance, and PUC).",
        },
        {
          title: "2. Location & GPS Usage",
          body: "Customer GPS coordinates are used strictly for pickup detection and route fare estimation. Online owners share live coordinates every 15 seconds solely to match nearby rides and display arrival progress.",
        },
        {
          title: "3. KYC Document Protection",
          body: "Uploaded KYC images are compressed and stored inside encrypted private cloud storage. Administrators view documents strictly through temporary secure verification links.",
        },
        {
          title: "4. Payments & Financial Data",
          body: "CRWO does not process card payments, operate locked wallets, or store banking passwords. Fares are settled directly between passenger and vehicle owner via cash or direct UPI.",
        },
        {
          title: "5. Third-Party Sharing & Deletion",
          body: "We never sell personal data to advertisers. You may request account review or permanent data deletion anytime by emailing crwosupport@gmail.com.",
        },
      ];

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      <AppHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-16 pt-10">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {isHi ? "मुख्य पृष्ठ पर वापस" : "Back to Home"}
        </Link>

        <div className="mt-5 flex items-center gap-2 text-emerald-400">
          <Lock className="h-5 w-5" />
          <span className="text-xs font-bold uppercase tracking-wider">
            {isHi ? "गोपनीयता नीति" : "Privacy Policy"}
          </span>
        </div>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">
          {isHi ? "CRWO गोपनीयता नीति" : "CRWO Privacy Policy"}
        </h1>
        <p className="mt-2 text-xs text-slate-400">
          {isHi ? "अंतिम अद्यतन: दिसंबर 2026" : "Last updated: December 2026"}
        </p>

        <div className="mt-8 space-y-4">
          {sections.map((s) => (
            <section
              key={s.title}
              className="rounded-2xl border border-slate-800 bg-slate-900/65 p-5"
            >
              <h2 className="text-sm font-bold text-white">{s.title}</h2>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                {s.body}
              </p>
            </section>
          ))}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
