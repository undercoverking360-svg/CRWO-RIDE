import { en } from "./locales/en";
import { hi } from "./locales/hi";
import { or, bn, gu } from "./locales/or_bn_gu";
import { ta, te, mr } from "./locales/ta_te_mr";
import type { LangCode, Translations } from "./locales/types";
import type { VehicleType } from "./supabase";

export { LANGUAGES, type LangCode, type LanguageOption, type Translations } from "./locales/types";

export const TRANSLATIONS: Record<LangCode, Translations> = {
  en,
  hi,
  or,
  bn,
  gu,
  ta,
  te,
  mr,
};

export function getVehicleLabel(t: Translations, v: VehicleType): string {
  if (v === "bike") return t.bike;
  if (v === "auto") return t.auto;
  return t.cab;
}

export function getVehicleSub(t: Translations, v: VehicleType): string {
  if (v === "bike") return t.bikeSub;
  if (v === "auto") return t.autoSub;
  return t.cabSub;
}
