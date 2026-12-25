export const CRWO_LANGS = [
  { code: "en", label: "English" },
  { code: "hi", label: "हिन्दी" },
  { code: "or", label: "ଓଡ଼ିଆ" },
  { code: "bn", label: "বাংলা" },
  { code: "gu", label: "ગુજરાતી" },
  { code: "ta", label: "தமிழ்" },
  { code: "te", label: "తెలుగు" },
  { code: "mr", label: "मराठी" },
] as const;

export type CrwoLangCode = (typeof CRWO_LANGS)[number]["code"];

const VALID_CODES = new Set<string>(CRWO_LANGS.map((l) => l.code));
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "PATH", "CIRCLE", "RECT", "LINE", "IFRAME", "CODE"]);
const TARGET_SCRIPT_RE: Record<string, RegExp> = {
  hi: /[\u0900-\u097F]/,
  mr: /[\u0900-\u097F]/,
  or: /[\u0B00-\u0B7F]/,
  bn: /[\u0980-\u09FF]/,
  gu: /[\u0A80-\u0AFF]/,
  ta: /[\u0B80-\u0BFF]/,
  te: /[\u0C00-\u0C7F]/,
};

let currentLang: string = (() => {
  try {
    const saved = localStorage.getItem("crwo_lang") || "en";
    return VALID_CODES.has(saved) ? saved : "en";
  } catch {
    return "en";
  }
})();

const memCache: Record<string, Record<string, string>> = {};
const origTextMap = new WeakMap<Node, string>();
const inFlight = new Set<string>();
let observer: MutationObserver | null = null;
let debounceTimer: number | null = null;
let isApplying = false;

function loadCache(lang: string): Record<string, string> {
  if (memCache[lang]) return memCache[lang];
  try {
    const raw = localStorage.getItem("crwo_tr_v1_" + lang);
    memCache[lang] = raw ? JSON.parse(raw) : {};
  } catch {
    memCache[lang] = {};
  }
  return memCache[lang];
}

function saveCache(lang: string) {
  try {
    const c = memCache[lang];
    if (!c) return;
    const keys = Object.keys(c);
    if (keys.length > 1500) {
      keys.slice(0, keys.length - 1200).forEach((k) => delete c[k]);
    }
    localStorage.setItem("crwo_tr_v1_" + lang, JSON.stringify(c));
  } catch {}
}

function shouldSkipText(raw: string, lang: string): boolean {
  const s = raw.trim();
  if (!s || s.length < 2) return true;
  if (!/[A-Za-z\u0900-\u0DFF]/.test(s)) return true;
  // Keep URLs, emails/UPI IDs, order IDs, vehicle plates, phone numbers, pure amounts/dates untouched
  if (/^(https?:\/\/|www\.|[\w.+-]+@[\w.-]+$)/i.test(s)) return true;
  if (/^(CRWO|CF|ORD)[A-Z0-9-]{4,}$/i.test(s)) return true;
  if (/^[A-Z]{2}\d{2}[A-Z]{1,3}\d{4}$/i.test(s)) return true;
  if (/^[+₹Rs.,:\s0-9\-–—/%()•·|x×]+$/i.test(s)) return true;
  if (/^\d{1,2}\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[,\s\d:ampAMP-]+$/.test(s)) return true;
  const re = TARGET_SCRIPT_RE[lang];
  // If string already has target script and no remaining ASCII letters (words), skip API call
  if (re && re.test(s) && !/[A-Za-z]{2,}/.test(s)) return true;
  return false;
}

function preserveWhitespace(orig: string, translated: string): string {
  const lead = (orig.match(/^\s*/) || [""])[0];
  const trail = (orig.match(/\s*$/) || [""])[0];
  return lead + translated.trim() + trail;
}

