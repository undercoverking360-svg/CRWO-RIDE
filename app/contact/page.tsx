"use client";

import { useState, FormEvent } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  PhoneCall,
  Send,
  ShieldAlert,
} from "lucide-react";
import AppHeader from "@/components/AppHeader";
import SiteFooter from "@/components/SiteFooter";
import { useLanguage } from "@/components/LanguageProvider";

const SUPPORT_EMAIL = "crwosupport@gmail.com";

export default function ContactPage() {
  const { lang } = useLanguage();
  const isHi = lang === "hi";

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [topic, setTopic] = useState("General Support");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{
    savedToDb: boolean;
    emailSent: boolean;
    mailtoUrl: string;
  } | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !message.trim()) return;

    setSending(true);
    setError(null);

    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          topic,
          message: message.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        savedToDb?: boolean;
        emailSent?: boolean;
      };

      if (!res.ok || !data.ok) {
        throw new Error(
          data.error ||
            (isHi
              ? "संदेश भेजा नहीं जा सका। कृपया पुनः प्रयास करें।"
              : "Could not send message. Please try again.")
        );
      }

      const mailtoUrl = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
        `[CRWO] ${topic} - ${name.trim()}`
      )}&body=${encodeURIComponent(
        `Name: ${name.trim()}\nEmail: ${email.trim()}\n\n${message.trim()}`
      )}`;

      setSubmitted({
        savedToDb: Boolean(data.savedToDb),
        emailSent: Boolean(data.emailSent),
        mailtoUrl,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please email us directly."
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      <AppHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 pb-16 pt-10">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {isHi ? "मुख्य पृष्ठ पर वापस" : "Back to Home"}
        </Link>

        <div className="mt-5">
          <span className="inline-flex rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
            {isHi ? "संपर्क करें" : "Contact Us"}
          </span>
          <h1 className="mt-3 text-3xl font-black tracking-tight text-white sm:text-5xl">
            {isHi ? "हम आपकी सहायता के लिए उपलब्ध हैं।" : "We are here to help."}
          </h1>
          <p className="mt-3 text-sm text-slate-400">
            {isHi
              ? "सवारी सहायता, वाहन मालिक केवाईसी प्रश्न या साझेदारी के लिए हमसे संपर्क करें।"
              : "Reach out for ride support, owner KYC verification help, safety feedback, or city partnerships."}
          </p>
        </div>

        <div className="mt-8 grid gap-6 md:grid-cols-5">
          <div className="space-y-3 md:col-span-2">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <Mail className="h-5 w-5 text-emerald-400" />
              <h2 className="mt-2 text-sm font-bold text-white">
                {isHi ? "ईमेल सहायता" : "Support Gmail"}
              </h2>
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="mt-1 block break-all text-xs font-semibold text-emerald-400 hover:underline"
              >
                {SUPPORT_EMAIL}
              </a>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <Clock className="h-5 w-5 text-emerald-400" />
              <h2 className="mt-2 text-sm font-bold text-white">
                {isHi ? "सहायता समय" : "Support Hours"}
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                {isHi
                  ? "प्रतिदिन सुबह 8:00 से रात 10:00 बजे तक"
                  : "Monday – Sunday, 8:00 AM to 10:00 PM IST"}
              </p>
            </div>

            <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4">
              <ShieldAlert className="h-5 w-5 text-red-400" />
              <h2 className="mt-2 text-sm font-bold text-white">
                {isHi ? "आपातकालीन सहायता" : "Emergency Safety"}
              </h2>
              <p className="mt-1 text-xs text-slate-300">
                {isHi
                  ? "किसी भी आपात स्थिति में तुरंत 112 पर कॉल करें।"
                  : "For immediate on-trip emergencies, dial India's national helpline."}
              </p>
              <a
                href="tel:112"
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-red-500 px-3 py-1.5 text-xs font-bold text-white"
              >
                <PhoneCall className="h-3.5 w-3.5" />
                {isHi ? "कॉल 112" : "Call 112"}
              </a>
            </div>
          </div>

          <div className="rounded-3xl border border-emerald-500/20 bg-slate-900/75 p-6 md:col-span-3">
            {submitted ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <CheckCircle2 className="h-12 w-12 text-emerald-400" />
                <h2 className="mt-3 text-lg font-bold text-white">
                  {isHi ? "संदेश प्राप्त हुआ!" : "Message Received!"}
                </h2>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-400">
                  {submitted.emailSent
                    ? isHi
                      ? `आपका संदेश सीधे ${SUPPORT_EMAIL} पर भेज दिया गया है।`
                      : `Your message has been delivered to ${SUPPORT_EMAIL}.`
                    : submitted.savedToDb
                      ? isHi
                        ? `आपका संदेश सुरक्षित रूप से सहेजा गया है (${SUPPORT_EMAIL} इनबॉक्स)।`
                        : `Your message has been saved for the CRWO Admin team (${SUPPORT_EMAIL}).`
                      : isHi
                        ? `हमारी टीम शीघ्र ही ${SUPPORT_EMAIL} से उत्तर देगी।`
                        : `Our support team handles requests at ${SUPPORT_EMAIL}.`}
                </p>

                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  <a
                    href={submitted.mailtoUrl}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    {isHi ? "जीमेल से भेजें" : "Send via Gmail App"}
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setSubmitted(null);
                      setName("");
                      setEmail("");
                      setMessage("");
                    }}
                    className="rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-slate-950"
                  >
                    {isHi ? "नया संदेश भेजें" : "Send Another Message"}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3.5">
                <h2 className="text-base font-bold text-white">
                  {isHi ? "संदेश भेजें" : "Send a Message"}
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={isHi ? "पूरा नाम" : "Full Name"}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                  />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={isHi ? "ईमेल पता" : "Email Address"}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <select
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                >
                  <option value="General Support">
                    {isHi ? "सामान्य सहायता" : "General Support"}
                  </option>
                  <option value="Owner KYC">
                    {isHi ? "वाहन मालिक केवाईसी" : "Owner KYC Verification"}
                  </option>
                  <option value="Safety Report">
                    {isHi ? "सुरक्षा शिकायत" : "Safety Feedback / Report"}
                  </option>
                  <option value="Partnership">
                    {isHi ? "शहर साझेदारी" : "City Partnership"}
                  </option>
                </select>
                <textarea
                  required
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={
                    isHi ? "अपना संदेश विस्तार से लिखें..." : "How can we help?"
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
                />

                {error && (
                  <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-xs font-black text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
                >
                  {sending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  {isHi ? "संदेश भेजें" : "Submit Message"}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
