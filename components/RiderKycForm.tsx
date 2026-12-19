"use client";

import { useState, FormEvent, ChangeEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileCheck2,
  Loader2,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { supabase, type Profile, type RiderKyc } from "@/lib/supabase";
import {
  compressKycImage,
  formatBytes,
  formatIndianDate,
  uploadKycDocument,
  type CompressedUploadResult,
  type KycDocKey,
} from "@/lib/kyc";
import { useLanguage } from "./LanguageProvider";
import type { Translations } from "@/lib/i18n";

interface RiderKycFormProps {
  profile: Profile;
  existingKyc?: RiderKyc | null;
  mode?: "full" | "optional_only";
  onSubmitted: (kyc: RiderKyc) => void;
  onCancel?: () => void;
}

interface DocUploadFieldProps {
  docKey: KycDocKey;
  label: string;
  requiredBadge: "COMPULSORY" | "OPTIONAL";
  placeholder: string;
  numberValue: string;
  onNumberChange: (val: string) => void;
  existingPath?: string | null;
  selectedResult?: CompressedUploadResult | null;
  compressing: boolean;
  t: Translations;
  onFilePick: (key: KycDocKey, e: ChangeEvent<HTMLInputElement>) => void;
  onClearFile: (key: KycDocKey) => void;
}

function DocUploadField({
  docKey,
  label,
  requiredBadge,
  placeholder,
  numberValue,
  onNumberChange,
  existingPath,
  selectedResult,
  compressing,
  t,
  onFilePick,
  onClearFile,
}: DocUploadFieldProps) {
  const isCompulsory = requiredBadge === "COMPULSORY";

  return (
    <div
      className={`rounded-2xl border p-3.5 space-y-2.5 ${
        isCompulsory
          ? "border-emerald-500/25 bg-slate-950/75"
          : "border-amber-500/20 bg-slate-950/55"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold text-white">{label}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide ${
            isCompulsory
              ? "bg-emerald-500/20 text-emerald-300"
              : "bg-amber-500/15 text-amber-300"
          }`}
        >
          {isCompulsory ? t.compulsory : t.kycOptBadgeLabel}
        </span>
      </div>

      <input
        type="text"
        value={numberValue}
        onChange={(e) => onNumberChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs uppercase text-white placeholder:normal-case placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
      />

      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] font-semibold text-slate-200 transition hover:border-emerald-500/50 hover:text-emerald-300">
          {compressing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
          ) : (
            <Upload className="h-3.5 w-3.5 text-emerald-400" />
          )}
          <span>
            {compressing
              ? t.kycCompressing
              : selectedResult || existingPath
                ? t.kycReplacePhoto
                : t.kycUploadPhoto}
          </span>
          <input
            type="file"
            accept="image/*,application/pdf"
            className="hidden"
            disabled={compressing}
            onChange={(e) => onFilePick(docKey, e)}
          />
        </label>

        {selectedResult ? (
          <div className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/10 px-2.5 py-1.5 text-[10px] font-medium text-emerald-300">
            <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
            <span className="max-w-[140px] truncate">
              {selectedResult.file.name}
            </span>
            <span className="text-emerald-200/80">
              {selectedResult.wasCompressed
                ? `(${formatBytes(selectedResult.originalBytes)} → ${formatBytes(
                    selectedResult.compressedBytes
                  )})`
                : `(${formatBytes(selectedResult.originalBytes)})`}
            </span>
            <button
              type="button"
              onClick={() => onClearFile(docKey)}
              className="ml-0.5 text-slate-400 hover:text-red-300"
              aria-label={`Remove ${label} file`}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : existingPath ? (
          <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/10 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {t.kycAlreadyUploaded}
          </span>
        ) : (
          <span className="text-[10px] text-slate-500">{t.kycUploadHint}</span>
        )}
      </div>
    </div>
  );
}

export default function RiderKycForm({
  profile,
  existingKyc = null,
  mode = "full",
  onSubmitted,
  onCancel,
}: RiderKycFormProps) {
  const { t } = useLanguage();
  const isOptionalOnly = mode === "optional_only";

  const [fullName, setFullName] = useState(
    existingKyc?.full_name || profile.full_name || ""
  );
  const [fatherName, setFatherName] = useState(existingKyc?.father_name || "");
  const [dob, setDob] = useState(existingKyc?.dob || "");

  const [aadhaarNumber, setAadhaarNumber] = useState(
    existingKyc?.aadhaar_number || ""
  );
  const [panNumber, setPanNumber] = useState(existingKyc?.pan_number || "");
  const [rcNumber, setRcNumber] = useState(
    existingKyc?.rc_number || profile.vehicle_number || ""
  );

  const [dlNumber, setDlNumber] = useState(existingKyc?.dl_number || "");
  const [insuranceNumber, setInsuranceNumber] = useState(
    existingKyc?.insurance_number || ""
  );
  const [pucNumber, setPucNumber] = useState(existingKyc?.puc_number || "");

  const [files, setFiles] = useState<
    Partial<Record<KycDocKey, CompressedUploadResult>>
  >({});
  const [compressingKey, setCompressingKey] = useState<KycDocKey | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleFilePick(
    key: KycDocKey,
    e: ChangeEvent<HTMLInputElement>
  ) {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;

    setError(null);
    if (picked.size > 15 * 1024 * 1024) {
      setError("File size bahut bada hai (max 15 MB before compression).");
      return;
    }

    setCompressingKey(key);
    try {
      const result = await compressKycImage(picked, 1200, 0.72);
      setFiles((prev) => ({ ...prev, [key]: result }));
    } catch {
      setError("Image compress karne mein error aaya. Dusri photo try karein.");
    } finally {
      setCompressingKey(null);
    }
  }

  function handleClearFile(key: KycDocKey) {
    setFiles((prev) => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);

    try {
      if (isOptionalOnly) {
        if (!existingKyc) {
          throw new Error("Existing KYC record nahi mila.");
        }

        const hasAnyUpdate =
          Boolean(files.dl) ||
          Boolean(files.insurance) ||
          Boolean(files.puc) ||
          dlNumber.trim() !== (existingKyc.dl_number || "") ||
          insuranceNumber.trim() !== (existingKyc.insurance_number || "") ||
          pucNumber.trim() !== (existingKyc.puc_number || "");

        if (!hasAnyUpdate) {
          throw new Error("Kripya kam se kam ek document update karein.");
        }

        // Validate paired number + photo for updated optional docs
        if (
          (dlNumber.trim() && !files.dl && !existingKyc.dl_doc_path) ||
          (files.dl && !dlNumber.trim())
        ) {
          throw new Error("DL ke liye number aur photo dono dein.");
        }
        if (
          (insuranceNumber.trim() &&
            !files.insurance &&
            !existingKyc.insurance_doc_path) ||
          (files.insurance && !insuranceNumber.trim())
        ) {
          throw new Error("Insurance ke liye number aur photo dono dein.");
        }
        if (
          (pucNumber.trim() && !files.puc && !existingKyc.puc_doc_path) ||
          (files.puc && !pucNumber.trim())
        ) {
          throw new Error("PUC ke liye number aur photo dono dein.");
        }

        setSubmitting(true);
        setStatusMsg("Documents securely upload ho rahe hain...");

        const dlPath = files.dl
          ? await uploadKycDocument(profile.id, "dl", files.dl.file)
          : existingKyc.dl_doc_path;
        const insurancePath = files.insurance
          ? await uploadKycDocument(
              profile.id,
              "insurance",
              files.insurance.file
            )
          : existingKyc.insurance_doc_path;
        const pucPath = files.puc
          ? await uploadKycDocument(profile.id, "puc", files.puc.file)
          : existingKyc.puc_doc_path;

        const { data, error: updateErr } = await supabase
          .from("rider_kyc")
          .update({
            dl_number: dlNumber.trim().toUpperCase() || null,
            dl_doc_path: dlPath,
            insurance_number: insuranceNumber.trim().toUpperCase() || null,
            insurance_doc_path: insurancePath,
            puc_number: pucNumber.trim().toUpperCase() || null,
            puc_doc_path: pucPath,
            updated_at: new Date().toISOString(),
          })
          .eq("rider_id", profile.id)
          .select("*")
          .single();

        if (updateErr) throw updateErr;
        onSubmitted(data as RiderKyc);
        return;
      }

      // FULL KYC VALIDATION
      if (!fullName.trim()) throw new Error("Full Name zaroori hai.");
      if (!fatherName.trim()) throw new Error("Father's Name zaroori hai.");
      if (!dob) throw new Error("Date of Birth (DOB) zaroori hai.");

      const cleanAadhaar = aadhaarNumber.replace(/\s+/g, "");
      if (!/^\d{12}$/.test(cleanAadhaar)) {
        throw new Error("Aadhaar Number valid 12 digits ka hona chahiye.");
      }
      if (!files.aadhaar && !existingKyc?.aadhaar_doc_path) {
        throw new Error("Aadhaar Card photo upload karna COMPULSORY hai.");
      }

      const cleanPan = panNumber.trim().toUpperCase();
      if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(cleanPan)) {
        throw new Error("PAN Number valid format mein dein (e.g. ABCDE1234F).");
      }
      if (!files.pan && !existingKyc?.pan_doc_path) {
        throw new Error("PAN Card photo upload karna COMPULSORY hai.");
      }

      const cleanRc = rcNumber.trim().toUpperCase();
      if (!cleanRc) {
        throw new Error("Vehicle RC Number COMPULSORY hai.");
      }
      if (!files.rc && !existingKyc?.rc_doc_path) {
        throw new Error("Vehicle RC photo upload karna COMPULSORY hai.");
      }

      // Optional paired checks
      if (
        (dlNumber.trim() && !files.dl && !existingKyc?.dl_doc_path) ||
        (files.dl && !dlNumber.trim())
      ) {
        throw new Error(
          "DL optional hai — agar add kar rahe hain to number aur photo dono dein."
        );
      }
      if (
        (insuranceNumber.trim() &&
          !files.insurance &&
          !existingKyc?.insurance_doc_path) ||
        (files.insurance && !insuranceNumber.trim())
      ) {
        throw new Error(
          "Insurance optional hai — agar add kar rahe hain to number aur photo dono dein."
        );
      }
      if (
        (pucNumber.trim() && !files.puc && !existingKyc?.puc_doc_path) ||
        (files.puc && !pucNumber.trim())
      ) {
        throw new Error(
          "PUC optional hai — agar add kar rahe hain to number aur photo dono dein."
        );
      }

      setSubmitting(true);
      setStatusMsg("Compressed documents upload ho rahe hain...");

      const aadhaarPath = files.aadhaar
        ? await uploadKycDocument(profile.id, "aadhaar", files.aadhaar.file)
        : existingKyc!.aadhaar_doc_path;
      const panPath = files.pan
        ? await uploadKycDocument(profile.id, "pan", files.pan.file)
        : existingKyc!.pan_doc_path;
      const rcPath = files.rc
        ? await uploadKycDocument(profile.id, "rc", files.rc.file)
        : existingKyc!.rc_doc_path;

      const dlPath = files.dl
        ? await uploadKycDocument(profile.id, "dl", files.dl.file)
        : existingKyc?.dl_doc_path ?? null;
      const insurancePath = files.insurance
        ? await uploadKycDocument(
            profile.id,
            "insurance",
            files.insurance.file
          )
        : existingKyc?.insurance_doc_path ?? null;
      const pucPath = files.puc
        ? await uploadKycDocument(profile.id, "puc", files.puc.file)
        : existingKyc?.puc_doc_path ?? null;

      const nowIso = new Date().toISOString();
      const dueIso =
        existingKyc?.optional_docs_due_at ||
        new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

      setStatusMsg("KYC record save ho raha hai...");

      const { data: saved, error: upsertErr } = await supabase
        .from("rider_kyc")
        .upsert(
          {
            rider_id: profile.id,
            full_name: fullName.trim(),
            father_name: fatherName.trim(),
            dob,
            aadhaar_number: cleanAadhaar,
            aadhaar_doc_path: aadhaarPath,
            pan_number: cleanPan,
            pan_doc_path: panPath,
            rc_number: cleanRc,
            rc_doc_path: rcPath,
            dl_number: dlNumber.trim().toUpperCase() || null,
            dl_doc_path: dlPath,
            insurance_number: insuranceNumber.trim().toUpperCase() || null,
            insurance_doc_path: insurancePath,
            puc_number: pucNumber.trim().toUpperCase() || null,
            puc_doc_path: pucPath,
            optional_docs_due_at: dueIso,
            kyc_status: "pending",
            rejection_reason: null,
            reviewed_at: null,
            submitted_at: nowIso,
            updated_at: nowIso,
          },
          { onConflict: "rider_id" }
        )
        .select("*")
        .single();

      if (upsertErr) throw upsertErr;
      onSubmitted(saved as RiderKyc);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "KYC submit karte waqt error aaya."
      );
    } finally {
      setSubmitting(false);
      setStatusMsg(null);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-3xl border border-emerald-500/25 bg-slate-900/90 p-5 shadow-xl space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            {isOptionalOnly ? t.kycBadgeOpt : t.kycBadge}
          </div>
          <h2 className="mt-2 text-lg font-black text-white">
            {isOptionalOnly ? t.kycFormTitleOpt : t.kycFormTitle}
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            {isOptionalOnly
              ? `${t.capOptionalNote} (${formatIndianDate(
                  existingKyc?.optional_docs_due_at
                )})`
              : t.kycFormSub}
          </p>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-slate-700 p-1.5 text-slate-400 hover:text-white"
            aria-label={t.close}
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {!isOptionalOnly && existingKyc?.kyc_status === "rejected" && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-red-500/40 bg-red-500/10 p-3.5 text-xs text-red-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
          <div>
            <p className="font-bold text-red-300">{t.kycRejectedTitle}</p>
            <p className="mt-1 text-red-100">
              {t.kycReasonLabel}:{" "}
              <strong>{existingKyc.rejection_reason || "—"}</strong>
            </p>
          </div>
        </div>
      )}

      {!isOptionalOnly && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
              {t.kycSec1Title}
            </h3>
            <span className="text-[10px] font-semibold text-slate-400">
              {t.kycAllRequired} (*)
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-slate-300">
                {t.kycFullName} *
              </span>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t.kycFullName}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-slate-300">
                {t.kycFatherName} *
              </span>
              <input
                type="text"
                required
                value={fatherName}
                onChange={(e) => setFatherName(e.target.value)}
                placeholder={t.kycFatherName}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-slate-300">
              {t.kycDob} *
            </span>
            <input
              type="date"
              required
              value={dob}
              onChange={(e) => setDob(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
            />
          </label>

          <DocUploadField
            docKey="aadhaar"
            label={t.kycAadhaar}
            requiredBadge="COMPULSORY"
            placeholder="123456789012"
            numberValue={aadhaarNumber}
            onNumberChange={(v) => setAadhaarNumber(v.replace(/[^\d\s]/g, ""))}
            existingPath={existingKyc?.aadhaar_doc_path}
            selectedResult={files.aadhaar}
            compressing={compressingKey === "aadhaar"}
            t={t}
            onFilePick={handleFilePick}
            onClearFile={handleClearFile}
          />

          <DocUploadField
            docKey="pan"
            label={t.kycPan}
            requiredBadge="COMPULSORY"
            placeholder="ABCDE1234F"
            numberValue={panNumber}
            onNumberChange={(v) => setPanNumber(v.toUpperCase().slice(0, 10))}
            existingPath={existingKyc?.pan_doc_path}
            selectedResult={files.pan}
            compressing={compressingKey === "pan"}
            t={t}
            onFilePick={handleFilePick}
            onClearFile={handleClearFile}
          />

          <DocUploadField
            docKey="rc"
            label={t.kycRc}
            requiredBadge="COMPULSORY"
            placeholder="DL01AB1234"
            numberValue={rcNumber}
            onNumberChange={(v) => setRcNumber(v.toUpperCase())}
            existingPath={existingKyc?.rc_doc_path}
            selectedResult={files.rc}
            compressing={compressingKey === "rc"}
            t={t}
            onFilePick={handleFilePick}
            onClearFile={handleClearFile}
          />
        </div>
      )}

      <div className="space-y-3 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
            <Clock className="h-3.5 w-3.5" />
            {isOptionalOnly ? t.kycBadgeOpt : t.kycSec2Title}
          </h3>
          <span className="text-[10px] text-slate-400">{t.kycCanSkip}</span>
        </div>

        <DocUploadField
          docKey="dl"
          label={t.kycDl}
          requiredBadge="OPTIONAL"
          placeholder={t.kycDl}
          numberValue={dlNumber}
          onNumberChange={(v) => setDlNumber(v.toUpperCase())}
          existingPath={existingKyc?.dl_doc_path}
          selectedResult={files.dl}
          compressing={compressingKey === "dl"}
          t={t}
          onFilePick={handleFilePick}
          onClearFile={handleClearFile}
        />

        <DocUploadField
          docKey="insurance"
          label={t.kycInsurance}
          requiredBadge="OPTIONAL"
          placeholder={t.kycInsurance}
          numberValue={insuranceNumber}
          onNumberChange={(v) => setInsuranceNumber(v.toUpperCase())}
          existingPath={existingKyc?.insurance_doc_path}
          selectedResult={files.insurance}
          compressing={compressingKey === "insurance"}
          t={t}
          onFilePick={handleFilePick}
          onClearFile={handleClearFile}
        />

        <DocUploadField
          docKey="puc"
          label={t.kycPuc}
          requiredBadge="OPTIONAL"
          placeholder={t.kycPuc}
          numberValue={pucNumber}
          onNumberChange={(v) => setPucNumber(v.toUpperCase())}
          existingPath={existingKyc?.puc_doc_path}
          selectedResult={files.puc}
          compressing={compressingKey === "puc"}
          t={t}
          onFilePick={handleFilePick}
          onClearFile={handleClearFile}
        />
      </div>

      {statusMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
          {statusMsg}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}

      <div className="flex gap-2">
        {onCancel && (
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-xs font-bold text-slate-300 hover:text-white"
          >
            {t.cancel}
          </button>
        )}
        <button
          type="submit"
          disabled={submitting || compressingKey !== null}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3.5 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-60"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {isOptionalOnly
            ? t.kycSavePendingBtn
            : existingKyc?.kyc_status === "rejected"
              ? t.kycResubmitBtn
              : t.kycSubmitBtn}
        </button>
      </div>
    </form>
  );
}
