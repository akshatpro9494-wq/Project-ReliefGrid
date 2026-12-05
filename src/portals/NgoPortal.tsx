import { lazy, Suspense, useMemo, useState } from 'react';
import {
  Building2,
  Download,
  PackagePlus,
  QrCode,
  ScanLine,
  Truck,
} from 'lucide-react';
import {
  exportOcha3w4wCsv,
  exportPublicGeoJson,
  exportRequirementsCsv,
} from '../domain/analytics';
import { CATALOG_BY_ID, RESOURCE_CATALOG } from '../domain/catalog';
import { consignmentStepNumber, LIFECYCLE_15_STEPS } from '../domain/fsm';
import { isBatchExpired, sortBatchesFEFO } from '../domain/inventory';
import type { BatchCondition, Consignment, OrgType } from '../domain/types';
import { formatDateTime, formatNumber, t } from '../i18n/translations';
import { useReliefGrid } from '../state/ReliefGridContext';
import { QrConsignmentModal } from '../components/QrConsignmentTools';
import { StatusText } from '../components/StatusText';

const CrisisMap = lazy(() => import('../gis/CrisisMap').then(({ CrisisMap }) => ({ default: CrisisMap })));
const INVENTORY_PAGE_SIZE = 20;

type NgoTab = 'map' | 'inventory' | 'consignments' | 'distribution' | 'orgs' | 'exports';

