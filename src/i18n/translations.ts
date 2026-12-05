import type { Language, SyncState } from '../domain/types';

export const SYNC_STATE_LABELS: Record<SyncState, { en: string; hi: string }> = {
  locally_saved: { en: 'Locally Saved', hi: 'स्थानीय रूप से सहेजा' },
  pending_sync: { en: 'Pending Sync', hi: 'सिंक लंबित' },
  synchronizing: { en: 'Synchronizing', hi: 'सिंक हो रहा है' },
  server_accepted: { en: 'Server Accepted', hi: 'सर्वर द्वारा स्वीकृत' },
  conflict_detected: { en: 'Conflict Detected', hi: 'टकराव पाया गया' },
  rejected: { en: 'Rejected', hi: 'अस्वीकृत' },
  requires_manual_intervention: { en: 'Manual Review Required', hi: 'मैन्युअल समीक्षा आवश्यक' },
};

const dict = {
  en: {
    brand: 'ReliefGrid',
    tagline: "Every resource. Where it's needed. When it's needed.",
    navOverview: "Home",
    navMap: "Relief centres",
    navCitizen: "Assistance",
    navVolunteer: 'Volunteer',
    navNgo: "Organizations",
    navSupplier: "Supplies",
    navAdmin: "Operations",
    signIn: 'Sign in with Google',
    signOut: 'Sign out',
    simBanner: 'SIMULATION ENVIRONMENT — FICTIONAL DATA ONLY — NOT FOR LIVE DISASTER RESPONSE',
    launchSim: 'Launch Isolated Simulation',
    exitSim: 'Return to Live Mode',
    liveMode: "ReliefGrid",
    simMode: 'Simulation Drill',
    online: 'Online',
    offline: 'Offline',
    syncQueue: "Saved updates",
    installApp: 'Install App',
    emergencyHeadline: "For immediate danger, call 112",
    emergencyBody: "Use India’s emergency number 112 if you need immediate help. Submitting a ReliefGrid request does not dispatch responders or guarantee aid.",
    kpiVerifiedR: 'Verified Need (R)',
    kpiDeliveredD: 'Last-Mile Delivered (D)',
    kpiCommittedC: 'Active Committed (C)',
    kpiUnmetU: 'Unmet Demand (U)',
    kpiFulfillment: 'Fulfillment %',
    kpiPendingPledges: 'Pending Pledges',
    kpiWarehouseVsDist: 'Warehouse vs Community',
    kpiDiscrepancies: 'Open Discrepancies',
    noLiveIncidentsTitle: "No active relief operations",
    noLiveIncidentsBody: "Published relief operations will appear here when available.",
    requestAidCta: "Request assistance",
    trackRequestCta: "Track a request",
    noPaymentsNotice: "Offer physical supplies such as water, food or blankets.",
    privacyNotice: "Share only the details needed to understand your request. Leave out Aadhaar numbers and sensitive medical information.",
    pledgeIsolationNote: "An offer is reviewed before supplies can be assigned or counted as stock.",
    warehouseIsolationNote:
      'Warehouse receipt is tracked separately from last-mile community distribution so staging stock never inflates delivered aid.',
    hazardousVolunteerNote: "Only authorized coordinators can assign hazardous, medical or rescue work to qualified volunteers.",
    staleOccupancyWarn: 'Stale (>6h) — Unconfirmed real-time occupancy',
    unassessedWarn: 'Unassessed zone — Missing reports never imply zero demand.',
    routeSafetyWarn: 'Verified road closures only. Route passability must be confirmed with local authorities.',
    suspendedBanner: 'EMERGENCY SUSPENSION ACTIVE — Operational mutations are paused by Platform Administrator.',
  },
  hi: {
    brand: 'ReliefGrid',
    tagline: 'हर संसाधन। जहाँ ज़रूरत है। जब ज़रूरत है।',
    navOverview: "होम",
    navMap: "राहत केंद्र",
    navCitizen: "सहायता",
    navVolunteer: 'स्वयंसेवक',
    navNgo: "संगठन",
    navSupplier: "सामग्री",
    navAdmin: "संचालन",
    signIn: 'Google से साइन इन करें',
    signOut: 'साइन आउट',
    simBanner: 'सिमुलेशन वातावरण — केवल काल्पनिक अभ्यास डेटा — वास्तविक आपदा संचालन के लिए नहीं',
    launchSim: 'सिमुलेशन अभ्यास शुरू करें',
    exitSim: 'लाइव मोड पर लौटें',
    liveMode: "ReliefGrid",
    simMode: 'सिमुलेशन अभ्यास',
    online: 'ऑनलाइन',
    offline: 'ऑफ़लाइन',
    syncQueue: "सहेजे गए अपडेट",
    installApp: 'ऐप इंस्टॉल करें',
    emergencyHeadline: "तत्काल खतरे में 112 पर कॉल करें",
    emergencyBody: "तत्काल मदद के लिए भारत के आपातकालीन नंबर 112 पर कॉल करें। ReliefGrid पर अनुरोध भेजने से आपात सेवा नहीं भेजी जाती और सहायता की गारंटी नहीं होती।",
    kpiVerifiedR: 'सत्यापित आवश्यकता (R)',
    kpiDeliveredD: 'अंतिम-छोर वितरण (D)',
    kpiCommittedC: 'सक्रिय प्रतिबद्ध (C)',
    kpiUnmetU: 'अपूर्ण मांग (U)',
    kpiFulfillment: 'पूर्ति %',
    kpiPendingPledges: 'लंबित संकल्प (Pledge)',
    kpiWarehouseVsDist: 'गोदाम बनाम समुदाय',
    kpiDiscrepancies: 'खुली विसंगतियाँ',
    noLiveIncidentsTitle: "कोई राहत अभियान सक्रिय नहीं है",
    noLiveIncidentsBody: "प्रकाशित राहत अभियान उपलब्ध होने पर यहाँ दिखेंगे।",
    requestAidCta: "सहायता का अनुरोध करें",
    trackRequestCta: "अनुरोध की स्थिति देखें",
    noPaymentsNotice: "पानी, भोजन या कंबल जैसी राहत सामग्री दें।",
    privacyNotice: "केवल अनुरोध समझने के लिए ज़रूरी जानकारी दें। आधार नंबर और संवेदनशील चिकित्सा जानकारी साझा न करें।",
    pledgeIsolationNote: "सामग्री आवंटित करने या भंडार में गिनने से पहले प्रस्ताव की समीक्षा होती है।",
    warehouseIsolationNote:
      'गोदाम प्राप्ति को अंतिम-छोर समुदाय वितरण से अलग रखा जाता है ताकि गोदाम स्टॉक को वितरित सहायता न गिना जाए।',
    hazardousVolunteerNote: "खतरनाक, चिकित्सा या बचाव कार्य केवल अधिकृत समन्वयक योग्य स्वयंसेवकों को सौंप सकते हैं।",
    staleOccupancyWarn: 'पुराना (>6 घंटे) — वर्तमान उपलब्धता अपुष्ट',
    unassessedWarn: 'अमूल्यांकित क्षेत्र — रिपोर्ट न होने का अर्थ शून्य मांग नहीं है।',
    routeSafetyWarn: 'केवल सत्यापित सड़क अवरोध। मार्ग सुरक्षा की पुष्टि स्थानीय प्रशासन से करें।',
    suspendedBanner: 'आपातकालीन निलंबन सक्रिय — प्लेटफ़ॉर्म प्रशासक द्वारा संचालन परिवर्तन रोके गए हैं।',
  },
} as const;

export type TranslationKey = keyof typeof dict.en;

export function t(lang: Language, key: TranslationKey): string {
  return dict[lang][key] ?? dict.en[key];
}

export function formatNumber(val: number, lang: Language): string {
  return new Intl.NumberFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    maximumFractionDigits: 1,
  }).format(val);
}

export function formatDateTime(iso: string, lang: Language): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}
