import { supabase, type RiderKyc } from "./supabase";

export type KycDocKey =
  | "aadhaar"
  | "pan"
  | "rc"
  | "dl"
  | "insurance"
  | "puc";

export interface CompressedUploadResult {
  file: File;
  originalBytes: number;
  compressedBytes: number;
  wasCompressed: boolean;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function formatIndianDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * In-browser image compression via HTML <canvas>
 * Max width 1200px, JPEG quality 0.72.
 * Non-image files (e.g. PDF) are returned untouched.
 */
export async function compressKycImage(
  file: File,
  maxWidth = 1200,
  quality = 0.72
): Promise<CompressedUploadResult> {
  const originalBytes = file.size;

  if (!file.type.startsWith("image/") || typeof window === "undefined") {
    return {
      file,
      originalBytes,
      compressedBytes: originalBytes,
      wasCompressed: false,
    };
  }

  return new Promise<CompressedUploadResult>((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        const naturalW = img.naturalWidth || img.width;
        const naturalH = img.naturalHeight || img.height;
        if (!naturalW || !naturalH) {
          URL.revokeObjectURL(objectUrl);
          resolve({
            file,
            originalBytes,
            compressedBytes: originalBytes,
            wasCompressed: false,
          });
          return;
        }

        const scale = naturalW > maxWidth ? maxWidth / naturalW : 1;
        const targetW = Math.round(naturalW * scale);
        const targetH = Math.round(naturalH * scale);

        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve({
            file,
            originalBytes,
            compressedBytes: originalBytes,
            wasCompressed: false,
          });
          return;
        }

        // Fill white background so transparent PNGs convert cleanly to JPEG
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (!blob) {
              resolve({
                file,
                originalBytes,
                compressedBytes: originalBytes,
                wasCompressed: false,
              });
              return;
            }
            const baseName = file.name.replace(/\.[^/.]+$/, "");
            const compressedFile = new File([blob], `${baseName}.jpg`, {
                type: "image/jpeg",
                lastModified: Date.now(),
              });

            resolve({
              file: compressedFile,
              originalBytes,
              compressedBytes: compressedFile.size,
              wasCompressed: true,
            });
          },
          "image/jpeg",
          quality
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve({
          file,
          originalBytes,
          compressedBytes: originalBytes,
          wasCompressed: false,
        });
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({
        file,
        originalBytes,
        compressedBytes: originalBytes,
        wasCompressed: false,
      });
    };

    img.src = objectUrl;
  });
}

/**
 * Upload compressed KYC document into private bucket `kyc-docs` under `<riderId>/`.
 */
export async function uploadKycDocument(
  riderId: string,
  docKey: KycDocKey,
  file: File
): Promise<string> {
  const isPdf = file.type === "application/pdf";
  const ext = isPdf ? "pdf" : "jpg";
  const contentType = isPdf ? "application/pdf" : "image/jpeg";
  const storagePath = `${riderId}/${docKey}_${Date.now()}.${ext}`;

  const { error } = await supabase.storage
    .from("kyc-docs")
    .upload(storagePath, file, {
      contentType,
      upsert: true,
    });

  if (error) {
    throw new Error(`${docKey.toUpperCase()} upload failed: ${error.message}`);
  }
  return storagePath;
}

/**
 * Create a temporary 60-second signed URL for secure document preview.
 */
export async function createKycSignedUrl(
  path: string,
  expiresInSeconds = 60
): Promise<string> {
  const { data, error } = await supabase.storage
    .from("kyc-docs")
    .createSignedUrl(path, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new Error(error?.message || "Signed URL generate nahi ho paya.");
  }
  return data.signedUrl;
}

export function getMissingOptionalDocs(kyc: RiderKyc | null): string[] {
  if (!kyc) return ["DL", "Insurance", "Pollution (PUC)"];
  const missing: string[] = [];
  if (!kyc.dl_number?.trim() || !kyc.dl_doc_path?.trim()) missing.push("DL");
  if (!kyc.insurance_number?.trim() || !kyc.insurance_doc_path?.trim())
    missing.push("Insurance");
  if (!kyc.puc_number?.trim() || !kyc.puc_doc_path?.trim())
    missing.push("Pollution (PUC)");
  return missing;
}

/**
 * Non-blocking sync to /api/sheet-sync (never throws or blocks UI flow).
 */
export function syncSheetNonBlocking(payload: Record<string, unknown>): void {
  try {
    void fetch("/api/sheet-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => {
      // Intentionally non-blocking
    });
  } catch {
    // Intentionally non-blocking
  }
}
