export interface IdCardData {
  crwoId: string;
  fullName: string;
  phone: string;
  address: string;
  pincode: string;
  dlNo: string;
  kycStatus: string;
  vehicle: string;
  isActive: boolean;
  avatarUrl?: string | null;
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  const s = String(text || "—");
  if (ctx.measureText(s).width <= maxW) return s;
  let out = s;
  while (out.length > 3 && ctx.measureText(out + "...").width > maxW) {
    out = out.slice(0, -1);
  }
  return out + "...";
}

function buildPdfFromJpeg(jpegBytes: Uint8Array, imgW: number, imgH: number): Blob {
  // Single-page A4 landscape/portrait centered card PDF (595 x 842 pt)
  const pageW = 595;
  const pageH = 842;
  const cardW = 500;
  const cardH = Math.round((imgH / imgW) * cardW);
  const cardX = Math.round((pageW - cardW) / 2);
  const cardY = Math.round((pageH - cardH) / 2);

  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLen = 0;

  const pushStr = (s: string) => {
    const b = enc.encode(s);
    chunks.push(b);
    byteLen += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLen += b.length;
  };
  const startObj = (n: number) => {
    offsets[n] = byteLen;
    pushStr(`${n} 0 obj\n`);
  };

  pushStr("%PDF-1.4\n");
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  startObj(1);
  pushStr("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  startObj(2);
  pushStr("<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  startObj(3);
  pushStr(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  startObj(4);
  pushStr(
    `<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr("\nendstream\nendobj\n");

  const content = `q\n${cardW} 0 0 ${cardH} ${cardX} ${cardY} cm\n/Im0 Do\nQ\n`;
  const contentBytes = enc.encode(content);
  startObj(5);
  pushStr(`<< /Length ${contentBytes.length} >>\nstream\n`);
  pushBytes(contentBytes);
  pushStr("\nendstream\nendobj\n");

  const xrefPos = byteLen;
  pushStr("xref\n0 6\n");
  pushStr("0000000000 65535 f \n");
  for (let i = 1; i <= 5; i++) {
    pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);

  const merged = new Uint8Array(byteLen);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.length;
  }
  return new Blob([merged], { type: "application/pdf" });
}

export async function renderIdCardCanvas(data: IdCardData): Promise<HTMLCanvasElement> {
  const W = 1000;
  const H = 1280;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, "#0f172a");
  grad.addColorStop(0.55, "#020617");
  grad.addColorStop(1, "#064e3b");
  roundRect(ctx, 0, 0, W, H, 48);
  ctx.fillStyle = grad;
  ctx.fill();

  // Border
  roundRect(ctx, 4, 4, W - 8, H - 8, 46);
  ctx.strokeStyle = "rgba(16,185,129,0.55)";
  ctx.lineWidth = 8;
  ctx.stroke();

  // Header photo / CR emblem
  const avatarImg = data.avatarUrl ? await loadImage(data.avatarUrl) : null;
  ctx.save();
  roundRect(ctx, 56, 56, 112, 112, 24);
  ctx.clip();
  if (avatarImg) {
    const s = Math.max(112 / avatarImg.width, 112 / avatarImg.height);
    const dw = avatarImg.width * s;
    const dh = avatarImg.height * s;
    ctx.drawImage(avatarImg, 56 + (112 - dw) / 2, 56 + (112 - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = "#10b981";
    ctx.fillRect(56, 56, 112, 112);
    ctx.fillStyle = "#020617";
    ctx.font = "900 44px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("CR", 112, 114);
  }
  ctx.restore();
  roundRect(ctx, 56, 56, 112, 112, 24);
  ctx.strokeStyle = "#34d399";
  ctx.lineWidth = 4;
  ctx.stroke();

  // Header title
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#34d399";
  ctx.font = "800 22px system-ui, sans-serif";
  ctx.fillText("CRWO OFFICIAL CAPTAIN", 196, 100);
  ctx.fillStyle = "#ffffff";
  ctx.font = "900 44px system-ui, sans-serif";
  ctx.fillText("ID CARD", 196, 150);

  // Active / Inactive pill
  const pillText = data.isActive ? "ACTIVE" : "BLOCKED";
  ctx.font = "800 22px system-ui, sans-serif";
  const pillW = Math.max(150, ctx.measureText(pillText).width + 52);
  roundRect(ctx, W - 56 - pillW, 82, pillW, 54, 27);
  ctx.fillStyle = data.isActive ? "rgba(16,185,129,0.18)" : "rgba(239,68,68,0.18)";
  ctx.fill();
  ctx.strokeStyle = data.isActive ? "rgba(16,185,129,0.6)" : "rgba(239,68,68,0.6)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = data.isActive ? "#6ee7b7" : "#fca5a5";
  ctx.textAlign = "center";
  ctx.fillText(pillText, W - 56 - pillW / 2, 117);

  // Header divider
  ctx.strokeStyle = "rgba(16,185,129,0.28)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(56, 206);
  ctx.lineTo(W - 56, 206);
  ctx.stroke();

  // CRWO ID NO banner
  roundRect(ctx, 56, 238, W - 112, 92, 24);
  ctx.fillStyle = "rgba(16,185,129,0.13)";
  ctx.fill();
  ctx.strokeStyle = "rgba(16,185,129,0.45)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.textAlign = "left";
  ctx.fillStyle = "#a7f3d0";
  ctx.font = "800 24px system-ui, sans-serif";
  ctx.fillText("CRWO ID NO", 90, 294);
  ctx.textAlign = "right";
  ctx.fillStyle = "#6ee7b7";
  ctx.font = "900 34px monospace";
  ctx.fillText(data.crwoId || "PENDING PIN", W - 90, 296);

  // Helper for info boxes
  const drawBox = (
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    value: string,
    valueColor = "#ffffff",
    mono = false
  ) => {
    roundRect(ctx, x, y, w, h, 20);
    ctx.fillStyle = "rgba(2,6,23,0.85)";
    ctx.fill();
    ctx.strokeStyle = "rgba(51,65,85,0.9)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = "left";
    ctx.fillStyle = "#94a3b8";
    ctx.font = "700 20px system-ui, sans-serif";
    ctx.fillText(label.toUpperCase(), x + 28, y + 46);
    ctx.fillStyle = valueColor;
    ctx.font = mono ? "800 28px monospace" : "800 28px system-ui, sans-serif";
    ctx.fillText(truncateText(ctx, value, w - 56), x + 28, y + 96);
  };

  const colW = (W - 112 - 28) / 2;
  drawBox(56, 370, colW, 134, "Name", data.fullName || "—");
  drawBox(56 + colW + 28, 370, colW, 134, "Phone No", data.phone || "—", "#ffffff", true);
  drawBox(56, 532, W - 112, 134, "Address", data.address || "Not set");
  drawBox(56, 694, colW, 134, "PIN Code", data.pincode || "—", "#ffffff", true);
  drawBox(56 + colW + 28, 694, colW, 134, "DL No", data.dlNo || "Pending", "#ffffff", true);
  drawBox(
    56,
    856,
    colW,
    134,
    "KYC Status",
    data.kycStatus,
    data.kycStatus === "VERIFIED" ? "#34d399" : "#fcd34d"
  );
  drawBox(56 + colW + 28, 856, colW, 134, "Vehicle", data.vehicle.toUpperCase());

  // Footer divider
  ctx.strokeStyle = "rgba(16,185,129,0.28)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(56, 1054);
  ctx.lineTo(W - 56, 1054);
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 22px system-ui, sans-serif";
  ctx.fillText("0% Commission • Ride With Owners", 56, 1128);
  ctx.fillStyle = "#64748b";
  ctx.font = "500 20px system-ui, sans-serif";
  ctx.fillText("Official digital credential issued by CRWO", 56, 1166);

  ctx.textAlign = "right";
  ctx.fillStyle = "#94a3b8";
  ctx.font = "italic 22px system-ui, sans-serif";
  ctx.fillText("Authorized & Verified", W - 56, 1124);
  ctx.fillStyle = "#34d399";
  ctx.font = "900 28px system-ui, sans-serif";
  ctx.fillText("Digitally Signed by CRWO", W - 56, 1168);

  return canvas;
}

export async function generateIdCardPdfBlob(data: IdCardData): Promise<{
  pdfBlob: Blob;
  filename: string;
  previewDataUrl: string;
}> {
  const canvas = await renderIdCardCanvas(data);
  const previewDataUrl = canvas.toDataURL("image/jpeg", 0.92);
  const b64 = previewDataUrl.split(",")[1];
  const binStr = atob(b64);
  const jpegBytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    jpegBytes[i] = binStr.charCodeAt(i);
  }
  const pdfBlob = buildPdfFromJpeg(jpegBytes, canvas.width, canvas.height);
  const safeId = (data.crwoId || "CAPTAIN").replace(/[^a-zA-Z0-9_-]/g, "");
  return {
    pdfBlob,
    filename: `CRWO-ID-Card-${safeId}.pdf`,
    previewDataUrl,
  };
}
