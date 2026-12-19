export type LangCode = "en" | "hi" | "or" | "bn" | "gu" | "ta" | "te" | "mr";

export interface LanguageOption {
  code: LangCode;
  nativeLabel: string;
  englishName: string;
}

export const LANGUAGES: LanguageOption[] = [
  { code: "en", nativeLabel: "English", englishName: "English" },
  { code: "hi", nativeLabel: "हिन्दी", englishName: "Hindi" },
  { code: "or", nativeLabel: "ଓଡ଼ିଆ", englishName: "Odia" },
  { code: "bn", nativeLabel: "বাংলা", englishName: "Bengali" },
  { code: "gu", nativeLabel: "ગુજરાતી", englishName: "Gujarati" },
  { code: "ta", nativeLabel: "தமிழ்", englishName: "Tamil" },
  { code: "te", nativeLabel: "తెలుగు", englishName: "Telugu" },
  { code: "mr", nativeLabel: "मराठी", englishName: "Marathi" },
];

export interface Translations {
  // Brand & Nav
  brandTagline: string;
  brandSubtitle: string;
  navRide: string;
  navCaptain: string;
  navAdmin: string;
  signOut: string;
  selectLanguage: string;

  // Common Vehicles
  bike: string;
  auto: string;
  cab: string;
  bikeSub: string;
  autoSub: string;
  cabSub: string;
  seatSingular: string;
  seatPlural: string;
  zeroComm: string;
  free: string;
  cancel: string;
  close: string;
  refresh: string;
  save: string;
  saved: string;
  loading: string;
  optional: string;
  compulsory: string;

  // Landing Page
  landingBadge: string;
  landingHeroLine1: string;
  landingHeroHighlight: string;
  landingHeroLine2: string;
  landingHeroDesc: string;
  landingBookCta: string;
  landingOwnerCta: string;
  landingStatComm: string;
  landingStatOwner: string;
  landingStatUpi: string;
  landingStatMap: string;
  landingPortalCustomerBadge: string;
  landingPortalCustomerTitle: string;
  landingPortalCustomerDesc: string;
  landingPortalCustomerCta: string;
  landingPortalOwnerBadge: string;
  landingPortalOwnerTitle: string;
  landingPortalOwnerDesc: string;
  landingPortalOwnerCta: string;
  landingPortalAdminBadge: string;
  landingPortalAdminTitle: string;
  landingPortalAdminDesc: string;
  landingPortalAdminCta: string;
  landingWhyTitle: string;
  landingFeat1Title: string;
  landingFeat1Desc: string;
  landingFeat2Title: string;
  landingFeat2Desc: string;
  landingFeat3Title: string;
  landingFeat3Desc: string;
  landingFeat4Title: string;
  landingFeat4Desc: string;
  landingFooter: string;
  firstYearBadge: string;
  bookRideShort: string;

  // Auth Panel
  authSignIn: string;
  authSignUp: string;
  authCustomer: string;
  authOwner: string;
  authFullName: string;
  authPhone: string;
  authEmail: string;
  authPassword: string;
  authVehicleTitle: string;
  authVehicleNo: string;
  authUpiId: string;
  authSubmitSignIn: string;
  authSubmitOwner: string;
  authSubmitCustomer: string;
  authAuthorizedOnly: string;
  authAdminTitle: string;
  authAdminSubtitle: string;
  authAdminFooter: string;
  authRideTitle: string;
  authRideSubtitle: string;
  authCaptainTitle: string;
  authCaptainSubtitle: string;
  authSupabaseMissing: string;

  // Chat
  chatTitle: string;
  chatEmpty: string;
  chatPlaceholder: string;