export function NgoPortal() {
  const {
    lang,
    mode,
    dataset,
    authUser,
    profile,
    incidentCoordinator,
    handleSignIn,
    metrics,
    submitOrgApplication,
    intakeInventoryBatch,
    adjustInventoryBatch,
    createConsignmentFromReservation,
    advanceConsignmentStatus,
    recordDistribution,
    notify,
  } = useReliefGrid();

  const hi = lang === 'hi';
  const canOperate = mode === 'simulation' || Boolean(authUser && profile?.status === 'active' &&
    (dataset.organizations.some((org) => org.verificationStatus === 'verified') || incidentCoordinator));
  const [tab, setTab] = useState<NgoTab>(() => {
    const path = window.location.pathname.split('/')[2];
    return path === 'inventory' || path === 'consignments' ? path : 'map';
  });
  const activeTab = canOperate ? tab : 'orgs';
  const [stockQuery, setStockQuery] = useState('');
  const [stockOrder, setStockOrder] = useState<'expiry' | 'stock'>('expiry');
  const [stockPage, setStockPage] = useState(0);
  const [qrModal, setQrModal] = useState<{ mode: 'generate' | 'scan'; consignment?: Consignment } | null>(null);
  const [selectedCnsId, setSelectedCnsId] = useState<string | null>(null);

  // Stock Intake form
  const [whId, setWhId] = useState(dataset.warehouses[0]?.warehouseId ?? '');
  const [resId, setResId] = useState(RESOURCE_CATALOG[0].resourceId);
  const [lotCode, setLotCode] = useState('');
  const [intakeQty, setIntakeQty] = useState('');
  const [condition, setCondition] = useState<BatchCondition>('new');
  const [expiryDate, setExpiryDate] = useState('');
  const [medAuth, setMedAuth] = useState(false);
  const [savingIntake, setSavingIntake] = useState(false);

  // Org Onboarding form
  const [orgName, setOrgName] = useState('');
  const [orgType, setOrgType] = useState<OrgType>('ngo');
  const [regNum, setRegNum] = useState('');
  const [orgDistricts, setOrgDistricts] = useState('');
  const [orgEmail, setOrgEmail] = useState('');
  const [orgPhone, setOrgPhone] = useState('');

  // Receipt verification inputs
  const [rcptAccepted, setRcptAccepted] = useState('');
  const [rcptDamaged, setRcptDamaged] = useState('0');
  const [rcptShortage, setRcptShortage] = useState('0');
  const [rcptNotes, setRcptNotes] = useState('');

  // Distribution log inputs
  const [distQty, setDistQty] = useState('');
  const [distHouseholds, setDistHouseholds] = useState('');

  const sortedBatches = useMemo(() => sortBatchesFEFO(dataset.batches), [dataset.batches]);
  const matchingBatches = sortedBatches.filter((batch) => {
    const item = CATALOG_BY_ID[batch.resourceId];
    return [batch.lotCode, batch.resourceId, item?.name, item?.nameHi].some((name) => name?.toLocaleLowerCase().includes(stockQuery.trim().toLocaleLowerCase()));
  });
  if (stockOrder === 'stock') matchingBatches.sort((a, b) => b.availableQty - a.availableQty);
  const lastPage = Math.max(0, Math.ceil(matchingBatches.length / INVENTORY_PAGE_SIZE) - 1);
  const visiblePage = Math.min(stockPage, lastPage);
  const pageBatches = matchingBatches.slice(visiblePage * INVENTORY_PAGE_SIZE, (visiblePage + 1) * INVENTORY_PAGE_SIZE);
  const selectedCns = useMemo(
    () => dataset.consignments.find((c) => c.consignmentId === selectedCnsId) ?? dataset.consignments[0] ?? null,
    [dataset.consignments, selectedCnsId]
  );

  const downloadFile = (content: string, fileName: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleQrDetected = (token: string, method: 'qr_camera' | 'manual_code') => {
    const found = dataset.consignments.find(
      (c) => c.qrToken === token || c.consignmentId === token
    );
    setQrModal(null);
    if (found) {
      setSelectedCnsId(found.consignmentId);
      setTab('consignments');
      notify(`Matched consignment ${found.consignmentId} via ${method}.`, 'emerald');
    } else {
      notify(`No authorized consignment matched that code.`, 'red');
    }
  };

  const tabs: Array<{ id: NgoTab; label: string }> = [
    { id: 'map', label: hi ? 'क्षेत्र का नक्शा' : 'Operations map' },
    { id: 'inventory', label: `Inventory (${dataset.batches.length})` },
    { id: 'consignments', label: `Consignments (${dataset.consignments.length})` },
    { id: 'distribution', label: `Distribution (${dataset.distributions.length})` },
    { id: 'orgs', label: `Registration (${dataset.organizations.length})` },
    { id: 'exports', label: 'Exports' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--field-ink)] tracking-tight">
            {canOperate ? hi ? 'संगठन का कार्यक्षेत्र' : 'Organization workspace' : hi ? 'संगठन पंजीकरण' : 'Organization registration'}
          </h1>
          <p className="text-sm text-[var(--field-muted)] mt-2">{canOperate ? t(lang, 'warehouseIsolationNote') : hi ? 'राहत कार्यों में भाग लेने के लिए सत्यापन का आवेदन दें।' : 'Apply for verification to take part in coordinated relief operations.'}</p>
        </div>
        {canOperate && <button
          type="button"
          onClick={() => setQrModal({ mode: 'scan' })}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold hover:brightness-105 cursor-pointer"
        >
          <ScanLine className="w-4 h-4" />
          Scan / Lookup QR
        </button>}
      </div>

      {/* Sub-navigation Tabs */}
      {canOperate && <div role="tablist" aria-label={hi ? "संगठन अनुभाग" : "Organization sections"} className="flex flex-wrap gap-1 border-b border-[var(--field-border)] pb-2">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            role="tab"
            type="button"
            aria-selected={activeTab === tb.id}
            onClick={() => setTab(tb.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer field-transition ${
              tab === tb.id
                ? 'bg-[var(--field-active)] text-[var(--field-ink)]'
                : 'text-[var(--field-muted)] hover:bg-[var(--field-surface)] hover:text-[var(--field-ink)]'
            }`}
          >
            {tb.label}
          </button>
        ))}
      </div>}

      {activeTab === 'map' && <section className="space-y-5">
        <dl className="field-inline-counts">
          <div><dd>{dataset.requirements.filter((item) => item.verificationStatus === 'verified').length}</dd><dt>{hi ? 'सत्यापित ज़रूरतें' : 'Verified requirements'}</dt></div>
          <div><dd>{dataset.consignments.length}</dd><dt>{hi ? 'खेप' : 'Consignments'}</dt></div>
          <div><dd>{dataset.centers.length}</dd><dt>{hi ? 'राहत केंद्र' : 'Relief centres'}</dt></div>
        </dl>
        <Suspense fallback={<p role="status">{hi ? 'नक्शा खुल रहा है…' : 'Opening map…'}</p>}><CrisisMap compact /></Suspense>
      </section>}

      {/* TAB 1: Warehouses & FEFO Inventory */}
      {activeTab === 'inventory' && (
        <div className="space-y-5">
          {(mode === 'simulation' || dataset.settings.liveCommitments) && dataset.warehouses.length > 0 && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (savingIntake) return;
                setSavingIntake(true);
                try {
                  const saved = await intakeInventoryBatch({
                    warehouseId: whId || dataset.warehouses[0].warehouseId,
                    resourceId: resId,
                    lotCode,
                    qty: Number(intakeQty),
                    condition,
                    expiryDate: expiryDate || null,
                    medicalAuthorized: medAuth,
                    reason: 'Manual warehouse intake',
                  });
                  if (saved) {
                    setLotCode('');
                    setIntakeQty('');
                  }
                } finally {
                  setSavingIntake(false);
                }
              }}
              className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-4 space-y-3"
            >
              <h2 className="font-display font-semibold text-sm text-[var(--field-ink)] inline-flex items-center gap-1.5">
                <PackagePlus className="w-4 h-4 text-[var(--field-amber)]" />
                Log Warehouse Stock Intake (appends to immutable ledger)
              </h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
                <select
                  aria-label="Warehouse"
                  value={whId || dataset.warehouses[0].warehouseId}
                  onChange={(e) => setWhId(e.target.value)}
                  className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-2.5 py-2 text-[var(--field-ink)]"
                >
                  {dataset.warehouses.map((w) => (
                    <option key={w.warehouseId} value={w.warehouseId}>
                      {w.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Resource"
                  value={resId}
                  onChange={(e) => setResId(e.target.value)}
                  className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-2.5 py-2 text-[var(--field-ink)]"
                >
                  {RESOURCE_CATALOG.map((r) => (
                    <option key={r.resourceId} value={r.resourceId}>
                      {lang === 'hi' ? r.nameHi : r.name}
                    </option>
                  ))}
                </select>
                <input
                  aria-label="Lot code"
                  type="text"
                  required
                  maxLength={80}
                  value={lotCode}
                  onChange={(e) => setLotCode(e.target.value)}
                  placeholder="LOT-001"
                  className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-2.5 py-2 font-mono text-[var(--field-ink)]"
                />
                <input
                  aria-label="Quantity"
                  type="number"
                  required
                  min={1}
                  value={intakeQty}
                  onChange={(e) => setIntakeQty(e.target.value)}
                  className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-2.5 py-2 font-mono text-[var(--field-ink)]"
                />
                <input
                  aria-label="Expiry date"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-2.5 py-2 text-[var(--field-ink)]"
                />
                <button
                  type="submit"
                  disabled={savingIntake}
                  className="bg-[#F4B942] text-[#101C28] font-semibold rounded px-3 py-2 hover:brightness-105 cursor-pointer"
                >
                  {savingIntake ? (hi ? 'सहेजा जा रहा है…' : 'Recording…') : (hi ? 'भंडार प्रविष्टि सहेजें' : 'Record Intake')}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--field-muted)]">
                <label className="inline-flex items-center gap-1.5">
                  <span>Condition:</span>
                  <select
                    value={condition}
                    onChange={(e) => setCondition(e.target.value as BatchCondition)}
                    className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-2 py-0.5 text-[var(--field-ink)]"
                  >
                    <option value="new">New</option>
                    <option value="good">Good</option>
                    <option value="usable_minor_wear">Usable (minor wear)</option>
                  </select>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={medAuth}
                    onChange={(e) => setMedAuth(e.target.checked)}
                    className="accent-[#F4B942]"
                  />
                  <span>Medical cold-chain / pharmacist authorized</span>
                </label>
              </div>
            </form>
          )}

          <div className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--field-border)] text-sm font-display font-semibold text-[var(--field-ink)]">
              {hi ? 'भंडार' : 'Inventory lots'}
            </div>
            {sortedBatches.length > 0 && <div className="flex flex-wrap gap-3 p-3 border-b border-[var(--field-border)]">
              <label className="min-w-0 flex-1">{hi ? 'सामग्री या लॉट खोजें' : 'Search resources or lot codes'}<input type="search" className="field-input block" value={stockQuery} onChange={(event) => { setStockQuery(event.target.value); setStockPage(0); }} /></label>
              <label>{hi ? 'क्रम' : 'Sort by'}<select className="field-input block" value={stockOrder} onChange={(event) => { setStockOrder(event.target.value === 'stock' ? 'stock' : 'expiry'); setStockPage(0); }}><option value="expiry">{hi ? 'समाप्ति तिथि' : 'Earliest expiry'}</option><option value="stock">{hi ? 'उपलब्ध मात्रा' : 'Most available'}</option></select></label>
            </div>}
            {matchingBatches.length === 0 ? (
              <p className="p-6 text-xs text-[var(--field-muted)]">
                {stockQuery.trim() ? hi ? 'खोज से कोई लॉट नहीं मिला।' : 'No lots match your search.' : hi ? 'भंडार में कोई लॉट दर्ज नहीं है।' : 'No inventory lots are recorded.'}
              </p>
            ) : (
              <div className="overflow-x-auto field-scroll">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead>
                    <tr className="bg-[var(--field-bg)] text-[var(--field-muted)] border-b border-[var(--field-border)]">
                      <th className="py-2.5 px-4 font-medium">Lot / Resource</th>
                      <th className="py-2.5 px-3 font-medium text-right">On Hand</th>
                      <th className="py-2.5 px-3 font-medium text-right">Reserved</th>
                      <th className="py-2.5 px-3 font-medium text-right">Available</th>
                      <th className="py-2.5 px-3 font-medium text-right">Dispatched</th>
                      <th className="py-2.5 px-3 font-medium">Expiry / Gate</th>
                      {mode === 'simulation' && <th className="py-2.5 px-4 font-medium">Audit</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2F5F7]/8">
                    {pageBatches.map((b) => {
                      const cat = CATALOG_BY_ID[b.resourceId];
                      const expired = isBatchExpired(b.expiryDate, new Date().toISOString());
                      const needsMed = cat?.requiresMedicalAuth && !b.medicalAuthorized;
                      return (
                        <tr key={b.batchId} className="hover:bg-[var(--field-active)]">
                          <td className="py-2.5 px-4">
                            <details><summary className="font-mono text-[var(--field-ink)]">{b.lotCode}</summary><p>{b.condition.replaceAll('_', ' ')}</p><p>{b.warehouseId}</p></details>
                            <p className="text-[11px] text-[var(--field-muted)]">
                              {cat ? (lang === 'hi' ? cat.nameHi : cat.name) : b.resourceId} ({b.baseUnit})
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[var(--field-ink)]">
                            {formatNumber(b.onHandQty, lang)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[var(--field-muted)]">
                            {formatNumber(b.reservedQty, lang)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-[var(--field-success)]">
                            {formatNumber(b.availableQty, lang)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[var(--field-muted)]">
                            {formatNumber(b.dispatchedQty, lang)}
                          </td>
                          <td className="py-2.5 px-3">
                            {expired ? (
                              <StatusText label="Expired (blocked)" tone="red" icon="block" />
                            ) : needsMed ? (
                              <StatusText label="Unauth medical" tone="amber" icon="shield" />
                            ) : (
                              <span className="font-mono text-[var(--field-muted)]">
                                {b.expiryDate ? b.expiryDate.slice(0, 10) : 'Non-perishable'}
                              </span>
                            )}
                          </td>
                          {mode === 'simulation' && (
                            <td className="py-2.5 px-4">
                              <button
                                type="button"
                                onClick={() =>
                                  adjustInventoryBatch(b.batchId, 25, 'Physical cycle count +25')
                                }
                                className="text-[11px] text-[var(--field-amber)] hover:underline cursor-pointer"
                              >
                                +25 audit
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {lastPage > 0 && <div className="flex justify-between items-center p-3 gap-2">
              <button type="button" className="field-button disabled:opacity-40" disabled={visiblePage === 0} onClick={() => setStockPage(visiblePage - 1)}>{hi ? 'पिछला' : 'Previous'}</button>
              <span className="text-sm" aria-live="polite">{visiblePage + 1} / {lastPage + 1}</span>
              <button type="button" className="field-button disabled:opacity-40" disabled={visiblePage === lastPage} onClick={() => setStockPage(visiblePage + 1)}>{hi ? 'अगला' : 'Next'}</button>
            </div>}
          </div>
        </div>
      )}

      {/* TAB 2: Consignments, Opaque QR & 15-Step Lifecycle */}
      {activeTab === 'consignments' && (
        <div className="space-y-5">
          {/* Active reservations ready to dispatch */}
          {mode === 'simulation' &&
            dataset.reservations.some((r) => r.reservedQty > r.dispatchedQty) && (
              <div className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-4 space-y-2.5">
                <h2 className="font-display font-semibold text-sm text-[var(--field-ink)] inline-flex items-center gap-1.5">
                  <Truck className="w-4 h-4 text-[var(--field-muted)]" />
                  Active Reservations Ready for Dispatch
                </h2>
                <div className="flex flex-wrap gap-2">
                  {dataset.reservations
                    .filter((r) => r.reservedQty > r.dispatchedQty)
                    .slice(0, 4)
                    .map((r) => {
                      const rem = r.reservedQty - r.dispatchedQty;
                      const req = dataset.requirements.find((q) => q.requirementId === r.requirementId);
                      const z = dataset.zones.find((zn) => zn.zoneId === req?.zoneId);
                      return (
                        <button
                          key={r.reservationId}
                          type="button"
                          onClick={() => {
                            const res = createConsignmentFromReservation({
                              reservationId: r.reservationId,
                              destinationType: 'relief_center',
                              destinationId: dataset.centers[0]?.centerId ?? 'ctr_1',
                              destinationName: z?.name ?? 'District Relief Point',
                              destinationZoneId: req?.zoneId ?? 'sim_z01',
                              qty: rem,
                              vehicleInfo: 'TN-49-RG-402',
                            });
                            if (res.consignment) setSelectedCnsId(res.consignment.consignmentId);
                          }}
                          className="px-3 py-1.5 rounded-md bg-[var(--field-bg)] border border-[var(--field-border)] text-xs text-[var(--field-ink)] hover:border-[var(--field-amber)] cursor-pointer tabular-nums"
                        >
                          + Dispatch {rem} ({r.reservationId.slice(0, 12)})
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

          <div className="grid lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 space-y-2">
              {dataset.consignments.map((c) => {
                const active = selectedCns?.consignmentId === c.consignmentId;
                return (
                  <button
                    key={c.consignmentId}
                    type="button"
                    onClick={() => {
                      setSelectedCnsId(c.consignmentId);
                      setRcptAccepted(String(c.dispatchedQty));
                      setRcptDamaged('0');
                      setRcptShortage('0');
                    }}
                    className={`w-full text-left p-3.5 rounded-md border field-transition cursor-pointer space-y-1 ${
                      active
                        ? 'bg-[var(--field-active)] border-[var(--field-amber)]'
                        : 'bg-[var(--field-surface)] border-[var(--field-border)] hover:bg-[var(--field-active)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-[var(--field-ink)]">{c.consignmentId}</span>
                      <StatusText
                        label={c.status.replace(/_/g, ' ')}
                        tone={
                          c.status === 'received_accepted' || c.status === 'closed'
                            ? 'emerald'
                            : c.status === 'received_with_discrepancy'
                              ? 'red'
                              : c.status === 'in_transit' || c.status === 'arrived'
                                ? 'amber'
                                : 'sky'
                        }
                        icon={c.status === 'in_transit' ? 'truck' : 'clock'}
                      />
                    </div>
                    <p className="text-xs text-[var(--field-muted)]">
                      {c.destinationName} ({c.destinationType.replace(/_/g, ' ')})
                    </p>
                    <p className="text-[11px] font-mono text-[var(--field-amber)] tabular-nums">
                      Dispatched {c.dispatchedQty} · Accepted {c.acceptedQty} {c.baseUnit}
                    </p>
                  </button>
                );
              })}
              {dataset.consignments.length === 0 && (
                <p className="text-xs text-[var(--field-muted)] p-4 bg-[var(--field-surface)] rounded-md">
                  No consignments yet.
                </p>
              )}
            </div>

            <div className="lg:col-span-7 bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-5 space-y-4">
              {selectedCns ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-mono text-[var(--field-amber)]">{selectedCns.qrToken}</p>
                      <h3 className="font-display font-semibold text-base text-[var(--field-ink)] mt-0.5">
                        {selectedCns.consignmentId} → {selectedCns.destinationName}
                      </h3>
                      <p className="text-xs text-[var(--field-muted)] mt-0.5">
                        Tier: <strong className="text-[var(--field-ink)]">{selectedCns.destinationType}</strong>
                        {selectedCns.destinationType === 'warehouse'
                          ? ' (staging only — does NOT inflate community delivered D)'
                          : ' (last-mile delivery — reconciles directly to D)'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setQrModal({ mode: 'generate', consignment: selectedCns })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--field-border)] text-xs text-[var(--field-ink)] hover:bg-[var(--field-active)] cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5 text-[var(--field-amber)]" />
                      Show QR Label
                    </button>
                  </div>

                  {/* 15-Step Lifecycle Progress */}
                  {(() => {
                    const step = consignmentStepNumber(
                      selectedCns.status,
                      selectedCns.distributedQty,
                      selectedCns.acceptedQty,
                      Boolean(selectedCns.discrepancyResolved)
                    );
                    return (
                      <div className="space-y-2">
                        <h4 className="font-semibold">{hi ? 'खेप की प्रगति' : 'Consignment timeline'}</h4>
                        <ol className="field-timeline">
                          {LIFECYCLE_15_STEPS.map((milestone) => (
                            <li key={milestone.step} aria-current={milestone.step === step ? 'step' : undefined} data-state={milestone.step === step ? 'current' : milestone.step < step ? 'complete' : 'pending'}>
                              <span>{milestone[lang]}</span>
                              <small>{milestone.step === step ? hi ? 'वर्तमान' : 'Current' : milestone.step < step ? hi ? 'पूर्ण' : 'Complete' : hi ? 'बाकी' : 'Pending'}</small>
                            </li>
                          ))}
                        </ol>
                      </div>
                    );
                  })()}

                  {/* Transition Actions */}
                  {mode === 'simulation' && (
                    <div className="pt-3 border-t border-[var(--field-border)] space-y-3">
                      <div className="flex flex-wrap gap-2">
                        {selectedCns.status === 'created' && (
                          <button
                            type="button"
                            onClick={() =>
                              advanceConsignmentStatus({
                                consignmentId: selectedCns.consignmentId,
                                nextStatus: 'dispatch_approved',
                              })
                            }
                            className="px-3 py-1.5 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold cursor-pointer"
                          >
                            Approve Dispatch
                          </button>
                        )}
                        {selectedCns.status === 'dispatch_approved' && (
                          <button
                            type="button"
                            onClick={() =>
                              advanceConsignmentStatus({
                                consignmentId: selectedCns.consignmentId,
                                nextStatus: 'in_transit',
                              })
                            }
                            className="px-3 py-1.5 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold cursor-pointer"
                          >
                            Mark In Transit
                          </button>
                        )}
                        {selectedCns.status === 'in_transit' && (
                          <button
                            type="button"
                            onClick={() => {
                              advanceConsignmentStatus({
                                consignmentId: selectedCns.consignmentId,
                                nextStatus: 'arrived',
                              });
                              setRcptAccepted(String(selectedCns.dispatchedQty));
                            }}
                            className="px-3 py-1.5 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold cursor-pointer"
                          >
                            Acknowledge Arrival
                          </button>
                        )}
                      </div>

                      {selectedCns.status === 'arrived' && (
                        <div className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded p-3 space-y-2.5 text-xs">
                          <p className="font-medium text-[var(--field-ink)]">
                            Verify Receipt (accepted + damaged + shortage MUST equal {selectedCns.dispatchedQty})
                          </p>
                          <div className="grid grid-cols-3 gap-2">
                            <label>
                              <span className="block text-[11px] text-[var(--field-muted)]">Accepted</span>
                              <input
                                type="number"
                                min={0}
                                value={rcptAccepted}
                                onChange={(e) => setRcptAccepted(e.target.value)}
                                className="w-full bg-[var(--field-surface)] border border-[var(--field-border)] rounded px-2 py-1 font-mono text-[var(--field-ink)]"
                              />
                            </label>
                            <label>
                              <span className="block text-[11px] text-[var(--field-muted)]">Damaged</span>
                              <input
                                type="number"
                                min={0}
                                value={rcptDamaged}
                                onChange={(e) => setRcptDamaged(e.target.value)}
                                className="w-full bg-[var(--field-surface)] border border-[var(--field-border)] rounded px-2 py-1 font-mono text-[var(--field-ink)]"
                              />
                            </label>
                            <label>
                              <span className="block text-[11px] text-[var(--field-muted)]">Shortage</span>
                              <input
                                type="number"
                                min={0}
                                value={rcptShortage}
                                onChange={(e) => setRcptShortage(e.target.value)}
                                className="w-full bg-[var(--field-surface)] border border-[var(--field-border)] rounded px-2 py-1 font-mono text-[var(--field-ink)]"
                              />
                            </label>
                          </div>
                          <input
                            type="text"
                            placeholder="Optional handover / discrepancy note"
                            value={rcptNotes}
                            onChange={(e) => setRcptNotes(e.target.value)}
                            className="w-full bg-[var(--field-surface)] border border-[var(--field-border)] rounded px-2.5 py-1.5 text-[var(--field-ink)]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const acc = Number(rcptAccepted) || 0;
                              const dmg = Number(rcptDamaged) || 0;
                              const sht = Number(rcptShortage) || 0;
                              const res = advanceConsignmentStatus({
                                consignmentId: selectedCns.consignmentId,
                                nextStatus:
                                  dmg > 0 || sht > 0 ? 'received_with_discrepancy' : 'received_accepted',
                                acceptedQty: acc,
                                damagedQty: dmg,
                                shortageQty: sht,
                                notes: rcptNotes,
                              });
                              if (!res.ok && res.error) notify(res.error, 'red');
                            }}
                            className="px-3.5 py-1.5 rounded bg-[#32B88A] text-[#101C28] font-semibold cursor-pointer"
                          >
                            Confirm Verified Receipt
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-[var(--field-muted)]">Select a consignment to inspect lifecycle details.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Last-Mile Distribution (Zero Survivor PII) */}
      {activeTab === 'distribution' && (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3 tabular-nums">
            <div className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-4">
              <p className="text-xs text-[var(--field-muted)]">Warehouse Staging Receipts (NOT counted in D)</p>
              <p className="font-mono text-2xl font-semibold text-[var(--field-muted)] mt-1">
                {formatNumber(metrics.warehouseReceiptQty, lang)}
              </p>
            </div>
            <div className="bg-[var(--field-surface)] border border-[var(--field-success)] rounded-md p-4">
              <p className="text-xs text-[var(--field-success)]">Verified Last-Mile Community Distribution</p>
              <p className="font-mono text-2xl font-semibold text-[var(--field-success)] mt-1">
                {formatNumber(metrics.communityDistributedQty, lang)}
              </p>
            </div>
          </div>

          {mode === 'simulation' && (
            <div className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-4 space-y-3">
              <h2 className="font-display font-semibold text-sm text-[var(--field-ink)]">
                Log Aggregate Household Distribution (Zero Survivor PII)
              </h2>
              <div className="flex flex-wrap items-end gap-2.5 text-xs">
                <label>
                  <span className="block text-[var(--field-muted)] mb-1">Units distributed</span>
                  <input
                    type="number"
                    min={1}
                    value={distQty}
                    onChange={(e) => setDistQty(e.target.value)}
                    className="w-28 bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-2.5 py-1.5 font-mono text-[var(--field-ink)]"
                  />
                </label>
                <label>
                  <span className="block text-[var(--field-muted)] mb-1">Households reached</span>
                  <input
                    type="number"
                    min={1}
                    value={distHouseholds}
                    onChange={(e) => setDistHouseholds(e.target.value)}
                    className="w-28 bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-2.5 py-1.5 font-mono text-[var(--field-ink)]"
                  />
                </label>
                {dataset.consignments
                  .filter((c) => c.acceptedQty > c.distributedQty && c.destinationType !== 'warehouse')
                  .slice(0, 2)
                  .map((c) => (
                    <button
                      key={c.consignmentId}
                      type="button"
                      onClick={() => {
                        const res = recordDistribution({
                          consignmentId: c.consignmentId,
                          distributedQty: Math.min(Number(distQty) || 1, c.acceptedQty - c.distributedQty),
                          beneficiaryHouseholdsCount: Number(distHouseholds) || 1,
                          locationTier: 'relief_center',
                        });
                        if (!res.ok && res.error) notify(res.error, 'red');
                      }}
                      className="px-3 py-1.5 rounded bg-[#32B88A] text-[#101C28] font-semibold cursor-pointer"
                    >
                      Distribute from {c.consignmentId} ({c.acceptedQty - c.distributedQty} left)
                    </button>
                  ))}
              </div>
            </div>
          )}

          <div className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md overflow-hidden">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="bg-[var(--field-bg)] text-[var(--field-muted)] border-b border-[var(--field-border)]">
                  <th className="py-2.5 px-4">Event</th>
                  <th className="py-2.5 px-3">Consignment</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-3 text-right">Households</th>
                  <th className="py-2.5 px-4">Recorded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F5F7]/8">
                {dataset.distributions.map((d) => (
                  <tr key={d.distributionId}>
                    <td className="py-2.5 px-4 font-mono text-[var(--field-ink)]">{d.distributionId}</td>
                    <td className="py-2.5 px-3 font-mono text-[var(--field-muted)]">{d.consignmentId}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-[var(--field-success)]">
                      {d.distributedQty} {d.baseUnit}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-[var(--field-ink)]">
                      {d.beneficiaryHouseholdsCount}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[var(--field-muted)]">
                      {formatDateTime(d.createdAt, lang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: Organizations & Onboarding */}
      {activeTab === 'orgs' && mode === 'live' && !authUser && (
        <section className="field-empty"><h2>{hi ? 'पंजीकरण के लिए साइन इन करें' : 'Sign in to register'}</h2><button type="button" className="field-button field-primary" onClick={() => void handleSignIn()}>{t(lang, 'signIn')}</button></section>
      )}
      {activeTab === 'orgs' && (mode === 'simulation' || authUser) && (
        <div className="grid lg:grid-cols-12 gap-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!orgName.trim() || !regNum.trim()) return;
              try { await submitOrgApplication({
                orgName: orgName.trim(),
                orgType,
                registrationNumber: regNum.trim(),
                operatingDistricts: orgDistricts.split(',').map((s) => s.trim()).filter(Boolean),
                contactEmail: orgEmail.trim(),
                contactPhone: orgPhone.trim(),
              });
                setOrgName('');
                setRegNum('');
              } catch {
                notify(hi ? 'आवेदन नहीं भेजा गया। फिर कोशिश करें।' : 'The application could not be submitted. Try again.', 'red');
              }
            }}
            className="lg:col-span-5 bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-5 space-y-3 text-xs h-fit"
          >
            <h2 className="font-display font-semibold text-sm text-[var(--field-ink)] inline-flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-[var(--field-amber)]" />
              {hi ? 'सत्यापन का आवेदन दें' : 'Apply for verification'}
            </h2>
            <p className="text-[11px] text-[var(--field-muted)]">
              {hi ? 'राहत कार्यों में शामिल होने से पहले आपका आवेदन जाँचा जाएगा।' : 'Your application will be reviewed before you can join relief operations.'}
            </p>
            <input
              required
              aria-label="Organization name"
              placeholder="Organization name"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-3 py-2 text-[var(--field-ink)]"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Organization type"
                value={orgType}
                onChange={(e) => setOrgType(e.target.value as OrgType)}
                className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-2.5 py-2 text-[var(--field-ink)]"
              >
                <option value="ngo">NGO / Trust</option>
                <option value="ddma_govt">DDMA / Govt</option>
                <option value="municipal">Municipal Body</option>
                <option value="supplier">Supplier</option>
              </select>
              <input
                required
                aria-label="Registration number"
                placeholder={hi ? "पंजीकरण संख्या" : "Registration number"}
                value={regNum}
                onChange={(e) => setRegNum(e.target.value)}
                className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-2.5 py-2 font-mono text-[var(--field-ink)]"
              />
            </div>
            <input
              aria-label="Operating districts"
              placeholder="Districts (comma-separated)"
              value={orgDistricts}
              onChange={(e) => setOrgDistricts(e.target.value)}
              className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-3 py-2 text-[var(--field-ink)]"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="email"
                aria-label="Contact email"
                placeholder="ops@org.in"
                value={orgEmail}
                onChange={(e) => setOrgEmail(e.target.value)}
                className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-2.5 py-2 text-[var(--field-ink)]"
              />
              <input
                aria-label="Contact phone"
                placeholder="+91 98..."
                value={orgPhone}
                onChange={(e) => setOrgPhone(e.target.value)}
                className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-2.5 py-2 text-[var(--field-ink)]"
              />
            </div>
            <button
              type="submit" disabled={mode === 'live' && !dataset.settings.orgOnboarding}
              className="w-full px-4 py-2 rounded bg-[#F4B942] text-[#101C28] font-semibold cursor-pointer"
            >
              {hi ? 'सत्यापन का आवेदन भेजें' : 'Submit Verification Application'}
            </button>
            {mode === 'live' && !dataset.settings.orgOnboarding && <p>{hi ? 'संगठन के आवेदन अभी बंद हैं।' : 'Organization applications are currently closed.'}</p>}
          </form>

          <div className="lg:col-span-7 space-y-2.5">
            {dataset.orgApplications.map((application) => (
              <div key={`application-${application.appId}`} className="field-empty">
                <strong>{application.orgName}</strong>
                <StatusText label={application.status.replace(/_/g, ' ')} tone={application.status === 'approved' ? 'emerald' : 'amber'} />
              </div>
            ))}
            {dataset.organizations.map((o) => (
              <div
                key={`organization-${o.orgId}`}
                className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-4 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <p className="font-semibold text-sm text-[var(--field-ink)]">{o.name}</p>
                  <p className="text-[var(--field-muted)] font-mono">
                    {o.orgType} · {o.registrationNumber} · {o.operatingDistricts.join(', ')}
                  </p>
                </div>
                <StatusText
                  label={o.verificationStatus.replace(/_/g, ' ')}
                  tone={
                    o.verificationStatus === 'verified'
                      ? 'emerald'
                      : o.verificationStatus === 'pending_verification'
                        ? 'amber'
                        : 'red'
                  }
                  icon={o.verificationStatus === 'verified' ? 'check' : 'warn'}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: Humanitarian Interop Exports */}
      {activeTab === 'exports' && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              title: 'Requirements CSV',
              desc: 'Formula-injection safe R, D, C, U snapshot per zone.',
              action: () => {
                if (!dataset.incident) return;
                downloadFile(
                  exportRequirementsCsv(dataset.requirements, dataset.zones, dataset.incident),
                  'reliefgrid-requirements.csv',
                  'text/csv;charset=utf-8'
                );
              },
            },
            {
              title: 'UN OCHA 3W/4W CSV',
              desc: 'Who-What-Where-When humanitarian coordination export.',
              action: () => {
                if (!dataset.incident) return;
                downloadFile(
                  exportOcha3w4wCsv({
                    incident: dataset.incident,
                    organizations: dataset.organizations,
                    zones: dataset.zones,
                    distributions: dataset.distributions,
                    consignments: dataset.consignments,
                  }),
                  'reliefgrid-ocha-3w4w.csv',
                  'text/csv;charset=utf-8'
                );
              },
            },
            {
              title: 'Public GeoJSON',
              desc: 'Zone polygons + public centres (sensitive shelters stripped).',
              action: () => {
                if (!dataset.incident) return;
                downloadFile(
                  JSON.stringify(
                    exportPublicGeoJson({
                      incident: dataset.incident,
                      zones: dataset.zones,
                      centers: dataset.centers,
                      requirements: dataset.requirements,
                      includeRestricted: false,
                    }),
                    null,
                    2
                  ),
                  'reliefgrid-public.geojson',
                  'application/geo+json'
                );
              },
            },
            {
              title: 'Structured JSON',
              desc: 'Incident, zones, verified demand & authoritative KPIs.',
              action: () =>
                downloadFile(
                  JSON.stringify(
                    {
                      isSimulation: dataset.isSimulation,
                      incident: dataset.incident,
                      metrics,
                      requirements: dataset.requirements,
                    },
                    null,
                    2
                  ),
                  'reliefgrid-snapshot.json',
                  'application/json'
                ),
            },
          ].map((ex) => (
            <div
              key={ex.title}
              className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-4 flex flex-col justify-between gap-3"
            >
              <div>
                <h3 className="font-display font-semibold text-sm text-[var(--field-ink)]">{ex.title}</h3>
                <p className="text-xs text-[var(--field-muted)] mt-1">{ex.desc}</p>
              </div>
              <button
                type="button"
                disabled={!dataset.incident}
                onClick={ex.action}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-[var(--field-active)] border border-[var(--field-border)] text-xs font-medium text-[var(--field-ink)] hover:bg-[var(--field-inset)] disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[var(--field-success)]" />
                Download
              </button>
            </div>
          ))}
        </div>
      )}

      {qrModal && (
        <QrConsignmentModal
          mode={qrModal.mode}
          consignment={qrModal.consignment}
          onClose={() => setQrModal(null)}
          onDetectedToken={handleQrDetected}
        />
      )}
    </div>
  );
}