function collectNodes(root: HTMLElement): { textNodes: Text[]; attrs: Array<{ el: HTMLElement; attr: string; orig: string }> } {
  const textNodes: Text[] = [];
  const attrs: Array<{ el: HTMLElement; attr: string; orig: string }> = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (SKIP_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
      if (parent.closest("[data-no-translate], #sel-lang, svg")) return NodeFilter.FILTER_REJECT;
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let n: Node | null;
  while ((n = walker.nextNode())) {
    textNodes.push(n as Text);
  }
  root.querySelectorAll<HTMLElement>("input[placeholder], textarea[placeholder], [title], [aria-label]").forEach((el) => {
    if (el.closest("[data-no-translate], #sel-lang")) return;
    for (const attr of ["placeholder", "title", "aria-label"]) {
      const val = el.getAttribute(attr);
      if (!val || !val.trim()) continue;
      const origAttr = "data-crwo-orig-" + attr;
      const stored = el.getAttribute(origAttr);
      if (!stored) el.setAttribute(origAttr, val);
      attrs.push({ el, attr, orig: stored || val });
    }
  });
  return { textNodes, attrs };
}

async function fetchBatch(texts: string[], lang: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (texts.length === 0) return out;
  const joined = texts.join("\n");
  try {
    const url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=" + encodeURIComponent(lang) + "&dt=t&q=" + encodeURIComponent(joined);
    const res = await fetch(url);
    if (!res.ok) return out;
    const data = await res.json();
    const full = Array.isArray(data?.[0]) ? data[0].map((seg: any) => String(seg?.[0] ?? "")).join("") : "";
    const lines = full.split("\n");
    if (lines.length === texts.length) {
      texts.forEach((src, i) => {
        const tr = (lines[i] || "").trim();
        if (tr) out[src] = tr;
      });
      return out;
    }
  } catch {}
  // Safe single-item fallback if batch newline count mismatched
  await Promise.all(
    texts.map(async (src) => {
      try {
        const url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=" + encodeURIComponent(lang) + "&dt=t&q=" + encodeURIComponent(src);
        const res = await fetch(url);
        if (!res.ok) return;
        const data = await res.json();
        const tr = (Array.isArray(data?.[0]) ? data[0].map((seg: any) => String(seg?.[0] ?? "")).join("") : "").trim();
        if (tr) out[src] = tr;
      } catch {}
    })
  );
  return out;
}

export function getCrwoLanguage(): string {
  return currentLang;
}

export function setCrwoLanguage(lang: string) {
  const next = VALID_CODES.has(lang) ? lang : "en";
  currentLang = next;
  try {
    localStorage.setItem("crwo_lang", next);
  } catch {}
  document.documentElement.lang = next;
  if (next === "en") {
    restoreEnglish();
  } else {
    void translateDomNow(next);
  }
}

export function restoreEnglish() {
  if (!document.body) return;
  isApplying = true;
  try {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n: Node | null;
    while ((n = walker.nextNode())) {
      const orig = origTextMap.get(n);
      if (orig !== undefined && n.nodeValue !== orig) {
        n.nodeValue = orig;
      }
    }
    document.querySelectorAll<HTMLElement>("input[data-crwo-orig-placeholder], textarea[data-crwo-orig-placeholder], [data-crwo-orig-title], [data-crwo-orig-aria-label]").forEach((el) => {
      for (const attr of ["placeholder", "title", "aria-label"]) {
        const orig = el.getAttribute("data-crwo-orig-" + attr);
        if (orig !== null) el.setAttribute(attr, orig);
      }
    });
  } finally {
    isApplying = false;
  }
}

export async function translateDomNow(langOverride?: string) {
  const lang = langOverride || currentLang;
  if (!document.body || lang === "en" || !VALID_CODES.has(lang)) return;
  const cache = loadCache(lang);
  const { textNodes, attrs } = collectNodes(document.body);
  const missingSet = new Set<string>();

  isApplying = true;
  try {
    for (const node of textNodes) {
      const cur = node.nodeValue || "";
      let orig = origTextMap.get(node);
      if (orig === undefined) {
        orig = cur;
        origTextMap.set(node, orig);
      }
      const key = orig.trim();
      if (shouldSkipText(key, lang)) continue;
      if (cache[key]) {
        const nextVal = preserveWhitespace(orig, cache[key]);
        if (node.nodeValue !== nextVal) node.nodeValue = nextVal;
      } else if (!inFlight.has(lang + "::" + key)) {
        missingSet.add(key);
      }
    }
    for (const a of attrs) {
      const key = a.orig.trim();
      if (shouldSkipText(key, lang)) continue;
      if (cache[key]) {
        if (a.el.getAttribute(a.attr) !== cache[key]) a.el.setAttribute(a.attr, cache[key]);
      } else if (!inFlight.has(lang + "::" + key)) {
        missingSet.add(key);
      }
    }
  } finally {
    isApplying = false;
  }

  const missing = Array.from(missingSet);
  if (missing.length === 0) return;

  // Batch into compact chunks (<=12 strings, <=850 chars)
  const batches: string[][] = [];
  let curBatch: string[] = [];
  let curLen = 0;
  for (const s of missing) {
    if (curBatch.length >= 12 || (curLen + s.length > 850 && curBatch.length > 0)) {
      batches.push(curBatch);
      curBatch = [];
      curLen = 0;
    }
    inFlight.add(lang + "::" + s);
    curBatch.push(s);
    curLen += s.length + 1;
  }
  if (curBatch.length > 0) batches.push(curBatch);

  let updated = false;
  // Concurrency cap = 3 so mobile data stays snappy
  for (let i = 0; i < batches.length; i += 3) {
    if (currentLang !== lang) break;
    const slice = batches.slice(i, i + 3);
    const results = await Promise.all(slice.map((b) => fetchBatch(b, lang)));
    for (const b of slice) {
      for (const s of b) inFlight.delete(lang + "::" + s);
    }
    for (const resMap of results) {
      for (const [k, v] of Object.entries(resMap)) {
        cache[k] = v;
        updated = true;
      }
    }
  }
  if (updated) {
    saveCache(lang);
    if (currentLang === lang) {
      // Re-apply freshly cached strings without looping
      isApplying = true;
      try {
        const fresh = collectNodes(document.body);
        for (const node of fresh.textNodes) {
          const orig = origTextMap.get(node) ?? (node.nodeValue || "");
          if (!origTextMap.has(node)) origTextMap.set(node, orig);
          const key = orig.trim();
          if (cache[key]) {
            const nextVal = preserveWhitespace(orig, cache[key]);
            if (node.nodeValue !== nextVal) node.nodeValue = nextVal;
          }
        }
        for (const a of fresh.attrs) {
          const key = a.orig.trim();
          if (cache[key] && a.el.getAttribute(a.attr) !== cache[key]) {
            a.el.setAttribute(a.attr, cache[key]);
          }
        }
      } finally {
        isApplying = false;
      }
    }
  }
}

export function scheduleCrwoTranslate() {
  if (currentLang === "en") return;
  if (debounceTimer !== null) window.clearTimeout(debounceTimer);
  debounceTimer = window.setTimeout(() => {
    debounceTimer = null;
    void translateDomNow(currentLang);
  }, 90);
}

export function initCrwoAutoTranslator() {
  document.documentElement.lang = currentLang;
  if (observer) return;
  if (!document.body) {
    window.addEventListener("DOMContentLoaded", () => initCrwoAutoTranslator(), { once: true });
    return;
  }
  observer = new MutationObserver(() => {
    if (isApplying || currentLang === "en") return;
    scheduleCrwoTranslate();
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  if (currentLang !== "en") scheduleCrwoTranslate();
}

export function renderCrwoLangSelectHtml(accentCls = "border-emerald-500/35 text-emerald-300"): string {
  return `<select id="sel-lang" data-no-translate="1" aria-label="Language" class="h-8 max-w-[78px] shrink-0 truncate rounded-xl border bg-slate-900 px-1.5 text-[10px] font-bold outline-none ${accentCls}">${CRWO_LANGS.map((l) => `<option value="${l.code}"${currentLang === l.code ? " selected" : ""}>${l.label}</option>`).join("")}</select>`;
}
