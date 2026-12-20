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
  extractKycFieldsFromImage,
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

type KycSlotKey = `${KycDocKey}_front` | `${KycDocKey}_back`;

interface DocUploadFieldProps {
  docKey: KycDocKey;
  label: string;
  requiredBadge: "COMPULSORY" | "OPTIONAL";
  placeholder: string;
  hideNumber?: boolean;
  numberValue: string;
  onNumberChange: (val: string) => void;
  existingPath?: string | null;
  frontResult?: CompressedUploadResult | null;
  backResult?: CompressedUploadResult | null;
  compressingSlot: KycSlotKey | null;
  t: Translations;
  onFilePick: (slot: KycSlotKey, e: ChangeEvent<HTMLInputElement>) => void;
  onClearFile: (slot: KycSlotKey) => void;
}

function DocUploadField({
  docKey,
  label,
  requiredBadge,
  placeholder,
  hideNumber = false,
  numberValue,
  onNumberChange,
  existingPath,
  frontResult,
  backResult,
  compressingSlot,
  t,
  onFilePick,
  onClearFile,
}: DocUploadFieldProps) {
  const isCompulsory = requiredBadge === "COMPULSORY";
  const [existingFront, existingBack] = (existingPath || "").split("|");

  const renderSlot = (side: "front" | "back", title: string, res?: CompressedUploadResult | null, ex?: string) => {
    const slot: KycSlotKey = `${docKey}_${side}`;
    const isComp = compressingSlot === slot;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] font-semibold text-slate-200 transition hover:border-emerald-500/50 hover:text-emerald-300">
          {isComp ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
          ) : (
            <Upload className="h-3.5 w-3.5 text-emerald-400" />
          )}
          <span>{isComp ? t.kycCompressing : res || ex ? `${title} ✓` : title}</span>
          <input
            type="file"
            accept="image/*,application/pdf"
            className="hidden"
            disabled={isComp}
            onChange={(e) => onFilePick(slot, e)}
          />
        </label>
        {res ? (
          <div className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/10 px-2 py-1 text-[10px] font-medium text-emerald-300">
            <FileCheck2 className="h-3 w-3 shrink-0" />
            <span>{formatBytes(res.compressedBytes)}</span>
            <button
              type="button"
              onClick={() => onClearFile(slot)}
              className="text-slate-400 hover:text-red-300"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ) : ex ? (
          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-300">
            <CheckCircle2 className="h-3 w-3" /> Saved
          </span>
        ) : null}
      </div>
    );
  };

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

      {!hideNumber && (
        <input
          type="text"
          value={numberValue}
          onChange={(e) => onNumberChange(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs uppercase text-white placeholder:normal-case placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
        />
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        {renderSlot("front", "Front Photo", frontResult, existingFront)}
        {renderSlot("back", "Back Photo", backResult, existingBack)}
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
  const [rcNumber] = useState(
    existingKyc?.rc_number || profile.vehicle_number || "RC-UPLOADED"
  );

  const [dlNumber, setDlNumber] = useState(existingKyc?.dl_number || "");
  const [insuranceNumber, setInsuranceNumber] = useState(
    existingKyc?.insurance_number || ""
  );
  const [pucNumber, setPucNumber] = useState(existingKyc?.puc_number || "");

  const [files, setFiles] = useState<
    Partial<Record<KycSlotKey, CompressedUploadResult>>
  >({});
  const [compressingKey, setCompressingKey] = useState<KycSlotKey | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleFilePick(
    key: KycSlotKey,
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
      const result = await compressKycImage(picked, 800, 0.45);
      setFiles((prev) => ({ ...prev, [key]: result }));
      const docKey = key.replace(/_(front|back)$/, "") as KycDocKey;
      if (key.endsWith("_front") && picked.type.startsWith("image/")) {
        void extractKycFieldsFromImage(picked, docKey).then((det) => {
          if (det.aadhaar && !aadhaarNumber) setAadhaarNumber(det.aadhaar);
          if (det.pan && !panNumber) setPanNumber(det.pan);
          if (det.dob && !dob) setDob(det.dob);
          if (det.dl && !dlNumber) setDlNumber(det.dl);
          if (det.aadhaar || det.pan || det.dob || det.dl) {
            setStatusMsg("✨ Photo se details auto-detect hokar fill ho gayi!");
          }
        });
      }
    } catch {
      setError("Image compress karne mein error aaya. Dusri photo try karein.");
    } finally {
      setCompressingKey(null);
    }
  }

  function handleClearFile(key: KycSlotKey) {
    setFiles((prev) => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  }

  async function uploadPair(
    docKey: KycDocKey,
    existing?: string | null
  ): Promise<string | null> {
    const f = files[`${docKey}_front`];
    const b = files[`${docKey}_back`];
    const [exF, exB] = (existing || "").split("|");
    if (!f && !b) return existing ?? null;
    const fPath = f ? await uploadKycDocument(profile.id, docKey, f.file) : exF || "";
    const bPath = b ? await uploadKycDocument(profile.id, docKey, b.file) : exB || "";
    return [fPath, bPath].filter(Boolean).join("|") || null;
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

        const hasDl = Boolean(files.dl_front || files.dl_back);
        const hasIns = Boolean(files.insurance_front || files.insurance_back);
        const hasPuc = Boolean(files.puc_front || files.puc_back);

        const hasAnyUpdate =
          hasDl ||
          hasIns ||
          hasPuc ||
          dlNumber.trim() !== (existingKyc.dl_number || "") ||
          insuranceNumber.trim() !== (existingKyc.insurance_number || "") ||
          pucNumber.trim() !== (existingKyc.puc_number || "");

        if (!hasAnyUpdate) {
          throw new Error("Kripya kam se kam ek document update karein.");
        }

        setSubmitting(true);
        setStatusMsg("Documents securely upload ho rahe hain...");

        const dlPath = await uploadPair("dl", existingKyc.dl_doc_path);
        const insurancePath = await uploadPair("insurance", existingKyc.insurance_doc_path);
        const pucPath = await uploadPair("puc", existingKyc.puc_doc_path);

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
      if (!files.aadhaar_front && !existingKyc?.aadhaar_doc_path) {
        throw new Error("Aadhaar Card Front photo upload karna COMPULSORY hai.");
      }

      const cleanPan = panNumber.trim().toUpperCase();
      if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(cleanPan)) {
        throw new Error("PAN Number valid format mein dein (e.g. ABCDE1234F).");
      }
      if (!files.pan_front && !existingKyc?.pan_doc_path) {
        throw new Error("PAN Card Front photo upload karna COMPULSORY hai.");
      }

      const cleanRc =
        rcNumber.trim().toUpperCase() ||
        profile.vehicle_number?.toUpperCase() ||
        "RC-UPLOADED";
      if (!files.rc_front && !existingKyc?.rc_doc_path) {
        throw new Error("Vehicle RC Front photo upload karna COMPULSORY hai.");
      }

      setSubmitting(true);
      setStatusMsg("Compressed documents upload ho rahe hain...");

      const aadhaarPath = (await uploadPair("aadhaar", existingKyc?.aadhaar_doc_path))!;
      const panPath = (await uploadPair("pan", existingKyc?.pan_doc_path))!;
      const rcPath = (await uploadPair("rc", existingKyc?.rc_doc_path))!;
      const dlPath = await uploadPair("dl", existingKyc?.dl_doc_path);
      const insurancePath = await uploadPair("insurance", existingKyc?.insurance_doc_path);
      const pucPath = await uploadPair("puc", existingKyc?.puc_doc_path);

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
            frontResult={files.aadhaar_front}
            backResult={files.aadhaar_back}
            compressingSlot={compressingKey}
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
            frontResult={files.pan_front}
            backResult={files.pan_back}
            compressingSlot={compressingKey}
            t={t}
            onFilePick={handleFilePick}
            onClearFile={handleClearFile}
          />

          <DocUploadField
            docKey="rc"
            label={t.kycRc}
            requiredBadge="COMPULSORY"
            placeholder="RC"
            hideNumber
            numberValue={rcNumber}
            onNumberChange={() => {}}
            existingPath={existingKyc?.rc_doc_path}
            frontResult={files.rc_front}
            backResult={files.rc_back}
            compressingSlot={compressingKey}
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
          frontResult={files.dl_front}
          backResult={files.dl_back}
          compressingSlot={compressingKey}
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
          frontResult={files.insurance_front}
          backResult={files.insurance_back}
          compressingSlot={compressingKey}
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
          frontResult={files.puc_front}
          backResult={files.puc_back}
          compressingSlot={compressingKey}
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
