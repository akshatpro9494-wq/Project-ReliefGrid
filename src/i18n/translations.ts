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
    navOverview: 'Overview',
    navMap: 'GIS Map',
    navCitizen: 'Citizen',
    navVolunteer: 'Volunteer',
    navNgo: 'NGO Ops',
    navSupplier: 'Supplier',
    navAdmin: 'Command',
    signIn: 'Sign in with Google',
    signOut: 'Sign out',
    simBanner: 'SIMULATION ENVIRONMENT — FICTIONAL DATA ONLY — NOT FOR LIVE DISASTER RESPONSE',
    launchSim: 'Launch Isolated Simulation',
    exitSim: 'Return to Live Mode',
    liveMode: 'Live Firebase',
    simMode: 'Simulation Drill',
    online: 'Online',
    offline: 'Offline',
    syncQueue: 'Sync Queue',
    installApp: 'Install App',
    emergencyHeadline: 'Not an Emergency Dispatch Service',
    emergencyBody:
      'For immediate life-threatening emergencies, call India National Emergency 112, NDRF 011-24363260, Ambulance 108, or Fire 101 directly. Submitting a request here coordinates verified physical relief supplies and does not guarantee immediate aid.',
    kpiVerifiedR: 'Verified Need (R)',
    kpiDeliveredD: 'Last-Mile Delivered (D)',
    kpiCommittedC: 'Active Committed (C)',
    kpiUnmetU: 'Unmet Demand (U)',
    kpiFulfillment: 'Fulfillment %',
    kpiPendingPledges: 'Pending Pledges',
    kpiWarehouseVsDist: 'Warehouse vs Community',
    kpiDiscrepancies: 'Open Discrepancies',
    noLiveIncidentsTitle: 'No active official emergency incidents',
    noLiveIncidentsBody:
      'ReliefGrid connects to your dedicated Cloud Firestore database and never fabricates real disasters, NGOs, or aid totals. Official incidents appear here only after authority reference verification and coordinator activation.',
    requestAidCta: 'Submit Assistance Request',
    trackRequestCta: 'Track Request Status',
    noPaymentsNotice:
      'Physical resource pledges only. ReliefGrid strictly excludes monetary donations, UPI links, payment gateways, and stored-value wallets.',
    privacyNotice:
      'Data minimization: Never submit Aadhaar numbers, biometrics, or medical diagnoses. Supporting photos have EXIF GPS metadata stripped before upload.',
    pledgeIsolationNote:
      'Pledges are NOT inventory and NEVER reduce unmet demand (U) until physically verified, approved, and atomically reserved.',
    warehouseIsolationNote:
      'Warehouse receipt is tracked separately from last-mile community distribution so staging stock never inflates delivered aid.',
    hazardousVolunteerNote:
      'Self-assignment is hard-blocked on hazardous, medical, and rescue tasks. Verified credentials and authorized coordinator assignment are mandatory.',
    staleOccupancyWarn: 'Stale (>6h) — Unconfirmed real-time occupancy',
    unassessedWarn: 'Unassessed zone — Missing reports never imply zero demand.',
    routeSafetyWarn: 'Verified road closures only. Route passability must be confirmed with local authorities.',
    suspendedBanner: 'EMERGENCY SUSPENSION ACTIVE — Operational mutations are paused by Platform Administrator.',
  },
  hi: {
    brand: 'ReliefGrid',
    tagline: 'हर संसाधन। जहाँ ज़रूरत है। जब ज़रूरत है।',
    navOverview: 'सारांश',
    navMap: 'GIS मानचित्र',
    navCitizen: 'नागरिक',
    navVolunteer: 'स्वयंसेवक',
    navNgo: 'NGO संचालन',
    navSupplier: 'आपूर्तिकर्ता',
    navAdmin: 'कमांड केंद्र',
    signIn: 'Google से साइन इन करें',
    signOut: 'साइन आउट',
    simBanner: 'सिमुलेशन वातावरण — केवल काल्पनिक अभ्यास डेटा — वास्तविक आपदा संचालन के लिए नहीं',
    launchSim: 'सिमुलेशन अभ्यास शुरू करें',
    exitSim: 'लाइव मोड पर लौटें',
    liveMode: 'लाइव Firebase',
    simMode: 'सिमुलेशन अभ्यास',
    online: 'ऑनलाइन',
    offline: 'ऑफ़लाइन',
    syncQueue: 'सिंक कतार',
    installApp: 'ऐप इंस्टॉल करें',
    emergencyHeadline: 'आपातकालीन डिस्पैच सेवा नहीं',
    emergencyBody:
      'तत्काल जानलेवा आपात स्थिति के लिए सीधे 112 (राष्ट्रीय आपातकाल), NDRF 011-24363260, एम्बुलेंस 108 या अग्निशमन 101 पर कॉल करें। यहाँ अनुरोध दर्ज करने से सत्यापित राहत सामग्री समन्वित होती है और तत्काल सहायता की गारंटी नहीं है।',
    kpiVerifiedR: 'सत्यापित आवश्यकता (R)',
    kpiDeliveredD: 'अंतिम-छोर वितरण (D)',
    kpiCommittedC: 'सक्रिय प्रतिबद्ध (C)',
    kpiUnmetU: 'अपूर्ण मांग (U)',
    kpiFulfillment: 'पूर्ति %',
    kpiPendingPledges: 'लंबित संकल्प (Pledge)',
    kpiWarehouseVsDist: 'गोदाम बनाम समुदाय',
    kpiDiscrepancies: 'खुली विसंगतियाँ',
    noLiveIncidentsTitle: 'कोई सक्रिय आधिकारिक आपदा घटना नहीं',
    noLiveIncidentsBody:
      'ReliefGrid आपके समर्पित Cloud Firestore डेटाबेस से जुड़ा है और कभी काल्पनिक आपदाएँ या आँकड़े नहीं बनाता। आधिकारिक संदर्भ सत्यापन और समन्वयक अनुमोदन के बाद ही घटनाएँ यहाँ दिखती हैं।',
    requestAidCta: 'सहायता अनुरोध दर्ज करें',
    trackRequestCta: 'अनुरोध स्थिति जाँचें',
    noPaymentsNotice:
      'केवल भौतिक संसाधन संकल्प। ReliefGrid में मौद्रिक दान, UPI लिंक, पेमेंट गेटवे या वॉलेट शामिल नहीं हैं।',
    privacyNotice:
      'डेटा न्यूनीकरण: आधार संख्या, बायोमेट्रिक्स या चिकित्सा निदान कभी दर्ज न करें। अपलोड से पहले फ़ोटो से EXIF GPS मेटाडेटा हटाया जाता है।',
    pledgeIsolationNote:
      'संकल्प (Pledge) स्टॉक नहीं हैं और भौतिक सत्यापन व परमाणु आरक्षण से पहले अपूर्ण मांग (U) कम नहीं करते।',
    warehouseIsolationNote:
      'गोदाम प्राप्ति को अंतिम-छोर समुदाय वितरण से अलग रखा जाता है ताकि गोदाम स्टॉक को वितरित सहायता न गिना जाए।',
    hazardousVolunteerNote:
      'जोखिमपूर्ण, चिकित्सा और बचाव कार्यों में स्वयं-आवंटन अवरुद्ध है। सत्यापित प्रमाणपत्र और समन्वयक स्वीकृति अनिवार्य है।',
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
