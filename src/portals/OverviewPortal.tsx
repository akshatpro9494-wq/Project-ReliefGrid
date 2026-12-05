import {
  ArrowRight,
  Building2,
  FlaskConical,
  HeartHandshake,
  Map as MapIcon,
  Package,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { formatDateTime, formatNumber, t } from '../i18n/translations';
import { useReliefGrid } from '../state/ReliefGridContext';
import { CrisisMap } from '../gis/CrisisMap';
import { StatusText } from '../components/StatusText';
import type { PortalId } from '../domain/types';

export function OverviewPortal() {
  const {
    lang,
    mode,
    enterSimulation,
    resetSimulation,
    setPortal,
    dataset,
    metrics,
    liveConnection,
    health,
    refreshHealth,
  } = useReliefGrid();

  const portalCards: Array<{ id: PortalId; title: string; desc: string; icon: typeof Users }> = [
    {
      id: 'citizen',
      title: t(lang, 'navCitizen'),
      desc: 'Find approved relief centres, submit EXIF-stripped offline requests, and track via opaque token.',
      icon: HeartHandshake,
    },
    {
      id: 'volunteer',
      title: t(lang, 'navVolunteer'),
      desc: 'Deterministic ALG-005 task matching with hard safety blocks on hazardous, medical & rescue tasks.',
      icon: Users,
    },
    {
      id: 'ngo',
      title: t(lang, 'navNgo'),
      desc: 'FEFO lot inventory, QR-tracked 15-step consignments, warehouse vs last-mile split & OCHA exports.',
      icon: Building2,
    },
    {
      id: 'supplier',
      title: t(lang, 'navSupplier'),
      desc: 'Physical resource pledges only (zero payments/UPI) with unit normalization & U isolation.',
      icon: Package,
    },
    {
      id: 'admin',
      title: t(lang, 'navAdmin'),
      desc: 'ALG-003/004 allocation engine, atomic concurrency test, duplicate review, flags & audit logs.',
      icon: ShieldCheck,
    },
    {
      id: 'map',
      title: t(lang, 'navMap'),
      desc: 'Interactive 4-tier GIS map (Schematic SVG + MapLibre vector tiles) with accessible table.',
      icon: MapIcon,
    },
  ];

  // Live mode with zero real incidents => Honest empty state (zero fabricated emergencies)
  if (mode === 'live' && dataset.incidents.length === 0) {
    return (
      <div className="space-y-6">
        {/* Emergency Helpline Non-Dispatch Disclaimer */}
        <section
          aria-label="Emergency disclaimer"
          className="bg-[#1B2C3B] border border-[#E56860]/40 rounded-lg p-4 flex items-start gap-3"
        >
          <PhoneCall className="w-5 h-5 text-[#E56860] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 className="font-display font-semibold text-sm text-[#F2F5F7]">
              {t(lang, 'emergencyHeadline')}
            </h2>
            <p className="text-xs text-[#B6C3CE] leading-relaxed">{t(lang, 'emergencyBody')}</p>
          </div>
        </section>

        {/* Hero Empty State */}
        <section className="bg-[#0B141D] border border-[#F2F5F7]/12 rounded-lg p-6 lg:p-10 space-y-5">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-mono uppercase tracking-wider text-[#32B88A]">
              Live Firebase Mode · Zero Fabricated Data
            </p>
            <h1 className="font-display text-2xl lg:text-3xl font-bold text-[#F2F5F7] tracking-tight">
              {t(lang, 'noLiveIncidentsTitle')}
            </h1>
            <p className="text-sm text-[#B6C3CE] leading-relaxed">{t(lang, 'noLiveIncidentsBody')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={enterSimulation}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#F4B942] text-[#101C28] text-sm font-semibold hover:brightness-105 cursor-pointer"
            >
              <FlaskConical className="w-4 h-4" />
              {t(lang, 'launchSim')} (SIM-2026-KAVERI-FLOOD)
            </button>
            <button
              type="button"
              onClick={() => setPortal('admin')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md border border-[#F2F5F7]/20 text-sm font-medium text-[#F2F5F7] hover:bg-[#25394A] cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-[#B6C3CE]" />
              Open Command & Readiness
            </button>
          </div>
        </section>

        {/* Honest Multi-Layer Readiness Summary (Config vs Live Verification vs Flags) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-semibold text-base text-[#F2F5F7]">
              Platform Readiness & Runtime Verification
            </h2>
            <button
              type="button"
              onClick={() => void refreshHealth(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#F2F5F7]/15 text-xs text-[#B6C3CE] hover:text-[#F2F5F7] hover:bg-[#25394A] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Probe Firestore REST
            </button>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 space-y-2">
              <p className="text-xs text-[#B6C3CE]">API Runtime</p>
              <StatusText
                label={health?.worker?.available ? 'Worker Fetch API OK' : 'Checking…'}
                tone={health?.worker?.available ? 'emerald' : 'slate'}
                icon={health?.worker?.available ? 'check' : 'clock'}
              />
              <p className="text-[11px] font-mono text-[#B6C3CE]">
                {health?.worker?.runtime ?? 'pending'} · v{health?.app?.version ?? '1.5.0'}
              </p>
            </div>

            <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 space-y-2">
              <p className="text-xs text-[#B6C3CE]">Firebase Configuration</p>
              <StatusText
                label={health?.config?.firebaseClientConfigured ? 'Configured' : 'Checking…'}
                tone={health?.config?.firebaseClientConfigured ? 'emerald' : 'amber'}
                icon={health?.config?.firebaseClientConfigured ? 'check' : 'warn'}
              />
              <p className="text-[11px] text-[#B6C3CE]">
                Auth: Web Crypto RS256 JWKS · Config ≠ verified persistence
              </p>
            </div>

            <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 space-y-2">
              <p className="text-xs text-[#B6C3CE]">Client Firestore SDK</p>
              <StatusText
                label={
                  !liveConnection
                    ? 'Probing…'
                    : liveConnection.reachable
                      ? 'Reachable (Rules Active)'
                      : 'Unreachable / Offline'
                }
                tone={!liveConnection ? 'slate' : liveConnection.reachable ? 'emerald' : 'amber'}
                icon={!liveConnection ? 'clock' : liveConnection.reachable ? 'check' : 'warn'}
              />
              <p className="text-[11px] text-[#B6C3CE] truncate">
                {liveConnection?.detail ?? 'Running startup server probe'}
              </p>
            </div>

            <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 space-y-2">
              <p className="text-xs text-[#B6C3CE]">Operational Activation</p>
              <StatusText
                label="Safe Dormant Default"
                tone="amber"
                icon="shield"
              />
              <p className="text-[11px] text-[#B6C3CE]">
                Live requests, commitments & AI remain disabled until admin activation.
              </p>
            </div>
          </div>
          {health?.liveVerification?.firestoreRestProbe?.checked && (
            <p className="text-xs text-[#B6C3CE] font-mono">
              REST probe: {health.liveVerification.firestoreRestProbe.detail}
            </p>
          )}
        </section>

        {/* Quick Role Portals */}
        <section className="space-y-3">
          <h2 className="font-display font-semibold text-base text-[#F2F5F7]">
            Role-Isolated Portals
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {portalCards.map(({ id, title, desc, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setPortal(id)}
                className="text-left bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 hover:border-[#F4B942]/45 cc-transition flex flex-col justify-between gap-3 cursor-pointer"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 font-display font-semibold text-sm text-[#F2F5F7]">
                      <Icon className="w-4 h-4 text-[#F4B942]" />
                      {title}
                    </span>
                    <ArrowRight className="w-4 h-4 text-[#B6C3CE]" />
                  </div>
                  <p className="text-xs text-[#B6C3CE] leading-relaxed">{desc}</p>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    );
  }

  // Active / Simulation Operational Overview
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-mono text-[#F4B942]">
            {dataset.incident?.incidentId} · {dataset.incident?.officialReference} ·{' '}
            {dataset.incident?.status.toUpperCase()}
          </p>
          <h1 className="font-display text-2xl font-bold text-[#F2F5F7] tracking-tight mt-0.5">
            {dataset.incident
              ? lang === 'hi'
                ? dataset.incident.titleHi
                : dataset.incident.title
              : t(lang, 'navOverview')}
          </h1>
          <p className="text-xs text-[#B6C3CE] mt-1">
            {dataset.incident?.district}, {dataset.incident?.state} · Verified demand accounting:{' '}
            <span className="font-mono text-[#F2F5F7]">U = max(0, R − D − C)</span>
          </p>
        </div>
        {mode === 'simulation' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetSimulation}
              className="px-3 py-1.5 rounded-md border border-[#F2F5F7]/15 text-xs text-[#B6C3CE] hover:text-[#F2F5F7] hover:bg-[#25394A] cursor-pointer"
            >
              Reset Drill Data
            </button>
            <button
              type="button"
              onClick={() => setPortal('admin')}
              className="px-3.5 py-1.5 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold hover:brightness-105 cursor-pointer"
            >
              Run Allocation Solver
            </button>
          </div>
        )}
      </div>

      {/* Primary 4-Column Authoritative Accounting KPI Strip (R, D, C, U) */}
      <section aria-label="Core demand accounting" className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4">
          <p className="text-xs text-[#B6C3CE]">{t(lang, 'kpiVerifiedR')}</p>
          <p className="font-mono text-2xl lg:text-3xl font-semibold text-[#F2F5F7] mt-1">
            {formatNumber(metrics.totalVerifiedRequirementR, lang)}
          </p>
          <p className="text-[11px] text-[#B6C3CE] mt-1">
            {dataset.requirements.filter((r) => r.verificationStatus === 'verified').length} verified lines
          </p>
        </div>

        <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4">
          <p className="text-xs text-[#B6C3CE]">{t(lang, 'kpiDeliveredD')}</p>
          <p className="font-mono text-2xl lg:text-3xl font-semibold text-[#32B88A] mt-1">
            {formatNumber(metrics.totalDeliveredLastMileD, lang)}
          </p>
          <p className="text-[11px] text-[#B6C3CE] mt-1">Excludes warehouse staging</p>
        </div>

        <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4">
          <p className="text-xs text-[#B6C3CE]">{t(lang, 'kpiCommittedC')}</p>
          <p className="font-mono text-2xl lg:text-3xl font-semibold text-[#7DD3FC] mt-1">
            {formatNumber(metrics.totalCommittedC, lang)}
          </p>
          <p className="text-[11px] text-[#B6C3CE] mt-1">Active atomic reservations</p>
        </div>

        <div className="bg-[#1B2C3B] border border-[#F4B942]/35 rounded-lg p-4">
          <p className="text-xs text-[#F4B942]">{t(lang, 'kpiUnmetU')}</p>
          <p className="font-mono text-2xl lg:text-3xl font-semibold text-[#F4B942] mt-1">
            {formatNumber(metrics.totalUnmetU, lang)}
          </p>
          <p className="text-[11px] text-[#B6C3CE] mt-1">Clamped ≥ 0 · anti-inflation</p>
        </div>
      </section>

      {/* Secondary Anti-Inflation KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="bg-[#0B141D] border border-[#F2F5F7]/10 rounded-lg p-3.5">
          <p className="text-xs text-[#B6C3CE]">{t(lang, 'kpiFulfillment')}</p>
          <p className="font-mono text-lg font-semibold text-[#F2F5F7] mt-0.5">
            {metrics.fulfillmentPct.toFixed(1)}%
          </p>
          <p className="text-[11px] text-[#B6C3CE]">
            Coverage (D+C): {metrics.commitmentCoveragePct.toFixed(1)}% · Gini {metrics.equityGiniIndex.toFixed(3)}
          </p>
        </div>

        <div className="bg-[#0B141D] border border-[#F2F5F7]/10 rounded-lg p-3.5">
          <p className="text-xs text-[#B6C3CE]">{t(lang, 'kpiPendingPledges')}</p>
          <p className="font-mono text-lg font-semibold text-[#F2F5F7] mt-0.5">
            {formatNumber(metrics.pendingPledgesQty, lang)}
          </p>
          <p className="text-[11px] text-[#B6C3CE]">Isolated — never reduces U</p>
        </div>

        <div className="bg-[#0B141D] border border-[#F2F5F7]/10 rounded-lg p-3.5">
          <p className="text-xs text-[#B6C3CE]">{t(lang, 'kpiWarehouseVsDist')}</p>
          <p className="font-mono text-lg font-semibold text-[#F2F5F7] mt-0.5">
            {formatNumber(metrics.warehouseReceiptQty, lang)} /{' '}
            {formatNumber(metrics.communityDistributedQty, lang)}
          </p>
          <p className="text-[11px] text-[#B6C3CE]">Staged warehouse vs household</p>
        </div>

        <div className="bg-[#0B141D] border border-[#F2F5F7]/10 rounded-lg p-3.5">
          <p className="text-xs text-[#B6C3CE]">{t(lang, 'kpiDiscrepancies')}</p>
          <p
            className={`font-mono text-lg font-semibold mt-0.5 ${
              metrics.discrepancyCount > 0 ? 'text-[#E56860]' : 'text-[#32B88A]'
            }`}
          >
            {metrics.discrepancyCount}
          </p>
          <p className="text-[11px] text-[#B6C3CE]">
            {dataset.duplicateReviews.filter((d) => d.decision === 'pending').length} duplicate reviews pending
          </p>
        </div>
      </section>

      {/* Compact Interactive GIS Map Preview */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="font-display font-semibold text-base text-[#F2F5F7]">
            Relief Zone Shortages & Access
          </h2>
          <button
            type="button"
            onClick={() => setPortal('map')}
            className="text-xs text-[#F4B942] hover:underline cursor-pointer"
          >
            Open full GIS & table →
          </button>
        </div>
        <CrisisMap compact />
      </section>

      {/* Recent Immutable Audit Trail Excerpt */}
      <section className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display font-semibold text-sm text-[#F2F5F7]">
            Recent Audit Trail ({dataset.auditLogs.length} entries)
          </h2>
          <span className="text-[11px] text-[#B6C3CE]">Append-only · non-repudiable</span>
        </div>
        <div className="divide-y divide-[#F2F5F7]/8 text-xs">
          {dataset.auditLogs.slice(0, 6).map((log) => (
            <div key={log.auditId} className="py-2 flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <span className="font-mono text-[#F4B942] mr-2">{log.action}</span>
                <span className="text-[#F2F5F7]">{log.summary}</span>
              </div>
              <span className="text-[11px] text-[#B6C3CE] font-mono shrink-0">
                {log.actorRole} · {formatDateTime(log.createdAt, lang)}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
