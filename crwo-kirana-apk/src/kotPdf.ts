export interface KotBillData {
  shopName: string;
  shopPhone?: string | null;
  shopAddress?: string | null;
  gstin?: string | null;
  orderCode: string;
  dateTime: string;
  items: Array<{ name: string; qty: number; price: number }>;
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
  paymentMode: string;
  cookingNote?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  dropAddress?: string | null;
  pickupOtp?: string | null;
}

function buildPdfFromJpeg(jpegBytes: Uint8Array, imgW: number, imgH: number): Blob {
  // Thermal-friendly PDF page scaled neatly to content height
  const pageW = 360;
  const margin = 16;
  const drawW = pageW - margin * 2;
  const drawH = Math.round((imgH / imgW) * drawW);
  const pageH = drawH + margin * 2;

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
  pushStr(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`);

  startObj(4);
  pushStr(`<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
  pushBytes(jpegBytes);
  pushStr("\nendstream\nendobj\n");

  const content = `q\n${drawW} 0 0 ${drawH} ${margin} ${margin} cm\n/Im0 Do\nQ\n`;
  startObj(5);
  pushStr(`<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);

  const xrefPos = byteLen;
  pushStr("xref\n0 6\n0000000000 65535 f \n");
  for (let i = 1; i <= 5; i++) {
    pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let cur = words[0];
  for (let i = 1; i < words.length; i++) {
    const next = `${cur} ${words[i]}`;
    if (ctx.measureText(next).width <= maxW) cur = next;
    else {
      lines.push(cur);
      cur = words[i];
    }
  }
  lines.push(cur);
  return lines;
}

export async function generateKotPdfBlob(data: KotBillData): Promise<{ pdfBlob: Blob; filename: string }> {
  const W = 720;
  const pad = 42;
  const innerW = W - pad * 2;

  // Measure height dynamically
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = "600 22px monospace";
  const addrLines = data.shopAddress ? wrapLines(probe, data.shopAddress, innerW) : [];
  const dropLines = data.dropAddress ? wrapLines(probe, `Drop: ${data.dropAddress}`, innerW) : [];
  const noteLines = data.cookingNote ? wrapLines(probe, `NOTE: ${data.cookingNote}`, innerW - 24) : [];
  const itemsH = Math.max(1, data.items.length) * 40;
  const H = 430 + addrLines.length * 28 + itemsH + (noteLines.length > 0 ? noteLines.length * 30 + 36 : 0) + dropLines.length * 28 + 150;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  // White thermal receipt background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 4;
  ctx.strokeRect(12, 12, W - 24, H - 24);

  const dashLine = (y: number) => {
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = "#64748b";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(W - pad, y);
    ctx.stroke();
    ctx.restore();
  };

  let y = 72;
  ctx.fillStyle = "#0f172a";
  ctx.textAlign = "center";
  ctx.font = "900 34px system-ui, sans-serif";
  ctx.fillText(String(data.shopName || "CRWO KIRANA").toUpperCase(), W / 2, y);
  y += 32;

  ctx.font = "600 20px monospace";
  ctx.fillStyle = "#334155";
  for (const ln of addrLines) {
    ctx.fillText(ln, W / 2, y);
    y += 26;
  }
  if (data.shopPhone) {
    ctx.fillText(`Ph: ${data.shopPhone}`, W / 2, y);
    y += 26;
  }
  if (data.gstin) {
    ctx.fillText(`GSTIN: ${data.gstin}`, W / 2, y);
    y += 26;
  }

  y += 10;
  ctx.fillStyle = "#0f172a";
  ctx.font = "900 24px monospace";
  ctx.fillText(`KOT / BILL  •  ${data.orderCode}`, W / 2, y);
  y += 28;
  ctx.font = "600 19px monospace";
  ctx.fillStyle = "#475569";
  ctx.fillText(data.dateTime, W / 2, y);
  y += 24;

  dashLine(y);
  y += 36;

  // Items header
  ctx.textAlign = "left";
  ctx.fillStyle = "#0f172a";
  ctx.font = "800 21px monospace";
  ctx.fillText("ITEM", pad, y);
  ctx.textAlign = "right";
  ctx.fillText("AMT", W - pad, y);
  y += 16;
  dashLine(y);
  y += 34;

  ctx.font = "600 22px monospace";
  for (const it of data.items) {
    const qty = Number(it.qty || 1);
    const amt = Math.round(Number(it.price || 0) * qty);
    ctx.textAlign = "left";
    ctx.fillStyle = "#0f172a";
    let label = `${qty}x ${String(it.name || "Item")}`;
    while (label.length > 5 && ctx.measureText(label).width > innerW - 130) {
      label = label.slice(0, -1);
    }
    ctx.fillText(label, pad, y);
    ctx.textAlign = "right";
    ctx.fillText(`Rs.${amt}`, W - pad, y);
    y += 38;
  }

  y += 4;
  dashLine(y);
  y += 36;

  // Totals
  ctx.font = "600 22px monospace";
  ctx.textAlign = "left";
  ctx.fillStyle = "#334155";
  ctx.fillText("Subtotal", pad, y);
  ctx.textAlign = "right";
  ctx.fillText(`Rs.${data.subtotal}`, W - pad, y);
  y += 32;

  ctx.textAlign = "left";
  ctx.fillText(data.gstAmount > 0 ? "GST (5%)" : "GST (0%)", pad, y);
  ctx.textAlign = "right";
  ctx.fillText(`Rs.${data.gstAmount}`, W - pad, y);
  y += 32;

  ctx.textAlign = "left";
  ctx.fillStyle = "#047857";
  ctx.fillText("Delivery Charge", pad, y);
  ctx.textAlign = "right";
  ctx.fillText("FREE", W - pad, y);
  y += 22;

  dashLine(y);
  y += 42;

  ctx.fillStyle = "#0f172a";
  ctx.font = "900 28px monospace";
  ctx.textAlign = "left";
  ctx.fillText(`TOTAL (${data.paymentMode === "online_paid" ? "PAID" : "COD"})`, pad, y);
  ctx.textAlign = "right";
  ctx.fillText(`Rs.${data.totalAmount}`, W - pad, y);
  y += 38;

  if (noteLines.length > 0) {
    ctx.fillStyle = "#fef3c7";
    ctx.fillRect(pad, y - 24, innerW, noteLines.length * 30 + 22);
    ctx.strokeStyle = "#dc2626";
    ctx.lineWidth = 2;
    ctx.strokeRect(pad, y - 24, innerW, noteLines.length * 30 + 22);
    ctx.fillStyle = "#78350f";
    ctx.font = "700 20px monospace";
    ctx.textAlign = "left";
    for (const ln of noteLines) {
      ctx.fillText(ln, pad + 12, y);
      y += 28;
    }
    y += 22;
  }

  dashLine(y);
  y += 34;

  ctx.textAlign = "left";
  ctx.fillStyle = "#0f172a";
  ctx.font = "700 20px monospace";
  ctx.fillText(`Customer: ${data.customerName || "Guest"}${data.customerPhone ? " (" + data.customerPhone + ")" : ""}`, pad, y);
  y += 28;
  ctx.font = "600 19px monospace";
  ctx.fillStyle = "#334155";
  for (const ln of dropLines) {
    ctx.fillText(ln, pad, y);
    y += 26;
  }
  ctx.fillStyle = "#0f172a";
  ctx.font = "800 22px monospace";
  ctx.fillText(`Pickup OTP: ${data.pickupOtp || "----"}`, pad, y + 6);
  y += 46;

  dashLine(y);
  y += 34;
  ctx.textAlign = "center";
  ctx.font = "700 19px system-ui, sans-serif";
  ctx.fillStyle = "#475569";
  ctx.fillText("Thank you for ordering with CRWO Kirana!", W / 2, y);

  const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
  const b64 = dataUrl.split(",")[1];
  const binStr = atob(b64);
  const jpegBytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) jpegBytes[i] = binStr.charCodeAt(i);

  const safeCode = String(data.orderCode || "ORDER").replace(/[^a-zA-Z0-9_-]/g, "");
  return {
    pdfBlob: buildPdfFromJpeg(jpegBytes, canvas.width, canvas.height),
    filename: `CRWO-Bill-${safeCode}.pdf`,
  };
}
