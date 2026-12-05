import { useMemo, useState } from 'react';
import { Ban, Info, PackageCheck } from 'lucide-react';
import { CATALOG_BY_ID, normalizeQuantity, RESOURCE_CATALOG } from '../domain/catalog';
import { formatDateTime, formatNumber, t } from '../i18n/translations';
import { useReliefGrid } from '../state/ReliefGridContext';
import { StatusText } from '../components/StatusText';

export function SupplierPortal() {
  const { lang, mode, dataset, authUser, handleSignIn, submitPledge, transitionPledgeStatus, notify } = useReliefGrid();

  const hi = lang === 'hi';
  const accepting = mode === 'simulation' || Boolean(dataset.incident && dataset.settings.liveCommitments && !dataset.settings.emergencySuspension);
  const [sending, setSending] = useState(false);
  const [resourceId, setResourceId] = useState(RESOURCE_CATALOG[0].resourceId);
  const resource = CATALOG_BY_ID[resourceId] ?? RESOURCE_CATALOG[0];
  const [unit, setUnit] = useState(resource.allowedUnits[0]?.unit ?? resource.baseUnit);
  const [qty, setQty] = useState('');
  const [condition, setCondition] = useState<'new' | 'good' | 'refurbished'>('new');
  const [logisticsMode, setLogisticsMode] = useState<'supplier_delivery' | 'pickup_required'>(
    'supplier_delivery'
  );
  const [pickupLocation, setPickupLocation] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [availableFrom, setAvailableFrom] = useState('');
  const [availableUntil, setAvailableUntil] = useState('');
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
    if (!dataset.incident || !accepting) {
      notify(lang === 'hi' ? 'अभी सामग्री के प्रस्ताव बंद हैं।' : 'Supply contributions are currently closed.', 'amber');
      return;
    }
    const now = new Date();
    const start = availableFrom ? new Date(availableFrom + 'T00:00:00') : now;
    const end = availableUntil ? new Date(availableUntil + 'T23:59:59') : new Date(Math.max(start.getTime(), now.getTime()) + 7 * 86_400_000);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= now || end <= start
      || (logisticsMode === 'pickup_required' && !pickupLocation.trim())) {
      notify(hi ? 'उपलब्धता की तारीखें और सामान लेने की जगह जाँचें।' : 'Check the availability dates and pickup location.', 'red');
      return;
    }
    setSending(true);
    try {
      await submitPledge({
        incidentId: dataset.incident.incidentId,
        resourceId,
        offeredQty: Number(qty),
        originalUnit: unit,
        normalizedQty: normalized.normalizedQty,
        baseUnit: normalized.baseUnit,
        condition,
        expiryDate: expiryDate || null,
        availableFrom: start.toISOString(),
        availableUntil: end.toISOString(),
        logisticsMode,
        pickupLocation: pickupLocation.trim() || undefined,
        restrictions: restrictions.trim() || undefined,
      });
      setQty('');
      setRestrictions('');
    } catch {
      notify(hi ? 'प्रस्ताव नहीं भेजा जा सका। फिर कोशिश करें।' : 'The offer could not be sent. Please try again.', 'red');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[var(--field-ink)] tracking-tight">
          {lang === 'hi' ? 'राहत सामग्री दें' : 'Supply contributions'}
        </h1>
        <p className="text-xs text-[var(--field-muted)] mt-1">{t(lang, 'pledgeIsolationNote')}</p>
      </div>

      {/* Explicit No-Payments / No-UPI Boundary Notice */}
      <div className="bg-[var(--field-surface)] border border-[var(--field-success)] rounded-md p-3.5 flex items-start gap-2.5 text-xs">
        <Ban className="w-4 h-4 text-[var(--field-success)] shrink-0 mt-0.5" />
        <p className="text-[var(--field-muted)] leading-relaxed">
          <strong className="text-[var(--field-ink)]">Physical Resources Only:</strong>{' '}
          {t(lang, 'noPaymentsNotice')}
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Submit Pledge Form with Live ALG-002 Normalization */}
        {!accepting ? <section className="lg:col-span-5 field-empty"><h2>{hi ? 'अभी सामग्री के प्रस्ताव बंद हैं' : 'Supply contributions are closed'}</h2><p>{hi ? 'प्रकाशित राहत अभियान सक्रिय होने पर फिर देखें।' : 'Check back when an operation opens for contributions.'}</p></section> : mode === 'live' && !authUser ? <section className="lg:col-span-5 field-empty"><h2>{hi ? 'सामग्री देने के लिए साइन इन करें' : 'Sign in to contribute supplies'}</h2><button type="button" className="field-button field-primary" onClick={() => void handleSignIn()}>{t(lang, 'signIn')}</button></section> : <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 field-open-section space-y-3.5 text-xs h-fit"
        >
          <h2 className="font-display font-semibold text-base text-[var(--field-ink)] inline-flex items-center gap-2">
            <PackageCheck className="w-4 h-4 text-[var(--field-amber)]" />
            Submit Physical Resource Pledge
          </h2>

          <div>
            <label htmlFor="sup-res" className="block text-[var(--field-muted)] mb-1">
              Resource item
            </label>
            <select
              id="sup-res"
              value={resourceId}
              onChange={(e) => handleResourceChange(e.target.value)}
              className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-sm text-[var(--field-ink)]"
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
              <label htmlFor="sup-qty" className="block text-[var(--field-muted)] mb-1">
                Quantity offered
              </label>
              <input
                id="sup-qty"
                type="number"
                min={1}
                step="any"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-sm font-mono text-[var(--field-ink)]"
              />
            </div>
            <div>
              <label htmlFor="sup-unit" className="block text-[var(--field-muted)] mb-1">
                Packaging unit
              </label>
              <select
                id="sup-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-2.5 py-2 text-xs text-[var(--field-ink)]"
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
          <div className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded p-3 flex items-center justify-between gap-2 tabular-nums">
            <span className="text-[var(--field-muted)] inline-flex items-center gap-1">
              <Info className="w-3.5 h-3.5 text-[var(--field-amber)]" />
              ALG-002 normalized:
            </span>
            {normalized?.ok ? (
              <span className="font-mono font-semibold text-[var(--field-success)]">
                {formatNumber(normalized.normalizedQty, lang)} {normalized.baseUnit}
              </span>
            ) : (
              <span className="text-[var(--field-danger)]">{normalized?.message ?? 'Enter qty'}</span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="sup-cond" className="block text-[var(--field-muted)] mb-1">
                Condition
              </label>
              <select
                id="sup-cond"
                value={condition}
                onChange={(e) => setCondition(e.target.value as 'new' | 'good' | 'refurbished')}
                className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-2.5 py-2 text-[var(--field-ink)]"
              >
                <option value="new">New (sealed)</option>
                <option value="good">Good</option>
                <option value="refurbished">Refurbished</option>
              </select>
            </div>
            <div>
              <label htmlFor="sup-exp" className="block text-[var(--field-muted)] mb-1">
                Expiry (if perishable)
              </label>
              <input
                id="sup-exp"
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-2.5 py-2 text-[var(--field-ink)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label>
              {hi ? 'उपलब्धता शुरू' : 'Available from'}
              <input type="date" className="field-input mt-1 w-full" value={availableFrom}
                onChange={(event) => setAvailableFrom(event.target.value)} />
            </label>
            <label>
              {hi ? 'उपलब्धता समाप्त' : 'Available until'}
              <input type="date" className="field-input mt-1 w-full" value={availableUntil}
                onChange={(event) => setAvailableUntil(event.target.value)} />
            </label>
          </div>

          <div>
            <label htmlFor="sup-log" className="block text-[var(--field-muted)] mb-1">
              Logistics mode
            </label>
            <select
              id="sup-log"
              value={logisticsMode}
              onChange={(e) =>
                setLogisticsMode(e.target.value as 'supplier_delivery' | 'pickup_required')
              }
              className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-2.5 py-2 text-[var(--field-ink)]"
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
              className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-[var(--field-ink)]"
            />
          )}

          <input
            aria-label="Handling restrictions"
            placeholder="Optional restrictions (e.g., dry truck required)"
            value={restrictions}
            onChange={(e) => setRestrictions(e.target.value)}
            className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-[var(--field-ink)]"
          />

          <button
            type="submit"
            disabled={sending || !normalized?.ok}
            className="w-full px-4 py-2.5 rounded-md bg-[#F4B942] text-[#101C28] text-sm font-semibold hover:brightness-105 disabled:opacity-40 cursor-pointer"
          >
            {sending ? hi ? 'भेज रहे हैं…' : 'Sending…' : hi ? 'सामग्री का प्रस्ताव भेजें' : 'Send supply offer'}
          </button>
        </form>}

        {/* Active Pledges Table */}
        <section className="lg:col-span-7 bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md overflow-hidden h-fit">
          <div className="px-4 py-3 border-b border-[var(--field-border)] flex items-center justify-between">
            <h2 className="font-display font-semibold text-sm text-[var(--field-ink)]">
              {hi ? 'सामग्री के प्रस्ताव' : 'Supply offers'}
            </h2>
          </div>
          {dataset.pledges.length === 0 ? (
            <p className="p-6 text-xs text-[var(--field-muted)]">
              {lang === 'hi' ? 'कोई प्रस्ताव दर्ज नहीं है।' : 'No supply offers recorded.'}
            </p>
          ) : (
            <div className="overflow-x-auto field-scroll">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="bg-[var(--field-bg)] text-[var(--field-muted)] border-b border-[var(--field-border)]">
                    <th className="py-2.5 px-4 font-medium">Pledge / Supplier</th>
                    <th className="py-2.5 px-3 font-medium text-right">Normalized</th>
                    <th className="py-2.5 px-3 font-medium text-right">Committed</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    {(mode === 'simulation' || authUser) && <th className="py-2.5 px-4 font-medium">{hi ? 'कार्रवाई' : 'Actions'}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F5F7]/8">
                  {dataset.pledges.map((p) => {
                    const cat = CATALOG_BY_ID[p.resourceId];
                    return (
                      <tr key={p.pledgeId} className="hover:bg-[var(--field-active)]">
                        <td className="py-2.5 px-4">
                          <p className="font-medium text-[var(--field-ink)]">
                            {cat ? (lang === 'hi' ? cat.nameHi : cat.name) : p.resourceId}
                          </p>
                          <p className="text-[11px] text-[var(--field-muted)]">
                            {p.supplierName} · {p.offeredQty} {p.originalUnit}
                          </p>
                          {p.availableUntil && <p className="text-[11px] text-[var(--field-muted)]">
                            {hi ? 'इस तारीख तक उपलब्ध' : 'Available until'} {formatDateTime(p.availableUntil, lang)}
                          </p>}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[var(--field-ink)]">
                          {formatNumber(p.normalizedQty, lang)} {p.baseUnit}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[var(--field-muted)]">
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
                        {(mode === 'simulation' || authUser) && (
                          <td className="py-2.5 px-4 space-x-2 whitespace-nowrap">
                            {mode === 'simulation' && p.status === 'submitted' && (
                              <button
                                type="button"
                                onClick={() => transitionPledgeStatus(p.pledgeId, 'under_review')}
                                className="text-[var(--field-muted)] hover:underline cursor-pointer"
                              >
                                Review
                              </button>
                            )}
                            {mode === 'simulation' && p.status === 'under_review' && (
                              <button
                                type="button"
                                onClick={() => transitionPledgeStatus(p.pledgeId, 'approved')}
                                className="text-[var(--field-success)] hover:underline cursor-pointer"
                              >
                                Verify
                              </button>
                            )}
                            {['submitted', 'under_review', 'approved'].includes(p.status) && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await transitionPledgeStatus(p.pledgeId, 'withdrawn');
                                  if (!res.ok && res.error) notify(res.error, 'red');
                                }}
                                className="text-[var(--field-danger)] hover:underline cursor-pointer"
                              >
                                {hi ? 'वापस लें' : 'Withdraw'}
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
