"use client";

import { useState } from "react";
import { Check, Copy, Heart, QrCode, Smartphone, Zap } from "lucide-react";
import AppHeader from "@/components/AppHeader";

const UPI_ID = "ritikgurumzp@axl";
const PAYEE_NAME = "CRWO Support";
const PRESETS = [51, 101, 251, 501];

export default function DonatePage() {
  const [amount, setAmount] = useState<string>("101");
  const [copied, setCopied] = useState(false);

  const numericAmt = Number(amount);
  const hasValidAmt = Number.isFinite(numericAmt) && numericAmt > 0;
  const upiUri =
    `upi://pay?pa=${encodeURIComponent(UPI_ID)}&pn=${encodeURIComponent(PAYEE_NAME)}` +
    (hasValidAmt ? `&am=${numericAmt.toFixed(2)}` : "") +
    `&cu=INR&tn=${encodeURIComponent("CRWO 0% Commission Support")}`;

  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(upiUri)}`;

  function handleCopy() {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(UPI_ID);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <AppHeader />
      <main className="mx-auto max-w-xl px-4 py-8 space-y-6">
        <div className="rounded-3xl border border-amber-500/30 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/40 p-6 text-center shadow-2xl space-y-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-1 text-[11px] font-bold text-amber-300">
            <Heart className="h-3.5 w-3.5 fill-current text-rose-400" />
            Support / Donate CRWO
          </span>
          <h1 className="text-2xl font-black text-white">
            Keep CRWO 0% Commission Forever
          </h1>
          <p className="text-xs leading-relaxed text-slate-300">
            CRWO takes <strong>₹0 commission</strong> from bike, auto &amp; cab owners. Your voluntary support helps us cover Play Store registration, maps, and server costs.
          </p>
        </div>

        <div className="rounded-3xl border border-emerald-500/25 bg-slate-900/90 p-5 space-y-5 shadow-xl">
          {/* Amount Selector */}
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Choose Support Amount (Optional)
            </p>
            <div className="grid grid-cols-4 gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setAmount(String(p))}
                  className={`rounded-xl border py-2 text-xs font-black transition ${
                    amount === String(p)
                      ? "border-emerald-400 bg-emerald-500 text-slate-950"
                      : "border-slate-700 bg-slate-950 text-slate-200 hover:border-emerald-500/50"
                  }`}
                >
                  ₹{p}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Custom amount (₹) or leave blank"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              {amount && (
                <button
                  type="button"
                  onClick={() => setAmount("")}
                  className="shrink-0 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs font-semibold text-slate-400 hover:text-white"
                >
                  Any
                </button>
              )}
            </div>
          </div>

          {/* Scan QR from Another Device */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950 p-5 text-center space-y-3">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
              <QrCode className="h-4 w-4" />
              Scan QR Code from Another Device
            </p>
            <div className="mx-auto inline-block rounded-2xl bg-white p-3 shadow-lg">
              <img
                src={qrUrl}
                alt="CRWO Support UPI QR"
                className="h-48 w-48 rounded-lg"
              />
            </div>
            <div className="flex items-center justify-center gap-2">
              <span className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 font-mono text-xs font-bold text-white">
                {UPI_ID}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500 hover:text-slate-950"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy UPI"}
              </button>
            </div>
          </div>

          {/* Direct Pay via UPI Apps */}
          <div className="space-y-2">
            <a
              href={upiUri}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-500 py-3.5 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400"
            >
              <Smartphone className="h-4 w-4" />
              Direct Pay via UPI Apps {hasValidAmt ? `(₹${numericAmt})` : ""}
            </a>
            <p className="flex items-center justify-center gap-1 text-[11px] text-slate-400">
              <Zap className="h-3 w-3 text-emerald-400" />
              Works with PhonePe, Google Pay, Paytm, BHIM &amp; all UPI apps
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