  // Customer Ride Page
  rideWhereTo: string;
  rideSubtitle: string;
  ridePickupLabel: string;
  rideEdit: string;
  rideRefreshGps: string;
  rideDetectingGps: string;
  ridePickupPlaceholder: string;
  rideSearchPickup: string;
  rideDropLabel: string;
  rideDropPlaceholder: string;
  rideMapLoading: string;
  rideCalcRoute: string;
  rideChooseVehicle: string;
  rideLiveRates: string;
  rideDirectPay: string;
  rideMinFare: string;
  rideBookBtn: string;
  ridePickLocationsBtn: string;
  rideStatusSearching: string;
  rideStatusAccepted: string;
  rideStatusArrived: string;
  rideStatusStarted: string;
  rideStatusCompleted: string;
  rideOtpTitle: string;
  rideOtpSub: string;
  rideOwnerLabel: string;
  rideFavorite: string;
  rideSaveOwner: string;
  rideCall: string;
  rideUpiCopied: string;
  rideDirectUpiPay: string;
  rideReceiptTitle: string;
  rideFareBreakdown: string;
  rideDistance: string;
  rideCompanyComm: string;
  rideOwnerEarned: string;
  ridePayDirect: string;
  rideBookNew: string;
  rideCancelRide: string;
  rideTimelineSearching: string;
  rideTimelineAccepted: string;
  rideTimelineArrived: string;
  rideTimelineStarted: string;
  rideTimelineCompleted: string;

  // Captain Portal & KYC
  capOnline: string;
  capGoOnline: string;
  capOfflineHint: string;
  capGpsSync: string;
  capTotalRides: string;
  capTotalEarned: string;
  capCommPaid: string;
  capIncomingRides: string;
  capZeroSurprise: string;
  capOfflineTitle: string;
  capOfflineDesc: string;
  capWaitingTitle: string;
  capWaitingDesc: string;
  capFullYours: string;
  capAcceptRide: string;
  capActive: string;
  capPickup: string;
  capDrop: string;
  capCustomer: string;
  capNavPickup: string;
  capNavDrop: string;
  capReachedPickup: string;
  capEnterOtp: string;
  capStartRide: string;
  capCompleteRide: string;
  capKycPendingTitle: string;
  capKycPendingDesc: string;
  capKycSubmittedOn: string;
  capKycCompUploaded: string;
  capKycOptPendingBanner: string;
  capKycUpdateDocsBtn: string;
  capAccountPausedTitle: string;
  capAccountPausedDesc: string;
  capOptionalNote: string;

  // KYC Form
  kycBadge: string;
  kycBadgeOpt: string;
  kycFormTitle: string;
  kycFormTitleOpt: string;
  kycFormSub: string;
  kycSec1Title: string;
  kycAllRequired: string;
  kycSec2Title: string;
  kycCanSkip: string;
  kycOptBadgeLabel: string;
  kycFullName: string;
  kycFatherName: string;
  kycDob: string;
  kycAadhaar: string;
  kycPan: string;
  kycRc: string;
  kycDl: string;
  kycInsurance: string;
  kycPuc: string;
  kycUploadPhoto: string;
  kycReplacePhoto: string;
  kycAlreadyUploaded: string;
  kycCompressing: string;
  kycUploadHint: string;
  kycRejectedTitle: string;
  kycReasonLabel: string;
  kycSubmitBtn: string;
  kycResubmitBtn: string;
  kycSavePendingBtn: string;

  // Admin Portal
  admTitle: string;
  admSubtitle: string;
  admAccessDenied: string;
  admSignedInAs: string;
  admPromoteHint: string;
  admCopySql: string;
  admSqlCopied: string;
  admSignOutSwitch: string;
  admStatOwners: string;
  admStatOnline: string;
  admStatPendingKyc: string;
  admStatRidesComm: string;
  admKycQueueTitle: string;
  admKycQueueSub: string;
  admTabPending: string;
  admTabApproved: string;
  admTabRejected: string;
  admNoKyc: string;
  admViewDoc: string;
  admApproveKyc: string;
  admReject: string;
  admConfirmReject: string;
  admRejectReasonPh: string;
  admRateEditorTitle: string;
  admRateEditorSub: string;
  admBaseFare: string;
  admPerKm: string;
  admMinFare: string;
  admSaveRate: string;
  admOwnersTitle: string;
  admApprove: string;
  admBlock: string;
  admVerified: string;
  admPending: string;
  admNoOwners: string;
  admRidesTitle: string;
  admNoRides: string;
  admSignedUrlNote: string;
  admOpenTab: string;
}
