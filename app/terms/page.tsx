"use client";

import Link from "next/link";
import { ArrowLeft, FileText } from "lucide-react";
import AppHeader from "@/components/AppHeader";
import SiteFooter from "@/components/SiteFooter";
import { useLanguage } from "@/components/LanguageProvider";

export default function TermsPage() {
  const { lang } = useLanguage();
  const isHi = lang === "hi";

  const sections = isHi
    ? [
        {
          title: "1. प्लेटफ़ॉर्म की भूमिका",
          body: "CRWO एक प्रौद्योगिकी प्लेटफ़ॉर्म है जो यात्रियों को स्वतंत्र वाहन मालिकों से सीधे जोड़ता है। वाहन मालिक स्वतंत्र संचालक हैं और वे अपने वाहन के वैध दस्तावेज़ व सुरक्षा के लिए उत्तरदायी हैं।",
        },
        {
          title: "2. प्रथम वर्ष 0% कमीशन और सीधा भुगतान",
          body: "CRWO प्रथम वर्ष में कोई सवारी कमीशन नहीं लेता। पूरा किराया यात्री द्वारा सीधे नकद या वाहन मालिक की यूपीआई आईडी पर भुगतान किया जाता है।",
        },
        {
          title: "3. केवाईसी और 12-माह दस्तावेज़ नियम",
          body: "प्रत्येक वाहन मालिक के लिए आधार, पैन और वाहन आरसी सत्यापन अनिवार्य है। ड्राइविंग लाइसेंस, बीमा और प्रदूषण प्रमाणपत्र (पीयूसी) 12 महीनों के भीतर अद्यतन किए जा सकते हैं।",
        },
        {
          title: "4. यात्रा सुरक्षा और ओटीपी नियम",
          body: "यात्री को अपना 4-अंकीय ओटीपी केवल निर्धारित वाहन मालिक को पिकअप पर देना चाहिए। किसी भी आपात स्थिति में 112 आपातकालीन सेवा का उपयोग करें।",
        },
        {
          title: "5. खाता निलंबन व विवाद",
          body: "गलत दस्तावेज़, दुर्व्यवहार या बार-बार बिना कारण रद्दीकरण की स्थिति में प्रशासन किसी भी खाते को अस्थायी या स्थायी रूप से रोक सकता है। सहायता के लिए crwosupport@gmail.com पर संपर्क करें।",
        },
      ]
    : [
        {
          title: "1. Platform Role",
          body: "CRWO operates as a direct technology connector between passengers and independent vehicle owners. Owners are responsible for maintaining roadworthy vehicles, lawful operation, and safe driving practices.",
        },
        {
          title: "2. 0% First-Year Commission & Direct Settlement",
          body: "CRWO charges 0% commission on rides during the first year. Passengers settle 100% of the calculated fare directly with the owner via cash or the owner's UPI ID. CRWO is not responsible for payment gateway delays outside the platform.",
        },
        {
          title: "3. Owner KYC & 12-Month Optional Window",
          body: "Aadhaar, PAN, and Vehicle RC verification are mandatory before going online. Optional compliance documents (Driving License, Insurance, and Pollution Certificate) must be kept current and uploaded within 12 months of approval.",
        },
        {
          title: "4. Trip Safety, OTP & Emergency Use",
          body: "Passengers must verify the vehicle number and share the 4-digit start OTP only with their assigned owner at pickup. In emergencies, contact local authorities or dial 112 immediately.",
        },
        {
          title: "5. Cancellations & Account Enforcement",
          body: "Administrators may suspend or block accounts that submit falsified KYC records, engage in unsafe conduct, or abuse ride booking features. For disputes, email crwosupport@gmail.com.",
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
          <FileText className="h-5 w-5" />
          <span className="text-xs font-bold uppercase tracking-wider">
            {isHi ? "नियम और शर्तें" : "Terms & Conditions"}
          </span>
        </div>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">
          {isHi ? "CRWO नियम और शर्तें" : "CRWO Terms & Conditions"}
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
