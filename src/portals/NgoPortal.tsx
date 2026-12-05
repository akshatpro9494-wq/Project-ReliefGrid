import { useMemo, useState } from 'react';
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

type NgoTab = 'inventory' | 'consignments' | 'distribution' | 'orgs' | 'exports';

export function NgoPortal() {
  const {
    lang,
    mode,
    dataset,
    metrics,
    submitOrgApplication,
    intakeInventoryBatch,
    adjustInventoryBatch,
    createConsignmentFromReservation,
    advanceConsignmentStatus,
    recordDistribution,
    notify,
  } = useReliefGrid();

  const [tab, setTab] = useState<NgoTab>('inventory');
  const [qrModal, setQrModal] = useState<{ mode: 'generate' | 'scan'; consignment?: Consignment } | null>(null);
  const [selectedCnsId, setSelectedCnsId] = useState<string | null>(null);

  // Stock Intake form
  const [whId, setWhId] = useState(dataset.warehouses[0]?.warehouseId ?? '');
  const [resId, setResId] = useState(RESOURCE_CATALOG[0].resourceId);
  const [lotCode, setLotCode] = useState('LOT-NEW-01');
  const [intakeQty, setIntakeQty] = useState('200');
  const [condition, setCondition] = useState<BatchCondition>('new');
  const [expiryDate, setExpiryDate] = useState('');
  const [medAuth, setMedAuth] = useState(false);

  // Org Onboarding form
  const [orgName, setOrgName] = useState('');
  const [orgType, setOrgType] = useState<OrgType>('ngo');
  const [regNum, setRegNum] = useState('');
  const [orgDistricts, setOrgDistricts] = useState('Thanjavur');
  const [orgEmail, setOrgEmail] = useState('');
  const [orgPhone, setOrgPhone] = useState('');

  // Receipt verification inputs
  const [rcptAccepted, setRcptAccepted] = useState('');
  const [rcptDamaged, setRcptDamaged] = useState('0');
  const [rcptShortage, setRcptShortage] = useState('0');
  const [rcptNotes, setRcptNotes] = useState('');

  // Distribution log inputs
  const [distQty, setDistQty] = useState('50');
  const [distHouseholds, setDistHouseholds] = useState('25');

  const sortedBatches = useMemo(() => sortBatchesFEFO(dataset.batches), [dataset.batches]);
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
      notify(`No authorized consignment found for '${token}'.`, 'red');
    }
  };

  const tabs: Array<{ id: NgoTab; label: string }> = [
    { id: 'inventory', label: `FEFO Inventory (${dataset.batches.length})` },
    { id: 'consignments', label: `Consignments & QR (${dataset.consignments.length})` },
    { id: 'distribution', label: `Last-Mile (${dataset.distributions.length})` },
    { id: 'orgs', label: `Orgs & Onboarding (${dataset.organizations.length})` },
    { id: 'exports', label: 'Exports & 3W/4W' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F2F5F7] tracking-tight">
            {t(lang, 'navNgo')} Portal
          </h1>
          <p className="text-xs text-[#B6C3CE] mt-1">{t(lang, 'warehouseIsolationNote')}</p>
        </div>
        <button
          type="button"
          onClick={() => setQrModal({ mode: 'scan' })}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold hover:brightness-105 cursor-pointer"
        >
          <ScanLine className="w-4 h-4" />
          Scan / Lookup QR
        </button>
      </div>

      {/* Sub-navigation Tabs */}
      <div role="tablist" aria-label="NGO operations sections" className="flex flex-wrap gap-1 border-b border-[#F2F5F7]/12 pb-2">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            role="tab"
            type="button"
            aria-selected={tab === tb.id}
            onClick={() => setTab(tb.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer cc-transition ${
              tab === tb.id
                ? 'bg-[#25394A] text-[#F2F5F7]'
                : 'text-[#B6C3CE] hover:bg-[#1B2C3B] hover:text-[#F2F5F7]'
            }`}
          >
            {tb.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Warehouses & FEFO Inventory */}
      {tab === 'inventory' && (
        <div className="space-y-5">
          {mode === 'simulation' && dataset.warehouses.length > 0 && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                intakeInventoryBatch({
                  warehouseId: whId || dataset.warehouses[0].warehouseId,
                  resourceId: resId,
                  lotCode: lotCode || 'LOT-STD',
                  qty: Math.max(1, Number(intakeQty) || 1),
                  condition,
                  expiryDate: expiryDate || null,
                  medicalAuthorized: medAuth,
                  reason: 'Manual warehouse intake',
                });
                setLotCode(`LOT-${Math.floor(100 + Math.random() * 899)}`);
              }}
              className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 space-y-3"
            >
              <h2 className="font-display font-semibold text-sm text-[#F2F5F7] inline-flex items-center gap-1.5">
                <PackagePlus className="w-4 h-4 text-[#F4B942]" />
                Log Warehouse Stock Intake (appends to immutable ledger)
              </h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
                <select
                  aria-label="Warehouse"
                  value={whId || dataset.warehouses[0].warehouseId}
                  onChange={(e) => setWhId(e.target.value)}
                  className="bg-[#101C28] border border-[#F2F5F7]/15 rounded px-2.5 py-2 text-[#F2F5F7]"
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
                  className="bg-[#101C28] border border-[#F2F5F7]/15 rounded px-2.5 py-2 text-[#F2F5F7]"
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
                  value={lotCode}
                  onChange={(e) => setLotCode(e.target.value)}
                  placeholder="LOT-001"
                  className="bg-[#101C28] border border-[#F2F5F7]/15 rounded px-2.5 py-2 font-mono text-[#F2F5F7]"
                />
                <input
                  aria-label="Quantity"
                  type="number"
                  min={1}
                  value={intakeQty}
                  onChange={(e) => setIntakeQty(e.target.value)}
                  className="bg-[#101C28] border border-[#F2F5F7]/15 rounded px-2.5 py-2 font-mono text-[#F2F5F7]"
                />
                <input
                  aria-label="Expiry date"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="bg-[#101C28] border border-[#F2F5F7]/15 rounded px-2.5 py-2 text-[#F2F5F7]"
                />
                <button
                  type="submit"
                  className="bg-[#F4B942] text-[#101C28] font-semibold rounded px-3 py-2 hover:brightness-105 cursor-pointer"
                >
                  Record Intake
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#B6C3CE]">
                <label className="inline-flex items-center gap-1.5">
                  <span>Condition:</span>
                  <select
                    value={condition}
                    onChange={(e) => setCondition(e.target.value as BatchCondition)}
                    className="bg-[#101C28] border border-[#F2F5F7]/15 rounded px-2 py-0.5 text-[#F2F5F7]"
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

          <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#F2F5F7]/10 text-sm font-display font-semibold text-[#F2F5F7]">
              FEFO-Sorted Inventory Lots (Earliest Expiry First)
            </div>
            {sortedBatches.length === 0 ? (
              <p className="p-6 text-xs text-[#B6C3CE]">
                No inventory lots loaded in {mode === 'live' ? 'Live Firebase' : 'this view'}.
              </p>
            ) : (
              <div className="overflow-x-auto cc-scroll">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead>
                    <tr className="bg-[#101C28]/70 text-[#B6C3CE] border-b border-[#F2F5F7]/10">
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
                    {sortedBatches.map((b) => {
                      const cat = CATALOG_BY_ID[b.resourceId];
                      const expired = isBatchExpired(b.expiryDate, new Date().toISOString());
                      const needsMed = cat?.requiresMedicalAuth && !b.medicalAuthorized;
                      return (
                        <tr key={b.batchId} className="hover:bg-[#25394A]/40">
                          <td className="py-2.5 px-4">
                            <p className="font-mono text-[#F2F5F7]">{b.lotCode}</p>
                            <p className="text-[11px] text-[#B6C3CE]">
                              {cat ? (lang === 'hi' ? cat.nameHi : cat.name) : b.resourceId} ({b.baseUnit})
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#F2F5F7]">
                            {formatNumber(b.onHandQty, lang)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#7DD3FC]">
                            {formatNumber(b.reservedQty, lang)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#32B88A]">
                            {formatNumber(b.availableQty, lang)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#B6C3CE]">
                            {formatNumber(b.dispatchedQty, lang)}
                          </td>
                          <td className="py-2.5 px-3">
                            {expired ? (
                              <StatusText label="Expired (blocked)" tone="red" icon="block" />
                            ) : needsMed ? (
                              <StatusText label="Unauth medical" tone="amber" icon="shield" />
                            ) : (
                              <span className="font-mono text-[#B6C3CE]">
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
                                className="text-[11px] text-[#F4B942] hover:underline cursor-pointer"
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
          </div>
        </div>
      )}

      {/* TAB 2: Consignments, Opaque QR & 15-Step Lifecycle */}
      {tab === 'consignments' && (
        <div className="space-y-5">
          {/* Active reservations ready to dispatch */}
          {mode === 'simulation' &&
            dataset.reservations.some((r) => r.reservedQty > r.dispatchedQty) && (
              <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 space-y-2.5">
                <h2 className="font-display font-semibold text-sm text-[#F2F5F7] inline-flex items-center gap-1.5">
                  <Truck className="w-4 h-4 text-[#7DD3FC]" />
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
                          className="px-3 py-1.5 rounded-md bg-[#101C28] border border-[#F2F5F7]/15 text-xs text-[#F2F5F7] hover:border-[#F4B942]/60 cursor-pointer tabular-nums"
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
                    className={`w-full text-left p-3.5 rounded-lg border cc-transition cursor-pointer space-y-1 ${
                      active
                        ? 'bg-[#25394A] border-[#F4B942]/60'
                        : 'bg-[#1B2C3B] border-[#F2F5F7]/12 hover:bg-[#25394A]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-[#F2F5F7]">{c.consignmentId}</span>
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
                    <p className="text-xs text-[#B6C3CE]">
                      {c.destinationName} ({c.destinationType.replace(/_/g, ' ')})
                    </p>
                    <p className="text-[11px] font-mono text-[#F4B942] tabular-nums">
                      Dispatched {c.dispatchedQty} · Accepted {c.acceptedQty} {c.baseUnit}
                    </p>
                  </button>
                );
              })}
              {dataset.consignments.length === 0 && (
                <p className="text-xs text-[#B6C3CE] p-4 bg-[#1B2C3B] rounded-lg">
                  No consignments yet.
                </p>
              )}
            </div>

            <div className="lg:col-span-7 bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-5 space-y-4">
              {selectedCns ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-mono text-[#F4B942]">{selectedCns.qrToken}</p>
                      <h3 className="font-display font-semibold text-base text-[#F2F5F7] mt-0.5">
                        {selectedCns.consignmentId} → {selectedCns.destinationName}
                      </h3>
                      <p className="text-xs text-[#B6C3CE] mt-0.5">
                        Tier: <strong className="text-[#F2F5F7]">{selectedCns.destinationType}</strong>
                        {selectedCns.destinationType === 'warehouse'
                          ? ' (staging only — does NOT inflate community delivered D)'
                          : ' (last-mile delivery — reconciles directly to D)'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setQrModal({ mode: 'generate', consignment: selectedCns })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#F2F5F7]/20 text-xs text-[#F2F5F7] hover:bg-[#25394A] cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5 text-[#F4B942]" />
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
                        <p className="text-xs font-medium text-[#B6C3CE] tabular-nums">
                          15-Step Physical Lifecycle: Step {step} of 15
                        </p>
                        <div className="grid grid-cols-5 sm:grid-cols-5 gap-1">
                          {LIFECYCLE_15_STEPS.map((s) => (
                            <div
                              key={s.step}
                              className={`p-1.5 rounded text-[10px] border truncate ${
                                s.step <= step
                                  ? 'bg-[#32B88A]/15 border-[#32B88A]/45 text-[#F2F5F7]'
                                  : 'bg-[#101C28] border-[#F2F5F7]/8 text-[#B6C3CE]/60'
                              }`}
                              title={`${s.step}. ${s[lang]}`}
                            >
                              <span className="font-mono">{s.step}.</span> {s[lang]}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Transition Actions */}
                  {mode === 'simulation' && (
                    <div className="pt-3 border-t border-[#F2F5F7]/10 space-y-3">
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
                        <div className="bg-[#101C28] border border-[#F2F5F7]/12 rounded p-3 space-y-2.5 text-xs">
                          <p className="font-medium text-[#F2F5F7]">
                            Verify Receipt (accepted + damaged + shortage MUST equal {selectedCns.dispatchedQty})
                          </p>
                          <div className="grid grid-cols-3 gap-2">
                            <label>
                              <span className="block text-[11px] text-[#B6C3CE]">Accepted</span>
                              <input
                                type="number"
                                min={0}
                                value={rcptAccepted}
                                onChange={(e) => setRcptAccepted(e.target.value)}
                                className="w-full bg-[#1B2C3B] border border-[#F2F5F7]/15 rounded px-2 py-1 font-mono text-[#F2F5F7]"
                              />
                            </label>
                            <label>
                              <span className="block text-[11px] text-[#B6C3CE]">Damaged</span>
                              <input
                                type="number"
                                min={0}
                                value={rcptDamaged}
                                onChange={(e) => setRcptDamaged(e.target.value)}
                                className="w-full bg-[#1B2C3B] border border-[#F2F5F7]/15 rounded px-2 py-1 font-mono text-[#F2F5F7]"
                              />
                            </label>
                            <label>
                              <span className="block text-[11px] text-[#B6C3CE]">Shortage</span>
                              <input
                                type="number"
                                min={0}
                                value={rcptShortage}
                                onChange={(e) => setRcptShortage(e.target.value)}
                                className="w-full bg-[#1B2C3B] border border-[#F2F5F7]/15 rounded px-2 py-1 font-mono text-[#F2F5F7]"
                              />
                            </label>
                          </div>
                          <input
                            type="text"
                            placeholder="Optional handover / discrepancy note"
                            value={rcptNotes}
                            onChange={(e) => setRcptNotes(e.target.value)}
                            className="w-full bg-[#1B2C3B] border border-[#F2F5F7]/15 rounded px-2.5 py-1.5 text-[#F2F5F7]"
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
                <p className="text-xs text-[#B6C3CE]">Select a consignment to inspect lifecycle details.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Last-Mile Distribution (Zero Survivor PII) */}
      {tab === 'distribution' && (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3 tabular-nums">
            <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4">
              <p className="text-xs text-[#B6C3CE]">Warehouse Staging Receipts (NOT counted in D)</p>
              <p className="font-mono text-2xl font-semibold text-[#7DD3FC] mt-1">
                {formatNumber(metrics.warehouseReceiptQty, lang)}
              </p>
            </div>
            <div className="bg-[#1B2C3B] border border-[#32B88A]/35 rounded-lg p-4">
              <p className="text-xs text-[#32B88A]">Verified Last-Mile Community Distribution</p>
              <p className="font-mono text-2xl font-semibold text-[#32B88A] mt-1">
                {formatNumber(metrics.communityDistributedQty, lang)}
              </p>
            </div>
          </div>

          {mode === 'simulation' && (
            <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 space-y-3">
              <h2 className="font-display font-semibold text-sm text-[#F2F5F7]">
                Log Aggregate Household Distribution (Zero Survivor PII)
              </h2>
              <div className="flex flex-wrap items-end gap-2.5 text-xs">
                <label>
                  <span className="block text-[#B6C3CE] mb-1">Units distributed</span>
                  <input
                    type="number"
                    min={1}
                    value={distQty}
                    onChange={(e) => setDistQty(e.target.value)}
                    className="w-28 bg-[#101C28] border border-[#F2F5F7]/15 rounded px-2.5 py-1.5 font-mono text-[#F2F5F7]"
                  />
                </label>
                <label>
                  <span className="block text-[#B6C3CE] mb-1">Households reached</span>
                  <input
                    type="number"
                    min={1}
                    value={distHouseholds}
                    onChange={(e) => setDistHouseholds(e.target.value)}
                    className="w-28 bg-[#101C28] border border-[#F2F5F7]/15 rounded px-2.5 py-1.5 font-mono text-[#F2F5F7]"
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

          <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg overflow-hidden">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="bg-[#101C28]/70 text-[#B6C3CE] border-b border-[#F2F5F7]/10">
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
                    <td className="py-2.5 px-4 font-mono text-[#F2F5F7]">{d.distributionId}</td>
                    <td className="py-2.5 px-3 font-mono text-[#B6C3CE]">{d.consignmentId}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-[#32B88A]">
                      {d.distributedQty} {d.baseUnit}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-[#F2F5F7]">
                      {d.beneficiaryHouseholdsCount}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#B6C3CE]">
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
      {tab === 'orgs' && (
        <div className="grid lg:grid-cols-12 gap-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!orgName.trim() || !regNum.trim()) return;
              await submitOrgApplication({
                orgName: orgName.trim(),
                orgType,
                registrationNumber: regNum.trim(),
                operatingDistricts: orgDistricts.split(',').map((s) => s.trim()).filter(Boolean),
                contactEmail: orgEmail.trim(),
                contactPhone: orgPhone.trim(),
              });
              setOrgName('');
              setRegNum('');
            }}
            className="lg:col-span-5 bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-5 space-y-3 text-xs h-fit"
          >
            <h2 className="font-display font-semibold text-sm text-[#F2F5F7] inline-flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-[#F4B942]" />
              Apply to Onboard Organization
            </h2>
            <p className="text-[11px] text-[#B6C3CE]">
              All applications start as <span className="font-mono text-[#F4B942]">pending_verification</span>. Self-verification is blocked by Firestore rules.
            </p>
            <input
              required
              aria-label="Organization name"
              placeholder="Organization name"
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded px-3 py-2 text-[#F2F5F7]"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Organization type"
                value={orgType}
                onChange={(e) => setOrgType(e.target.value as OrgType)}
                className="bg-[#101C28] border border-[#F2F5F7]/15 rounded px-2.5 py-2 text-[#F2F5F7]"
              >
                <option value="ngo">NGO / Trust</option>
                <option value="ddma_govt">DDMA / Govt</option>
                <option value="municipal">Municipal Body</option>
                <option value="supplier">Supplier</option>
              </select>
              <input
                required
                aria-label="Registration number"
                placeholder="Reg. No. (e.g. TN/2021/...)"
                value={regNum}
                onChange={(e) => setRegNum(e.target.value)}
                className="bg-[#101C28] border border-[#F2F5F7]/15 rounded px-2.5 py-2 font-mono text-[#F2F5F7]"
              />
            </div>
            <input
              aria-label="Operating districts"
              placeholder="Districts (comma-separated)"
              value={orgDistricts}
              onChange={(e) => setOrgDistricts(e.target.value)}
              className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded px-3 py-2 text-[#F2F5F7]"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="email"
                aria-label="Contact email"
                placeholder="ops@org.in"
                value={orgEmail}
                onChange={(e) => setOrgEmail(e.target.value)}
                className="bg-[#101C28] border border-[#F2F5F7]/15 rounded px-2.5 py-2 text-[#F2F5F7]"
              />
              <input
                aria-label="Contact phone"
                placeholder="+91 98..."
                value={orgPhone}
                onChange={(e) => setOrgPhone(e.target.value)}
                className="bg-[#101C28] border border-[#F2F5F7]/15 rounded px-2.5 py-2 text-[#F2F5F7]"
              />
            </div>
            <button
              type="submit"
              className="w-full px-4 py-2 rounded bg-[#F4B942] text-[#101C28] font-semibold cursor-pointer"
            >
              Submit Verification Application
            </button>
          </form>

          <div className="lg:col-span-7 space-y-2.5">
            {dataset.organizations.map((o) => (
              <div
                key={o.orgId}
                className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <p className="font-semibold text-sm text-[#F2F5F7]">{o.name}</p>
                  <p className="text-[#B6C3CE] font-mono">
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
      {tab === 'exports' && (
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
              className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 flex flex-col justify-between gap-3"
            >
              <div>
                <h3 className="font-display font-semibold text-sm text-[#F2F5F7]">{ex.title}</h3>
                <p className="text-xs text-[#B6C3CE] mt-1">{ex.desc}</p>
              </div>
              <button
                type="button"
                disabled={!dataset.incident}
                onClick={ex.action}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-[#25394A] border border-[#F2F5F7]/15 text-xs font-medium text-[#F2F5F7] hover:bg-[#2F475C] disabled:opacity-40 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#32B88A]" />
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
