import { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  LocateFixed,
  MapPin,
  PhoneCall,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { CATEGORY_LABELS } from '../domain/catalog';
import { isCapacityStale } from '../domain/fsm';
import { deterministicTokenHash } from '../domain/qr';
import { containsLikelyAadhaar } from '../domain/schemas';
import type { ResourceCategory } from '../domain/types';
import { formatDateTime, formatNumber, t } from '../i18n/translations';
import {
  clearDraft,
  loadDraft,
  saveDraft,
  stripExifAndCompressImage,
  type StrippedImageResult,
} from '../offline/offlineStore';
import { useReliefGrid } from '../state/ReliefGridContext';
import { StatusText } from '../components/StatusText';
import { RequestPhoto } from '../components/RequestPhoto';

const DRAFT_KEY = 'citizen_assistance_request_v1';

export function CitizenPortal() {
  const {
    lang,
    mode,
    dataset,
    authUser,
    isOnline,
    submitCitizenRequest,
    handleSignIn,
    setPortal,
    withdrawCitizenRequest,
    health,
  } = useReliefGrid();

  const draftOwner = mode === 'simulation' ? 'sim_user' : authUser?.uid ?? 'anon_local';
  const draftKey = DRAFT_KEY + ':' + draftOwner;
  const [category, setCategory] = useState<ResourceCategory>('drinking_water');
  const [requestedQty, setRequestedQty] = useState('');
  const [localityText, setLocalityText] = useState('');
  const [description, setDescription] = useState('');
  const [contactChannel, setContactChannel] = useState('');
  const [consent, setConsent] = useState(false);
  const [locationSource, setLocationSource] = useState<'gps' | 'manual'>('manual');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [geoNote, setGeoNote] = useState<string | null>(null);
  const [photo, setPhoto] = useState<StrippedImageResult | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedReceipt, setSubmittedReceipt] = useState<{
    token: string;
    requestId: string;
    queuedOffline: boolean;
    duplicateFlagged: boolean;
  } | null>(null);

  const [trackQuery, setTrackQuery] = useState('');
  const [trackedId, setTrackedId] = useState<string | null>(null);
  const [trackingError, setTrackingError] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  // Restore saved IndexedDB draft
  useEffect(() => {
    let mounted = true;
    type Draft = {
      category?: ResourceCategory;
      requestedQty?: string;
      localityText?: string;
      description?: string;
      contactChannel?: string;
    };
    void loadDraft<Draft>(draftKey, draftOwner).then(async (saved) => {
      const d = saved ?? await loadDraft<Draft>(DRAFT_KEY, draftOwner);
      if (!d || !mounted) return;
      if (d.category) setCategory(d.category);
      if (d.requestedQty) setRequestedQty(d.requestedQty);
      if (d.localityText) setLocalityText(d.localityText);
      if (d.description) setDescription(d.description);
      if (d.contactChannel) setContactChannel(d.contactChannel);
    });
    return () => { mounted = false; };
  }, [draftKey, draftOwner]);

  // Autosave draft to IndexedDB
  useEffect(() => {
    if (!localityText && !description) return;
    const timer = window.setTimeout(() => {
      void saveDraft(draftKey, draftOwner, {
        category,
        requestedQty,
        localityText,
        description,
        contactChannel,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [category, requestedQty, localityText, description, contactChannel, draftKey, draftOwner]);

  const publicCenters = dataset.centers.filter(
    (c) => c.visibilityTier === 'public' && c.publicVisible
  );

  const handleGetGps = () => {
    setGeoNote(null);
    if (!navigator.geolocation) {
      setGeoNote('Geolocation unavailable — enter your ward or landmark manually.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocationSource('gps');
        setGeoNote(
          `GPS captured and will be coarsened to ~1 km before storage (${pos.coords.latitude.toFixed(2)}, ${pos.coords.longitude.toFixed(2)}).`
        );
      },
      () => {
        setLocationSource('manual');
        setGeoNote('Location permission denied — manual locality entry enabled below.');
      },
      { timeout: 6000 }
    );
  };

  const handlePhotoChange = async (file: File) => {
    setFormError(null);
    if (file.size > 10 * 1024 * 1024) {
      setFormError('Photo exceeds 10 MB maximum before compression.');
      return;
    }
    try {
      const owner = mode === 'simulation' ? 'sim_user' : authUser?.uid ?? 'anon_local';
      const stripped = await stripExifAndCompressImage(file, owner);
      setPhoto(stripped);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to process image.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const qty = Number(requestedQty);
    if (!Number.isInteger(qty) || qty <= 0 || qty > 10000) {
      setFormError(hi ? '1 से 10,000 तक की पूर्ण संख्या दर्ज करें।' : 'Enter a whole number between 1 and 10,000.');
      return;
    }
    if (localityText.trim().length < 3) {
      setFormError('Please provide your ward, village, or nearby landmark.');
      return;
    }
    if (description.trim().length < 6) {
      setFormError('Please briefly describe the relief need (at least 6 characters).');
      return;
    }
    if (containsLikelyAadhaar(description) || containsLikelyAadhaar(contactChannel)) {
      setFormError('Privacy guard: 12-digit Aadhaar-like numbers are strictly blocked. Remove before submitting.');
      return;
    }
    if (!consent) {
      setFormError('Please confirm consent for humanitarian verification.');
      return;
    }
    if (mode === 'live' && (!dataset.incident || !dataset.settings.citizenRequests || dataset.settings.emergencySuspension)) {
      setFormError('Assistance requests are currently closed.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitCitizenRequest({
        incidentId: dataset.incident?.incidentId ?? '',
        localityText,
        locationSource,
        lat: coords?.lat,
        lng: coords?.lng,
        category,
        requestedQty: Math.round(qty),
        description,
        contactChannel,
        photoPreviewName: photo?.fileName,
      });
      setSubmittedReceipt({
        token: res.trackingToken,
        requestId: res.requestId,
        queuedOffline: res.queuedOffline,
        duplicateFlagged: res.duplicateFlagged,
      });
      setLocalityText('');
      setDescription('');
      setContactChannel('');
      setPhoto(null);
      setConsent(false);
      await clearDraft(draftKey);
      if (await loadDraft(DRAFT_KEY, draftOwner)) await clearDraft(DRAFT_KEY);
    } catch (err) {
      setFormError(hi ? 'अनुरोध भेजा नहीं जा सका। आपका विवरण अभी मौजूद है।' : 'The request could not be sent. Your details are still here.');
    } finally {
      setSubmitting(false);
    }
  };

  const trackedRequest = trackedId
    ? dataset.assistanceRequests.find(
        (r) =>
          r.requestId === trackedId ||
          r.trackingToken === trackedId ||
          r.trackingTokenHash === deterministicTokenHash(trackedId)
      )
    : null;

  const hi = lang === 'hi';
  const requestsAvailable = Boolean(dataset.incident && dataset.settings.citizenRequests && !dataset.settings.emergencySuspension);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[var(--field-ink)] tracking-tight">
          {hi ? 'राहत सहायता' : 'Relief assistance'}
        </h1>
        <p className="text-xs text-[var(--field-muted)] mt-1">{t(lang, 'privacyNotice')}</p>
      </div>

      {/* Emergency Disclaimer */}
      <div className="bg-[var(--field-surface)] border border-[var(--field-danger)] rounded-md p-3.5 flex items-start gap-2.5 text-xs">
        <PhoneCall className="w-4 h-4 text-[var(--field-danger)] shrink-0 mt-0.5" />
        <p className="text-[var(--field-muted)] leading-relaxed">
          <strong className="text-[var(--field-ink)]">{t(lang, 'emergencyHeadline')}:</strong>{' '}
          {t(lang, 'emergencyBody')}
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Assistance Request Form */}
        <section className="lg:col-span-7 field-open-section space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-semibold text-base text-[var(--field-ink)]">
              {t(lang, 'requestAidCta')}
            </h2>
            {requestsAvailable && (mode === 'simulation' || authUser) && <span className="text-xs text-[var(--field-muted)]">{isOnline ? hi ? 'ड्राफ़्ट इस डिवाइस पर सहेजे जाते हैं' : 'Drafts saved on this device' : t(lang, 'offline')}</span>}
          </div>

          {submittedReceipt && (
            <div className="bg-[var(--field-bg)] border border-[var(--field-success)] rounded-md p-4 space-y-1.5 text-xs">
              <div className="flex items-center gap-1.5 text-[var(--field-success)] font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {submittedReceipt.queuedOffline
                    ? 'Saved on this device. Waiting to send.'
                    : 'Request submitted'}
                </span>
              </div>
              <p className="text-[var(--field-muted)]">
                Save your opaque tracking token (shown once — only a hash is stored on the server):
              </p>
              <p className="font-mono text-sm text-[var(--field-amber)] select-all">{submittedReceipt.token}</p>
              {submittedReceipt.duplicateFlagged && (
                <p className="text-[var(--field-amber)]">
                  Nearby similar request detected — routed for human coordinator review (never auto-deleted).
                </p>
              )}
            </div>
          )}

          {!requestsAvailable ? (
            <div className="field-empty"><h2>{hi ? 'अभी अनुरोध बंद हैं' : 'Assistance requests are closed'}</h2><p>{hi ? 'स्थानीय सेवाओं की जानकारी के लिए प्रकाशित राहत केंद्र देखें।' : 'Check published relief centres for information about local services.'}</p><button type="button" className="field-button" onClick={() => setPortal('map')}>{t(lang, 'navMap')}</button></div>
          ) : mode === 'live' && !authUser ? (
            <div className="field-empty"><p>{hi ? 'अनुरोध भेजने के लिए साइन इन करें।' : 'Sign in to submit an assistance request.'}</p><button type="button" className="field-button field-primary" onClick={() => void handleSignIn()}>{t(lang, 'signIn')}</button></div>
          ) : <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cit-cat" className="block text-xs font-medium text-[var(--field-muted)] mb-1">
                  {hi ? 'किस तरह की सहायता चाहिए?' : 'What kind of assistance do you need?'}
                </label>
                <select
                  id="cit-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ResourceCategory)}
                  className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-sm text-[var(--field-ink)]"
                >
                  {(Object.keys(CATEGORY_LABELS) as ResourceCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_LABELS[cat][lang]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="cit-qty" className="block text-xs font-medium text-[var(--field-muted)] mb-1">
                  {hi ? 'ज़रूरी मात्रा का अनुमान' : 'Estimated quantity needed'}
                </label>
                <input
                  id="cit-qty"
                  type="number"
                  min={1}
                  max={10000}
                  value={requestedQty}
                  onChange={(e) => setRequestedQty(e.target.value)}
                  className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-sm font-mono text-[var(--field-ink)]"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="cit-loc" className="text-xs font-medium text-[var(--field-muted)]">
                  {hi ? 'वार्ड, गाँव या पास की पहचान' : 'Ward, village or nearby landmark'}
                </label>
                <button
                  type="button"
                  onClick={handleGetGps}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--field-amber)] hover:underline cursor-pointer"
                >
                  <LocateFixed className="w-3 h-3" />
                  {hi ? 'मेरी जगह इस्तेमाल करें' : 'Use my location'}
                </button>
              </div>
              <input
                id="cit-loc"
                type="text"
                value={localityText}
                onChange={(e) => setLocalityText(e.target.value)}
                autoComplete="address-level3"
                className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-sm text-[var(--field-ink)] placeholder:text-[var(--field-muted)]"
              />
              {geoNote && <p className="text-[11px] text-[var(--field-muted)] mt-1">{geoNote}</p>}
            </div>

            <div>
              <label htmlFor="cit-desc" className="block text-xs font-medium text-[var(--field-muted)] mb-1">
                Brief need description (no Aadhaar or medical diagnoses)
              </label>
              <textarea
                id="cit-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe household count and access notes..."
                className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-sm text-[var(--field-ink)] placeholder:text-[var(--field-muted)]"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cit-contact" className="block text-xs font-medium text-[var(--field-muted)] mb-1">
                  Optional contact channel
                </label>
                <input
                  id="cit-contact"
                  type="text"
                  value={contactChannel}
                  onChange={(e) => setContactChannel(e.target.value)}
                  placeholder="Ward volunteer desk or phone"
                  className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-sm text-[var(--field-ink)] placeholder:text-[var(--field-muted)]"
                />
              </div>
              {mode === 'simulation' && <div>
                <span className="block text-xs font-medium text-[var(--field-muted)] mb-1">
                  {hi ? 'फ़ोटो (वैकल्पिक)' : 'Photo (optional)'}
                </span>
                <label className="field-button">
                  <Camera className="w-3.5 h-3.5 text-[var(--field-amber)]" />
                  <span>{photo ? hi ? 'फ़ोटो बदलें' : 'Replace photo' : hi ? 'फ़ोटो चुनें' : 'Choose photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handlePhotoChange(f);
                    }}
                  />
                </label>
                {photo && <button type="button" className="field-link" onClick={() => setPhoto(null)}>{hi ? 'फ़ोटो हटाएँ' : 'Remove photo'}</button>}
              </div>}
            </div>

            <label className="flex items-start gap-2 text-xs text-[var(--field-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 accent-[#F4B942]"
              />
              <span>
                I consent to share this request with authorized incident verifiers for humanitarian relief coordination.
              </span>
            </label>

            {formError && (
              <p role="alert" className="text-xs text-[var(--field-danger)] flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>{formError}</span>
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-md bg-[#F4B942] text-[#101C28] text-sm font-semibold hover:brightness-105 disabled:opacity-50 cursor-pointer"
            >
              {submitting
                ? 'Submitting…'
                : isOnline
                  ? t(lang, 'requestAidCta')
                  : 'Save Offline to Sync Queue'}
            </button>
          </form>}
        </section>

        {/* Right Column: Tracker + Approved Public Relief Centres */}
        <div className="lg:col-span-5 space-y-5">
          {/* Opaque Tracking Token Lookup */}
          <section className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-5 space-y-3">
            <h2 className="font-display font-semibold text-base text-[var(--field-ink)]">
              {t(lang, 'trackRequestCta')}
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setTrackingError(false);
                setTrackedId(trackQuery.trim());
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                aria-label="Tracking token or request ID"
                value={trackQuery}
                onChange={(e) => setTrackQuery(e.target.value)}
                placeholder={hi ? "अपना ट्रैकिंग कोड दर्ज करें" : "Enter your tracking code"}
                className="flex-1 bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-xs font-mono text-[var(--field-ink)]"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[var(--field-active)] text-xs font-medium text-[var(--field-ink)] hover:bg-[var(--field-inset)] cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                Check
              </button>
            </form>

            {trackedId && (
              trackedRequest ? (
                <div className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[var(--field-ink)]">{trackedRequest.requestId}</span>
                    <StatusText
                      label={trackedRequest.status.replace(/_/g, ' ')}
                      tone={
                        trackedRequest.status === 'verified_linked' ||
                        trackedRequest.status === 'fulfilled_proxy'
                          ? 'emerald'
                          : trackedRequest.status === 'potential_duplicate'
                            ? 'amber'
                            : trackedRequest.status === 'withdrawn' || trackedRequest.status === 'rejected'
                              ? 'red'
                              : 'sky'
                      }
                    />
                  </div>
                  <p className="text-[var(--field-muted)]">
                    {CATEGORY_LABELS[trackedRequest.category][lang]} ·{' '}
                    <span className="font-mono text-[var(--field-ink)]">{trackedRequest.requestedQty}</span> ·{' '}
                    {trackedRequest.localityText}
                  </p>
                  {(mode === 'simulation' || authUser?.uid === trackedRequest.reporterUid) &&
                    (trackedRequest.status === 'submitted' || trackedRequest.status === 'under_review') && (
                      <button
                        type="button"
                        disabled={withdrawing}
                        onClick={async () => {
                          setWithdrawing(true);
                          setTrackingError(false);
                          try { await withdrawCitizenRequest(trackedRequest.requestId); }
                          catch { setTrackingError(true); }
                          finally { setWithdrawing(false); }
                        }}
                        className="text-[11px] text-[var(--field-danger)] hover:underline cursor-pointer"
                      >
                        {hi ? 'अनुरोध वापस लें' : 'Withdraw request'}
                      </button>
                    )}
                  {trackingError && <p role="alert">{hi ? 'अनुरोध वापस नहीं लिया गया। फिर कोशिश करें।' : 'The request could not be withdrawn. Try again.'}</p>}
                  {mode === 'live' && authUser && authUser.uid === trackedRequest.reporterUid && (
                    health?.config.privatePhotoStorageAvailable
                      ? <RequestPhoto key={trackedRequest.requestId} requestId={trackedRequest.requestId} user={authUser}
                          canUpload={dataset.settings.citizenRequests && ['submitted', 'under_review'].includes(trackedRequest.status)} lang={lang} />
                      : <p>{hi ? 'निजी फ़ोटो संग्रह अभी उपलब्ध नहीं है।' : 'Private photo storage is currently unavailable.'}</p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[var(--field-muted)]">No matching request found for that token.</p>
              )
            )}
            {(authUser || mode === 'simulation') && (
              <div>
                <h3 className="text-sm font-semibold">{hi ? 'मेरे अनुरोध' : 'My requests'}</h3>
                {dataset.assistanceRequests.length === 0
                  ? <p className="text-xs">{hi ? 'कोई अनुरोध नहीं है।' : 'You have no submitted requests.'}</p>
                  : <ul className="space-y-1">{dataset.assistanceRequests.map((request) => (
                    <li key={request.requestId}><button className="field-link" type="button" onClick={() => {
                      setTrackingError(false);
                      setTrackedId(request.requestId);
                    }}>{request.localityText} · {formatDateTime(request.createdAt, lang)}</button></li>
                  ))}</ul>}
              </div>
            )}
          </section>

          {/* Public Relief Centres (Sensitive shelters strictly excluded!) */}
          <section className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-base text-[var(--field-ink)]">
                Public Relief Centres ({publicCenters.length})
              </h2>
              <span className="text-[11px] text-[var(--field-muted)]">Verified public tier only</span>
            </div>
            {publicCenters.length === 0 ? (
              <p className="text-xs text-[var(--field-muted)] py-4">
                No approved public relief centres published yet.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto field-scroll">
                {publicCenters.map((c) => {
                  const stale = isCapacityStale(c.capacityVerifiedAt);
                  return (
                    <div
                      key={c.centerId}
                      className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[var(--field-ink)] inline-flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[var(--field-success)] shrink-0" />
                          {c.name}
                        </span>
                        <span className="font-mono text-[var(--field-muted)] tabular-nums">
                          {formatNumber(c.reportedOccupancy, lang)}/{formatNumber(c.verifiedCapacity, lang)}
                        </span>
                      </div>
                      <p className="text-[var(--field-muted)]">{c.location.addressText}</p>
                      <p className="text-[11px] text-[var(--field-muted)]">
                        Hours: {c.operationalHours} · {c.contactChannel}
                      </p>
                      {stale && (
                        <p className="text-[11px] text-[var(--field-amber)]">{t(lang, 'staleOccupancyWarn')}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Recent Requests List */}
      {dataset.assistanceRequests.length > 0 && (
        <section className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--field-border)] text-sm font-display font-semibold text-[var(--field-ink)]">
            {mode === 'simulation' ? 'Simulation Requests' : 'My Submitted Requests'} (
            {dataset.assistanceRequests.length})
          </div>
          <div className="overflow-x-auto field-scroll">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="bg-[var(--field-bg)] text-[var(--field-muted)] border-b border-[var(--field-border)]">
                  <th className="py-2.5 px-4 font-medium">ID / Token</th>
                  <th className="py-2.5 px-3 font-medium">Category</th>
                  <th className="py-2.5 px-3 font-medium text-right">Qty</th>
                  <th className="py-2.5 px-3 font-medium">Locality</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F5F7]/8">
                {dataset.assistanceRequests.slice(0, 12).map((r) => (
                  <tr key={r.requestId} className="hover:bg-[var(--field-active)]">
                    <td className="py-2.5 px-4 font-mono text-[var(--field-ink)]">{r.requestId}</td>
                    <td className="py-2.5 px-3 text-[var(--field-muted)]">{CATEGORY_LABELS[r.category][lang]}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-[var(--field-ink)]">{r.requestedQty}</td>
                    <td className="py-2.5 px-3 text-[var(--field-muted)]">{r.localityText}</td>
                    <td className="py-2.5 px-3">
                      <StatusText
                        label={r.status.replace(/_/g, ' ')}
                        tone={
                          r.status === 'verified_linked'
                            ? 'emerald'
                            : r.status === 'potential_duplicate'
                              ? 'amber'
                              : r.status === 'withdrawn'
                                ? 'red'
                                : 'sky'
                        }
                      />
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[var(--field-muted)]">
                      {formatDateTime(r.updatedAt, lang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
