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

const DRAFT_KEY = 'citizen_assistance_request_v1';

export function CitizenPortal() {
  const {
    lang,
    mode,
    dataset,
    authUser,
    isOnline,
    submitCitizenRequest,
    withdrawCitizenRequest,
  } = useReliefGrid();

  const [category, setCategory] = useState<ResourceCategory>('drinking_water');
  const [requestedQty, setRequestedQty] = useState('25');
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

  // Restore saved IndexedDB draft
  useEffect(() => {
    void loadDraft<{
      category?: ResourceCategory;
      requestedQty?: string;
      localityText?: string;
      description?: string;
      contactChannel?: string;
    }>(DRAFT_KEY).then((d) => {
      if (!d) return;
      if (d.category) setCategory(d.category);
      if (d.requestedQty) setRequestedQty(d.requestedQty);
      if (d.localityText) setLocalityText(d.localityText);
      if (d.description) setDescription(d.description);
      if (d.contactChannel) setContactChannel(d.contactChannel);
    });
  }, []);

  // Autosave draft to IndexedDB
  useEffect(() => {
    if (!localityText && !description) return;
    const owner = mode === 'simulation' ? 'sim_user' : authUser?.uid ?? 'anon_local';
    const timer = window.setTimeout(() => {
      void saveDraft(DRAFT_KEY, owner, {
        category,
        requestedQty,
        localityText,
        description,
        contactChannel,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [category, requestedQty, localityText, description, contactChannel, mode, authUser?.uid]);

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
    if (!Number.isFinite(qty) || qty <= 0 || qty > 10000) {
      setFormError('Enter a valid quantity between 1 and 10,000.');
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
    if (mode === 'live' && !dataset.settings.citizenRequests) {
      setFormError('Live citizen requests are currently paused (safe dormant default). Switch to Simulation Drill to test.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitCitizenRequest({
        incidentId: dataset.incident?.incidentId ?? 'SIM-2026-KAVERI-FLOOD',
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
      await clearDraft(DRAFT_KEY);
    } catch (err) {
      setFormError(err instanceof Error ? err.message.slice(0, 160) : 'Submission failed.');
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#F2F5F7] tracking-tight">
          {t(lang, 'navCitizen')} Portal
        </h1>
        <p className="text-xs text-[#B6C3CE] mt-1">{t(lang, 'privacyNotice')}</p>
      </div>

      {/* Emergency Disclaimer */}
      <div className="bg-[#1B2C3B] border border-[#E56860]/40 rounded-lg p-3.5 flex items-start gap-2.5 text-xs">
        <PhoneCall className="w-4 h-4 text-[#E56860] shrink-0 mt-0.5" />
        <p className="text-[#B6C3CE] leading-relaxed">
          <strong className="text-[#F2F5F7]">{t(lang, 'emergencyHeadline')}:</strong>{' '}
          {t(lang, 'emergencyBody')}
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Assistance Request Form */}
        <section className="lg:col-span-7 bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-semibold text-base text-[#F2F5F7]">
              {t(lang, 'requestAidCta')}
            </h2>
            <span className="text-[11px] text-[#B6C3CE]">
              {isOnline ? 'Autosaved locally' : 'Offline — will queue in IndexedDB'}
            </span>
          </div>

          {submittedReceipt && (
            <div className="bg-[#101C28] border border-[#32B88A]/50 rounded-lg p-4 space-y-1.5 text-xs">
              <div className="flex items-center gap-1.5 text-[#32B88A] font-semibold">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {submittedReceipt.queuedOffline
                    ? 'Saved offline in Sync Queue'
                    : 'Request submitted'}
                </span>
              </div>
              <p className="text-[#B6C3CE]">
                Save your opaque tracking token (shown once — only a hash is stored on the server):
              </p>
              <p className="font-mono text-sm text-[#F4B942] select-all">{submittedReceipt.token}</p>
              {submittedReceipt.duplicateFlagged && (
                <p className="text-[#F4B942]">
                  Nearby similar request detected — routed for human coordinator review (never auto-deleted).
                </p>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cit-cat" className="block text-xs font-medium text-[#B6C3CE] mb-1">
                  Resource category (11 standard types)
                </label>
                <select
                  id="cit-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ResourceCategory)}
                  className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-2 text-sm text-[#F2F5F7]"
                >
                  {(Object.keys(CATEGORY_LABELS) as ResourceCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_LABELS[cat][lang]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="cit-qty" className="block text-xs font-medium text-[#B6C3CE] mb-1">
                  Estimated quantity needed
                </label>
                <input
                  id="cit-qty"
                  type="number"
                  min={1}
                  max={10000}
                  value={requestedQty}
                  onChange={(e) => setRequestedQty(e.target.value)}
                  className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-2 text-sm font-mono text-[#F2F5F7]"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="cit-loc" className="text-xs font-medium text-[#B6C3CE]">
                  Ward / Village / Nearby Landmark
                </label>
                <button
                  type="button"
                  onClick={handleGetGps}
                  className="inline-flex items-center gap-1 text-[11px] text-[#F4B942] hover:underline cursor-pointer"
                >
                  <LocateFixed className="w-3 h-3" />
                  Use coarse GPS
                </button>
              </div>
              <input
                id="cit-loc"
                type="text"
                value={localityText}
                onChange={(e) => setLocalityText(e.target.value)}
                placeholder="e.g., Ward 7 School Road, Srirangam East"
                className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-2 text-sm text-[#F2F5F7] placeholder:text-[#B6C3CE]/45"
              />
              {geoNote && <p className="text-[11px] text-[#B6C3CE] mt-1">{geoNote}</p>}
            </div>

            <div>
              <label htmlFor="cit-desc" className="block text-xs font-medium text-[#B6C3CE] mb-1">
                Brief need description (no Aadhaar or medical diagnoses)
              </label>
              <textarea
                id="cit-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe household count and access notes..."
                className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-2 text-sm text-[#F2F5F7] placeholder:text-[#B6C3CE]/45"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cit-contact" className="block text-xs font-medium text-[#B6C3CE] mb-1">
                  Optional contact channel
                </label>
                <input
                  id="cit-contact"
                  type="text"
                  value={contactChannel}
                  onChange={(e) => setContactChannel(e.target.value)}
                  placeholder="Ward volunteer desk or phone"
                  className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-2 text-sm text-[#F2F5F7] placeholder:text-[#B6C3CE]/45"
                />
              </div>
              <div>
                <span className="block text-xs font-medium text-[#B6C3CE] mb-1">
                  Optional photo (EXIF GPS stripped)
                </span>
                <label className="w-full inline-flex items-center justify-center gap-2 bg-[#101C28] border border-dashed border-[#F2F5F7]/25 rounded-md px-3 py-2 text-xs text-[#F2F5F7] hover:bg-[#25394A] cursor-pointer">
                  <Camera className="w-3.5 h-3.5 text-[#F4B942]" />
                  <span>{photo ? photo.fileName : 'Capture or upload photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handlePhotoChange(f);
                    }}
                  />
                </label>
                {photo && (
                  <p className="text-[11px] text-[#32B88A] mt-1 font-mono">
                    EXIF stripped · {(photo.originalBytes / 1024).toFixed(0)}KB →{' '}
                    {(photo.compressedBytes / 1024).toFixed(0)}KB ({photo.width}×{photo.height})
                  </p>
                )}
              </div>
            </div>

            <label className="flex items-start gap-2 text-xs text-[#B6C3CE] cursor-pointer">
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
              <p role="alert" className="text-xs text-[#E56860] flex items-center gap-1.5">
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
          </form>
        </section>

        {/* Right Column: Tracker + Approved Public Relief Centres */}
        <div className="lg:col-span-5 space-y-5">
          {/* Opaque Tracking Token Lookup */}
          <section className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-5 space-y-3">
            <h2 className="font-display font-semibold text-base text-[#F2F5F7]">
              {t(lang, 'trackRequestCta')}
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setTrackedId(trackQuery.trim());
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                aria-label="Tracking token or request ID"
                value={trackQuery}
                onChange={(e) => setTrackQuery(e.target.value)}
                placeholder="RGT-... or sim_req_01"
                className="flex-1 bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-2 text-xs font-mono text-[#F2F5F7]"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-[#25394A] text-xs font-medium text-[#F2F5F7] hover:bg-[#2F475C] cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                Check
              </button>
            </form>

            {trackedId && (
              trackedRequest ? (
                <div className="bg-[#101C28] border border-[#F2F5F7]/10 rounded p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[#F2F5F7]">{trackedRequest.requestId}</span>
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
                  <p className="text-[#B6C3CE]">
                    {CATEGORY_LABELS[trackedRequest.category][lang]} ·{' '}
                    <span className="font-mono text-[#F2F5F7]">{trackedRequest.requestedQty}</span> ·{' '}
                    {trackedRequest.localityText}
                  </p>
                  {mode === 'simulation' &&
                    trackedRequest.status === 'submitted' && (
                      <button
                        type="button"
                        onClick={() => withdrawCitizenRequest(trackedRequest.requestId)}
                        className="text-[11px] text-[#E56860] hover:underline cursor-pointer"
                      >
                        Withdraw request
                      </button>
                    )}
                </div>
              ) : (
                <p className="text-xs text-[#B6C3CE]">No matching request found for that token.</p>
              )
            )}
          </section>

          {/* Public Relief Centres (Sensitive shelters strictly excluded!) */}
          <section className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-base text-[#F2F5F7]">
                Public Relief Centres ({publicCenters.length})
              </h2>
              <span className="text-[11px] text-[#B6C3CE]">Verified public tier only</span>
            </div>
            {publicCenters.length === 0 ? (
              <p className="text-xs text-[#B6C3CE] py-4">
                No approved public relief centres published yet.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto cc-scroll">
                {publicCenters.map((c) => {
                  const stale = isCapacityStale(c.capacityVerifiedAt);
                  return (
                    <div
                      key={c.centerId}
                      className="bg-[#101C28] border border-[#F2F5F7]/10 rounded-md p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[#F2F5F7] inline-flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#32B88A] shrink-0" />
                          {c.name}
                        </span>
                        <span className="font-mono text-[#B6C3CE] tabular-nums">
                          {formatNumber(c.reportedOccupancy, lang)}/{formatNumber(c.verifiedCapacity, lang)}
                        </span>
                      </div>
                      <p className="text-[#B6C3CE]">{c.location.addressText}</p>
                      <p className="text-[11px] text-[#B6C3CE]">
                        Hours: {c.operationalHours} · {c.contactChannel}
                      </p>
                      {stale && (
                        <p className="text-[11px] text-[#F4B942]">{t(lang, 'staleOccupancyWarn')}</p>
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
        <section className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#F2F5F7]/10 text-sm font-display font-semibold text-[#F2F5F7]">
            {mode === 'simulation' ? 'Simulation Requests' : 'My Submitted Requests'} (
            {dataset.assistanceRequests.length})
          </div>
          <div className="overflow-x-auto cc-scroll">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="bg-[#101C28]/70 text-[#B6C3CE] border-b border-[#F2F5F7]/10">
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
                  <tr key={r.requestId} className="hover:bg-[#25394A]/40">
                    <td className="py-2.5 px-4 font-mono text-[#F2F5F7]">{r.requestId}</td>
                    <td className="py-2.5 px-3 text-[#B6C3CE]">{CATEGORY_LABELS[r.category][lang]}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-[#F2F5F7]">{r.requestedQty}</td>
                    <td className="py-2.5 px-3 text-[#B6C3CE]">{r.localityText}</td>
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
                    <td className="py-2.5 px-4 font-mono text-[#B6C3CE]">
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
