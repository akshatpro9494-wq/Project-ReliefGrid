import { useMemo, useState } from 'react';
import { Ban, Info, PackageCheck } from 'lucide-react';
import { CATALOG_BY_ID, normalizeQuantity, RESOURCE_CATALOG } from '../domain/catalog';
import { formatNumber, t } from '../i18n/translations';
import { useReliefGrid } from '../state/ReliefGridContext';
import { StatusText } from '../components/StatusText';

export function SupplierPortal() {
  const { lang, mode, dataset, submitPledge, transitionPledgeStatus, notify } = useReliefGrid();

  const [resourceId, setResourceId] = useState(RESOURCE_CATALOG[0].resourceId);
  const resource = CATALOG_BY_ID[resourceId] ?? RESOURCE_CATALOG[0];
  const [unit, setUnit] = useState(resource.allowedUnits[0]?.unit ?? resource.baseUnit);
  const [qty, setQty] = useState('50');
  const [condition, setCondition] = useState<'new' | 'good' | 'refurbished'>('new');
  const [logisticsMode, setLogisticsMode] = useState<'supplier_delivery' | 'pickup_required'>(
    'supplier_delivery'
  );
  const [pickupLocation, setPickupLocation] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [restrictions, setRestrictions] = useState('');

  const normalized = useMemo(() => {
    const num = Number(qty);
    if (!Number.isFinite(num) || num <= 0) return null;
    return normalizeQuantity(resourceId, num, unit);
  }, [resourceId, qty, unit]);

  const handleResourceChange = (nextId: string) => {
    setResourceId(nextId);
    const nextRes = CATALOG_BY_ID[nextId];
    if (nextRes) setUnit(nextRes.allowedUnits[0]?.unit ?? nextRes.baseUnit);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!normalized || !normalized.ok) {
      notify(normalized?.message ?? 'Invalid quantity or incompatible unit.', 'red');
      return;
    }
    const now = new Date();
    const weekLater = new Date(now.getTime() + 7 * 86_400_000);
    await submitPledge({
      incidentId: dataset.incident?.incidentId ?? 'SIM-2026-KAVERI-FLOOD',
      resourceId,
      offeredQty: Number(qty),
      originalUnit: unit,
      normalizedQty: normalized.normalizedQty,
      baseUnit: normalized.baseUnit,
      condition,
      expiryDate: expiryDate || null,
      availableFrom: now.toISOString(),
      availableUntil: weekLater.toISOString(),
      logisticsMode,
      pickupLocation: pickupLocation.trim() || undefined,
      restrictions: restrictions.trim() || undefined,
    });
    setQty('50');
    setRestrictions('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#F2F5F7] tracking-tight">
          {t(lang, 'navSupplier')} Portal
        </h1>
        <p className="text-xs text-[#B6C3CE] mt-1">{t(lang, 'pledgeIsolationNote')}</p>
      </div>

      {/* Explicit No-Payments / No-UPI Boundary Notice */}
      <div className="bg-[#1B2C3B] border border-[#32B88A]/40 rounded-lg p-3.5 flex items-start gap-2.5 text-xs">
        <Ban className="w-4 h-4 text-[#32B88A] shrink-0 mt-0.5" />
        <p className="text-[#B6C3CE] leading-relaxed">
          <strong className="text-[#F2F5F7]">Physical Resources Only:</strong>{' '}
          {t(lang, 'noPaymentsNotice')}
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Submit Pledge Form with Live ALG-002 Normalization */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-5 space-y-3.5 text-xs h-fit"
        >
          <h2 className="font-display font-semibold text-base text-[#F2F5F7] inline-flex items-center gap-2">
            <PackageCheck className="w-4 h-4 text-[#F4B942]" />
            Submit Physical Resource Pledge
          </h2>

          <div>
            <label htmlFor="sup-res" className="block text-[#B6C3CE] mb-1">
              Resource item
            </label>
            <select
              id="sup-res"
              value={resourceId}
              onChange={(e) => handleResourceChange(e.target.value)}
              className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-2 text-sm text-[#F2F5F7]"
            >
              {RESOURCE_CATALOG.map((r) => (
                <option key={r.resourceId} value={r.resourceId}>
                  {lang === 'hi' ? r.nameHi : r.name} (base: {r.baseUnit})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="sup-qty" className="block text-[#B6C3CE] mb-1">
                Quantity offered
              </label>
              <input
                id="sup-qty"
                type="number"
                min={1}
                step="any"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-2 text-sm font-mono text-[#F2F5F7]"
              />
            </div>
            <div>
              <label htmlFor="sup-unit" className="block text-[#B6C3CE] mb-1">
                Packaging unit
              </label>
              <select
                id="sup-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-2.5 py-2 text-xs text-[#F2F5F7]"
              >
                {resource.allowedUnits.map((u) => (
                  <option key={u.unit} value={u.unit}>
                    {lang === 'hi' ? u.labelHi : u.label} (×{u.multiplierToBase})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Live ALG-002 Normalization Preview */}
          <div className="bg-[#101C28] border border-[#F2F5F7]/10 rounded p-3 flex items-center justify-between gap-2 tabular-nums">
            <span className="text-[#B6C3CE] inline-flex items-center gap-1">
              <Info className="w-3.5 h-3.5 text-[#F4B942]" />
              ALG-002 normalized:
            </span>
            {normalized?.ok ? (
              <span className="font-mono font-semibold text-[#32B88A]">
                {formatNumber(normalized.normalizedQty, lang)} {normalized.baseUnit}
              </span>
            ) : (
              <span className="text-[#E56860]">{normalized?.message ?? 'Enter qty'}</span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="sup-cond" className="block text-[#B6C3CE] mb-1">
                Condition
              </label>
              <select
                id="sup-cond"
                value={condition}
                onChange={(e) => setCondition(e.target.value as 'new' | 'good' | 'refurbished')}
                className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-2.5 py-2 text-[#F2F5F7]"
              >
                <option value="new">New (sealed)</option>
                <option value="good">Good</option>
                <option value="refurbished">Refurbished</option>
              </select>
            </div>
            <div>
              <label htmlFor="sup-exp" className="block text-[#B6C3CE] mb-1">
                Expiry (if perishable)
              </label>
              <input
                id="sup-exp"
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-2.5 py-2 text-[#F2F5F7]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sup-log" className="block text-[#B6C3CE] mb-1">
              Logistics mode
            </label>
            <select
              id="sup-log"
              value={logisticsMode}
              onChange={(e) =>
                setLogisticsMode(e.target.value as 'supplier_delivery' | 'pickup_required')
              }
              className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-2.5 py-2 text-[#F2F5F7]"
            >
              <option value="supplier_delivery">Supplier delivers to staging hub</option>
              <option value="pickup_required">Pickup required by authorized NGO</option>
            </select>
          </div>

          {logisticsMode === 'pickup_required' && (
            <input
              aria-label="Pickup location"
              placeholder="Depot address / gate instructions"
              value={pickupLocation}
              onChange={(e) => setPickupLocation(e.target.value)}
              className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-2 text-[#F2F5F7]"
            />
          )}

          <input
            aria-label="Handling restrictions"
            placeholder="Optional restrictions (e.g., dry truck required)"
            value={restrictions}
            onChange={(e) => setRestrictions(e.target.value)}
            className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-2 text-[#F2F5F7]"
          />

          <button
            type="submit"
            disabled={!normalized?.ok}
            className="w-full px-4 py-2.5 rounded-md bg-[#F4B942] text-[#101C28] text-sm font-semibold hover:brightness-105 disabled:opacity-40 cursor-pointer"
          >
            Submit Physical Pledge
          </button>
        </form>

        {/* Active Pledges Table */}
        <section className="lg:col-span-7 bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg overflow-hidden h-fit">
          <div className="px-4 py-3 border-b border-[#F2F5F7]/10 flex items-center justify-between">
            <h2 className="font-display font-semibold text-sm text-[#F2F5F7]">
              Physical Pledges Ledger ({dataset.pledges.length})
            </h2>
            <span className="text-[11px] text-[#B6C3CE]">Never subtracted from U</span>
          </div>
          {dataset.pledges.length === 0 ? (
            <p className="p-6 text-xs text-[#B6C3CE]">
              No pledges recorded in {mode === 'live' ? 'Live Firebase' : 'this view'}.
            </p>
          ) : (
            <div className="overflow-x-auto cc-scroll">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="bg-[#101C28]/70 text-[#B6C3CE] border-b border-[#F2F5F7]/10">
                    <th className="py-2.5 px-4 font-medium">Pledge / Supplier</th>
                    <th className="py-2.5 px-3 font-medium text-right">Normalized</th>
                    <th className="py-2.5 px-3 font-medium text-right">Committed</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    {mode === 'simulation' && <th className="py-2.5 px-4 font-medium">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F5F7]/8">
                  {dataset.pledges.map((p) => {
                    const cat = CATALOG_BY_ID[p.resourceId];
                    return (
                      <tr key={p.pledgeId} className="hover:bg-[#25394A]/40">
                        <td className="py-2.5 px-4">
                          <p className="font-medium text-[#F2F5F7]">
                            {cat ? (lang === 'hi' ? cat.nameHi : cat.name) : p.resourceId}
                          </p>
                          <p className="text-[11px] text-[#B6C3CE]">
                            {p.supplierName} · {p.offeredQty} {p.originalUnit}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[#F2F5F7]">
                          {formatNumber(p.normalizedQty, lang)} {p.baseUnit}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[#7DD3FC]">
                          {formatNumber(p.committedQty, lang)}
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusText
                            label={p.status.replace(/_/g, ' ')}
                            tone={
                              p.status === 'approved' || p.status === 'fulfilled'
                                ? 'emerald'
                                : p.status === 'withdrawn' || p.status === 'expired'
                                  ? 'red'
                                  : 'amber'
                            }
                          />
                        </td>
                        {mode === 'simulation' && (
                          <td className="py-2.5 px-4 space-x-2 whitespace-nowrap">
                            {p.status === 'submitted' && (
                              <button
                                type="button"
                                onClick={() => transitionPledgeStatus(p.pledgeId, 'under_review')}
                                className="text-[#7DD3FC] hover:underline cursor-pointer"
                              >
                                Review
                              </button>
                            )}
                            {p.status === 'under_review' && (
                              <button
                                type="button"
                                onClick={() => transitionPledgeStatus(p.pledgeId, 'approved')}
                                className="text-[#32B88A] hover:underline cursor-pointer"
                              >
                                Verify
                              </button>
                            )}
                            {['submitted', 'under_review', 'approved'].includes(p.status) && (
                              <button
                                type="button"
                                onClick={() => {
                                  const res = transitionPledgeStatus(p.pledgeId, 'withdrawn');
                                  if (!res.ok && res.error) notify(res.error, 'red');
                                }}
                                className="text-[#E56860] hover:underline cursor-pointer"
                              >
                                Withdraw
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
