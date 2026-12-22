"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";

const CUSTOMER_REASONS = [
  "Changed my mind",
  "Rider taking too long",
  "Wrong pickup/drop location",
  "Booked another ride",
  "Price / fare issue",
];

const RIDER_REASONS = [
  "Customer not reachable",
  "Vehicle / Tyre issue",
  "Pickup too far",
  "Wrong pickup pin",
  "Personal emergency",
];

interface CancelRideModalProps {
  open: boolean;
  role: "customer" | "rider";
  busy?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
}

export default function CancelRideModal({
  open,
  role,
  busy = false,
  onClose,
  onConfirm,
}: CancelRideModalProps) {
  const presets = role === "rider" ? RIDER_REASONS : CUSTOMER_REASONS;
  const [selected, setSelected] = useState<string>(presets[0]);
  const [otherText, setOtherText] = useState<string>("");

  if (!open) return null;

  function handleConfirm() {
    if (busy) return;
    const reason = otherText.trim() || selected || `Cancelled by ${role}`;
    void onConfirm(reason);
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Cancel Ride Reason"
    >
      <div className="w-full max-w-sm rounded-3xl border border-red-500/35 bg-slate-900 p-5 shadow-2xl space-y-3.5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-black text-white">Cancel Ride Reason</h3>
            <p className="text-[11px] text-slate-400">
              Select a reason to cancel instantly
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          {presets.map((reason) => {
            const active = selected === reason && !otherText.trim();
            return (
              <label
                key={reason}
                className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs transition ${
                  active
                    ? "border-red-500/50 bg-red-500/10 text-red-200"
                    : "border-slate-800 bg-slate-950 text-slate-200 hover:border-slate-700"
                }`}
              >
                <input
                  type="radio"
                  name="crwo_cancel_reason"
                  value={reason}
                  checked={selected === reason}
                  onChange={() => {
                    setSelected(reason);
                    setOtherText("");
                  }}
                  className="accent-red-500"
                />
                <span>{reason}</span>
              </label>
            );
          })}
        </div>

        <input
          type="text"
          value={otherText}
          onChange={(e) => setOtherText(e.target.value)}
          placeholder="Other reason (optional)..."
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-red-500 focus:outline-none"
        />

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 py-2.5 text-xs font-bold text-slate-300 transition hover:bg-slate-800 disabled:opacity-50"
          >
            Keep Ride
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-red-500 py-2.5 text-xs font-black text-white transition hover:bg-red-400 disabled:opacity-60"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Confirm Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
