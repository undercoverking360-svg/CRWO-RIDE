import type { LangCode } from "./i18n";

export interface SiteAnnouncement {
  id: string;
  ticker_message: string | null;
  ticker_i18n?: Partial<Record<LangCode, string>>;
  updated_at?: string;
}

export const DEFAULT_WELCOME_TICKER: Record<LangCode, string> = {
  en: "Welcome to CRWO! Thank you for joining India's 0% Commission Ride With Owners community — 100% fair fares directly via Cash or UPI.",
  hi: "CRWO में आपका हार्दिक स्वागत है! भारत के 0% कमीशन सवारी परिवार से जुड़ने के लिए धन्यवाद — 100% किराया सीधे नकद या यूपीआई द्वारा।",
  or: "CRWO ରେ ଆପଣଙ୍କୁ ହାର୍ଦ୍ଦିକ ସ୍ୱାଗତ! ଭାରତର 0% କମିଶନ ଯାତ୍ରା ପରିବାରରେ ଯୋଗ ଦେଇଥିବାରୁ ଧନ୍ୟବାଦ — 100% ଭଡ଼ା ସିଧା ନଗଦ ବା ୟୁପିଆଇରେ।",
  bn: "CRWO-তে আপনাকে আন্তরিক স্বাগতম! ভারতের 0% কমিশন যাত্রা পরিবারে যোগ দেওয়ার জন্য ধন্যবাদ — 100% ভাড়া সরাসরি নগদ বা ইউপিআই-তে।",
  gu: "CRWO માં આપનું હાર્દિક સ્વાગત છે! ભારતના 0% કમિશન સવારી પરિવારમાં જોડાવા બદલ આભાર — 100% ભાડું સીધું રોકડ અથવા યુપીઆઈથી.",
  ta: "CRWO-விற்கு அன்புடன் வரவேற்கிறோம்! இந்தியாவின் 0% கமிஷன் பயணக் குடும்பத்தில் இணைந்தமைக்கு நன்றி — 100% கட்டணம் நேரடியாக உரிமையாளருக்கே.",
  te: "CRWO కి హృదయపూర్వక స్వాగతం! భారతదేశపు 0% కమీషన్ ప్రయాణ కుటుంబంలో చేరినందుకు ధన్యవాదాలు — 100% ఛార్జీ నేరుగా యజమానికే.",
  mr: "CRWO मध्ये आपले मनःपूर्वक स्वागत आहे! भारताच्या 0% कमिशन प्रवास परिवारात सामील झाल्याबद्दल धन्यवाद — 100% भाडे थेट रोख किंवा यूपीआयने.",
};

export function resolveTickerMessage(
  lang: LangCode,
  setting: SiteAnnouncement | null
): { text: string; isCustom: boolean } {
  if (setting) {
    const langSpecific = setting.ticker_i18n?.[lang]?.trim();
    if (langSpecific) {
      return { text: langSpecific, isCustom: true };
    }
    const globalMsg = setting.ticker_message?.trim();
    if (globalMsg) {
      return { text: globalMsg, isCustom: true };
    }
  }
  return {
    text: DEFAULT_WELCOME_TICKER[lang] ?? DEFAULT_WELCOME_TICKER.en,
    isCustom: false,
  };
}
