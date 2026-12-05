import { useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Cpu,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import type { AllocationRunResult } from '../domain/allocation';
import { CATALOG_BY_ID } from '../domain/catalog';
import { INCIDENT_TRANSITIONS } from '../domain/fsm';
import type { BenchmarkScenarioReport } from '../domain/simulation';
import type { AccessibilityStatus, IncidentStatus, OperationalSettings } from '../domain/types';
import { formatDateTime, formatNumber } from '../i18n/translations';
import { useReliefGrid } from '../state/ReliefGridContext';
import { StatusText } from '../components/StatusText';

type RoleSurface = 'coordinator' | 'platform_admin';
type CoordTab = 'incident' | 'requirements' | 'solver' | 'concurrency' | 'duplicates' | 'benchmark';
type AdminTab = 'orgs' | 'flags' | 'health' | 'audit';

interface ConcurrencyApiResponse {
  isSimulation: boolean;
  initialRequirementR: number;
  finalCommittedC: number;
  finalUnmetU: number;
  negativeInventoryDetected: boolean;
  overAllocatedDetected: boolean;
  batchBalances?: Array<{
    orgLabel: string;
    onHandQty: number;
    reservedQty: number;
    availableQty: number;
  }>;
  outcomes: Array<{
    orgLabel: string;
    status: string;
    reservedQty: number;
    remainingUnmet: number;
    reason?: string;
  }>;
}

export function AdminCoordinatorPortal() {
  const {
    lang,
    mode,
    dataset,
    health,
    refreshHealth,
    liveConnection,
    transitionIncidentStatus,
    updateZoneAccessibility,
    verifyOrReviseRequirement,
    approveAllocationAtomic,
    decideDuplicateReview,
    resolveDiscrepancy,
    reviewOrgApplication,
    setOrganizationStatus,
    updateOperationalSettings,
    notify,
  } = useReliefGrid();

  const [surface, setSurface] = useState<RoleSurface>('coordinator');
  const [coordTab, setCoordTab] = useState<CoordTab>('solver');
  const [adminTab, setAdminTab] = useState<AdminTab>('flags');

  // Solver parameters
  const [solverMode, setSolverMode] = useState<'baseline_heuristic' | 'min_cost_equity'>('baseline_heuristic');
  const [wPriority, setWPriority] = useState(0.4);
  const [wDeadline, setWDeadline] = useState(0.25);
  const [wRemoteness, setWRemoteness] = useState(0.2);
  const [wUnmet, setWUnmet] = useState(0.15);
  const [fairFloor, setFairFloor] = useState(0.25);
  const [shelfBuffer, setShelfBuffer] = useState(2);
  const [solverRunning, setSolverRunning] = useState(false);
  const [solverResult, setSolverResult] = useState<AllocationRunResult | null>(null);
  const [solverRuntimeMeta, setSolverRuntimeMeta] = useState<{
    elapsedMs: number;
    withinFreePlanCpuBudget: boolean;
  } | null>(null);

  // Concurrency test state
  const [concLoading, setConcLoading] = useState(false);
  const [concResult, setConcResult] = useState<ConcurrencyApiResponse | null>(null);

  // Benchmark state
  const [benchLoading, setBenchLoading] = useState(false);
  const [benchReports, setBenchReports] = useState<BenchmarkScenarioReport[] | null>(null);

  // Incident transition ref
  const [officialRef, setOfficialRef] = useState(
    dataset.incident?.officialReference ?? 'DDMA-TNJ-2026-041'
  );

  // Admin flags reason
  const [flagReason, setFlagReason] = useState('Routine operational governance update');
  const [auditFilter, setAuditFilter] = useState('');

  const runSolver = async () => {
    if (dataset.requirements.length === 0) {
      notify('No verified requirements to solve. Launch Simulation Drill to test ALG-003/004.', 'amber');
      return;
    }
    setSolverRunning(true);
    try {
      const res = await fetch('/api/v1/allocations/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: solverMode,
          requirements: dataset.requirements,
          batches: dataset.batches,
          pledges: dataset.pledges,
          zones: dataset.zones,
          warehouses: dataset.warehouses,
          weights: {
            priority: wPriority,
            deadline: wDeadline,
            remoteness: wRemoteness,
            unmetRatio: wUnmet,
          },
          fairFloorRatio: fairFloor,
          minShelfBufferDays: shelfBuffer,
        }),
      });
      const json = (await res.json()) as {
        result?: AllocationRunResult;
        runtimeMetrics?: { elapsedMs: number; withinFreePlanCpuBudget: boolean };
        error?: { message: string };
      };
      if (!res.ok || !json.result) {
        notify(json.error?.message ?? 'Solver failed.', 'red');
        return;
      }
      setSolverResult(json.result);
      setSolverRuntimeMeta(json.runtimeMetrics ?? null);
      notify(
        `Advisory ${solverMode === 'min_cost_equity' ? 'ALG-004' : 'ALG-003'} run produced ${json.result.proposals.length} proposal(s) in ${json.runtimeMetrics?.elapsedMs ?? json.result.executionMs} ms.`,
        'emerald'
      );
    } catch {
      notify('Network error invoking /api/v1/allocations/recommend.', 'red');
    } finally {
      setSolverRunning(false);
    }
  };

  const runCanonicalConcurrency = async (stress50 = false) => {
    setConcLoading(true);
    try {
      const payload = stress50
        ? {
            requirementQty: 500,
            offers: Array.from({ length: 50 }, (_, i) => ({
              orgLabel: `Org-${String(i + 1).padStart(2, '0')}`,
              batchAvail: 50,
              requestedQty: 20,
              idempotencyKey: `stress_${Date.now()}_${i}`,
            })),
          }
        : {
            requirementQty: 500,
            offers: [
              {
                orgLabel: 'Org A (Kaveri Aid)',
                batchAvail: 600,
                requestedQty: 300,
                idempotencyKey: `canon_a_${Date.now()}`,
              },
              {
                orgLabel: 'Org B (Delta Care)',
                batchAvail: 500,
                requestedQty: 500,
                idempotencyKey: `canon_b_${Date.now()}`,
              },
            ],
          };
      const res = await fetch('/api/v1/allocations/simulate-concurrency', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as ConcurrencyApiResponse;
      if (res.ok) {
        setConcResult(data);
        notify(
          `Concurrency guard verified: C=${data.finalCommittedC} / R=${data.initialRequirementR}, over-allocated=${data.overAllocatedDetected}, negative=${data.negativeInventoryDetected}.`,
          'emerald'
        );
      }
    } catch {
      notify('Failed to run concurrency simulation endpoint.', 'red');
    } finally {
      setConcLoading(false);
    }
  };

  const runBenchmark = async () => {
    setBenchLoading(true);
    try {
      const res = await fetch('/api/v1/benchmark');
      const data = (await res.json()) as { scenarios?: BenchmarkScenarioReport[] };
      if (res.ok && data.scenarios) {
        setBenchReports(data.scenarios);
        notify('Deterministic 3-scenario benchmark completed.', 'emerald');
      }
    } catch {
      notify('Unable to invoke /api/v1/benchmark.', 'red');
    } finally {
      setBenchLoading(false);
    }
  };

  const flagKeys: Array<{ key: keyof OperationalSettings; label: string; desc: string }> = [
    { key: 'publicIncidentInfo', label: 'Public Incident Info', desc: 'Publish active verified incident overview & public relief centres.' },
    { key: 'citizenRequests', label: 'Citizen Requests', desc: 'Allow live citizen assistance request submissions.' },
    { key: 'orgOnboarding', label: 'Org Onboarding', desc: 'Accept new NGO/supplier verification applications.' },
    { key: 'volunteerRegistration', label: 'Volunteer Registration', desc: 'Allow live volunteer profile registration & task matching.' },
    { key: 'liveCommitments', label: 'Live Commitments', desc: 'Enable supplier physical resource pledge submissions.' },
    { key: 'allocationApprovals', label: 'Allocation Approvals', desc: 'Allow atomic coordinator allocation reservations.' },
    { key: 'dispatchManagement', label: 'Dispatch Management', desc: 'Enable consignment QR creation & handover events.' },
    { key: 'distributionRecording', label: 'Distribution Recording', desc: 'Allow aggregate last-mile distribution logging.' },
    { key: 'optionalAiEnabled', label: 'Optional AI Adapter', desc: 'Advisory-only AI assist (requires server AI key + opt-in).' },
  ];

  const openDiscrepancies = dataset.consignments.filter(
    (c) => c.status === 'received_with_discrepancy' && !c.discrepancyResolved
  );

  return (
    <div className="space-y-6">
      {/* Header + Strict Role Surface Separation */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F2F5F7] tracking-tight">
            Command & Governance
          </h1>
          <p className="text-xs text-[#B6C3CE] mt-1">
            Strict privilege separation: Incident Coordinator (allocation & verification) vs Platform Admin (flags, org verification, PII-shielded)
          </p>
        </div>

        <div
          role="group"
          aria-label="Role surface"
          className="inline-flex rounded-md border border-[#F2F5F7]/15 bg-[#0B141D] p-0.5 text-xs"
        >
          <button
            type="button"
            onClick={() => setSurface('coordinator')}
            className={`px-3 py-1.5 rounded font-medium cursor-pointer ${
              surface === 'coordinator'
                ? 'bg-[#F4B942] text-[#101C28] font-semibold'
                : 'text-[#B6C3CE] hover:text-[#F2F5F7]'
            }`}
          >
            Incident Coordinator
          </button>
          <button
            type="button"
            onClick={() => setSurface('platform_admin')}
            className={`px-3 py-1.5 rounded font-medium cursor-pointer ${
              surface === 'platform_admin'
                ? 'bg-[#25394A] text-[#F2F5F7]'
                : 'text-[#B6C3CE] hover:text-[#F2F5F7]'
            }`}
          >
            Platform Admin
          </button>
        </div>
      </div>

      {/* ── INCIDENT COORDINATOR SURFACE ───────────────────────────────────── */}
      {surface === 'coordinator' && (
        <div className="space-y-5">
          <div role="tablist" className="flex flex-wrap gap-1 border-b border-[#F2F5F7]/12 pb-2">
            {(
              [
                ['solver', 'Allocation Engine (ALG-003/004)'],
                ['concurrency', 'Concurrency Guard (300+500)'],
                ['requirements', `Requirements (${dataset.requirements.length})`],
                ['incident', `Incident & Zones (${dataset.zones.length})`],
                [
                  'duplicates',
                  `Duplicates & Discrepancies (${dataset.duplicateReviews.filter((d) => d.decision === 'pending').length + openDiscrepancies.length})`,
                ],
                ['benchmark', 'Benchmark (§37)'],
              ] as Array<[CoordTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={coordTab === id}
                onClick={() => setCoordTab(id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  coordTab === id
                    ? 'bg-[#25394A] text-[#F2F5F7]'
                    : 'text-[#B6C3CE] hover:bg-[#1B2C3B] hover:text-[#F2F5F7]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Allocation Engine */}
          {coordTab === 'solver' && (
            <div className="space-y-4">
              <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display font-semibold text-base text-[#F2F5F7] inline-flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-[#F4B942]" />
                      Advisory Allocation Engine (Read-Only Proposals)
                    </h2>
                    <p className="text-xs text-[#B6C3CE] mt-0.5">
                      Every proposal requires explicit coordinator approval before atomic stock reservation.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Optimization algorithm"
                      value={solverMode}
                      onChange={(e) =>
                        setSolverMode(e.target.value as 'baseline_heuristic' | 'min_cost_equity')
                      }
                      className="bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-1.5 text-xs text-[#F2F5F7]"
                    >
                      <option value="baseline_heuristic">ALG-003 Two-Pass Equitable Baseline</option>
                      <option value="min_cost_equity">ALG-004 Min-Cost Convex-Equity</option>
                    </select>
                    <button
                      type="button"
                      disabled={solverRunning}
                      onClick={() => void runSolver()}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold hover:brightness-105 disabled:opacity-40 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {solverRunning ? 'Solving…' : 'Run Solver'}
                    </button>
                  </div>
                </div>

                <div className="grid sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs tabular-nums">
                  {[
                    ['Priority α', wPriority, setWPriority, 0, 1, 0.05],
                    ['Deadline β', wDeadline, setWDeadline, 0, 1, 0.05],
                    ['Remoteness γ', wRemoteness, setWRemoteness, 0, 1, 0.05],
                    ['Unmet ratio δ', wUnmet, setWUnmet, 0, 1, 0.05],
                    ['Fair floor θ', fairFloor, setFairFloor, 0, 0.8, 0.05],
                  ].map(([label, val, setter, min, max, step]) => (
                    <label key={label as string} className="space-y-1">
                      <span className="flex justify-between text-[#B6C3CE]">
                        <span>{label as string}</span>
                        <span className="font-mono text-[#F2F5F7]">{(val as number).toFixed(2)}</span>
                      </span>
                      <input
                        type="range"
                        min={min as number}
                        max={max as number}
                        step={step as number}
                        value={val as number}
                        onChange={(e) => (setter as (n: number) => void)(Number(e.target.value))}
                        className="w-full accent-[#F4B942]"
                      />
                    </label>
                  ))}
                  <label className="space-y-1">
                    <span className="flex justify-between text-[#B6C3CE]">
                      <span>Shelf buffer</span>
                      <span className="font-mono text-[#F2F5F7]">{shelfBuffer}d</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={14}
                      step={1}
                      value={shelfBuffer}
                      onChange={(e) => setShelfBuffer(Number(e.target.value))}
                      className="w-full accent-[#F4B942]"
                    />
                  </label>
                </div>
              </div>

              {solverResult && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 tabular-nums text-xs">
                    <div className="bg-[#0B141D] border border-[#F2F5F7]/10 rounded p-3">
                      <p className="text-[#B6C3CE]">Proposed Total</p>
                      <p className="font-mono text-lg font-semibold text-[#32B88A]">
                        {formatNumber(solverResult.summary.totalProposed, lang)}
                      </p>
                    </div>
                    <div className="bg-[#0B141D] border border-[#F2F5F7]/10 rounded p-3">
                      <p className="text-[#B6C3CE]">Remaining U After</p>
                      <p className="font-mono text-lg font-semibold text-[#F4B942]">
                        {formatNumber(solverResult.summary.totalRemainingAfter, lang)}
                      </p>
                    </div>
                    <div className="bg-[#0B141D] border border-[#F2F5F7]/10 rounded p-3">
                      <p className="text-[#B6C3CE]">Zones Covered</p>
                      <p className="font-mono text-lg font-semibold text-[#F2F5F7]">
                        {solverResult.summary.zonesCoveredCount} ({solverResult.summary.remoteZonesCoveredCount} remote)
                      </p>
                    </div>
                    <div className="bg-[#0B141D] border border-[#F2F5F7]/10 rounded p-3">
                      <p className="text-[#B6C3CE]">Transport Ton·km</p>
                      <p className="font-mono text-lg font-semibold text-[#F2F5F7]">
                        {solverResult.summary.estimatedTransportTonKm.toFixed(1)}
                      </p>
                    </div>
                    <div className="bg-[#0B141D] border border-[#F2F5F7]/10 rounded p-3">
                      <p className="text-[#B6C3CE]">Worker CPU Time</p>
                      <p className="font-mono text-lg font-semibold text-[#7DD3FC]">
                        {(solverRuntimeMeta?.elapsedMs ?? solverResult.executionMs).toFixed(2)} ms
                      </p>
                      <p className="text-[10px] text-[#B6C3CE]">
                        {solverRuntimeMeta?.withinFreePlanCpuBudget
                          ? 'Within 10 ms Free limit'
                          : 'Exceeds 10 ms Free limit'}
                      </p>
                    </div>
                  </div>

                  {solverResult.infeasibilityReports.length > 0 && (
                    <div className="bg-[#1B2C3B] border border-[#E56860]/40 rounded-lg p-4 space-y-1.5 text-xs">
                      <p className="font-semibold text-[#E56860] flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Infeasibility Reports ({solverResult.infeasibilityReports.length})
                      </p>
                      {solverResult.infeasibilityReports.slice(0, 5).map((rep, i) => (
                        <p key={i} className="text-[#B6C3CE]">
                          <strong className="text-[#F2F5F7]">{rep.zoneName}:</strong> {rep.detail} (shortfall{' '}
                          <span className="font-mono text-[#E56860]">
                            {rep.shortfallQty} {rep.baseUnit}
                          </span>
                          )
                        </p>
                      ))}
                    </div>
                  )}

                  <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg overflow-hidden">
                    <div className="overflow-x-auto cc-scroll">
                      <table className="w-full text-left text-xs tabular-nums">
                        <thead>
                          <tr className="bg-[#101C28]/70 text-[#B6C3CE] border-b border-[#F2F5F7]/10">
                            <th className="py-2.5 px-4">Zone / Resource</th>
                            <th className="py-2.5 px-3">Source Lot</th>
                            <th className="py-2.5 px-3 text-right">Qty</th>
                            <th className="py-2.5 px-3 text-right">Dist</th>
                            <th className="py-2.5 px-3">Explainability</th>
                            <th className="py-2.5 px-4">Approve</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F2F5F7]/8">
                          {solverResult.proposals.slice(0, 15).map((p) => (
                            <tr key={p.proposalId} className="hover:bg-[#25394A]/40">
                              <td className="py-2.5 px-4">
                                <p className="font-medium text-[#F2F5F7]">{p.zoneName}</p>
                                <p className="text-[11px] text-[#B6C3CE]">{p.resourceName}</p>
                              </td>
                              <td className="py-2.5 px-3 font-mono text-[#B6C3CE]">
                                {p.sourceLabel}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#32B88A]">
                                {formatNumber(p.proposedQty, lang)} {p.baseUnit}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-[#B6C3CE]">
                                {p.distanceKm.toFixed(1)} km
                              </td>
                              <td className="py-2.5 px-3 text-[11px] text-[#B6C3CE] max-w-xs">
                                score {p.explanation.scoreBreakdown.totalScore.toFixed(2)} ·{' '}
                                {p.explanation.reason}
                              </td>
                              <td className="py-2.5 px-4">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void approveAllocationAtomic({
                                      requirementId: p.requirementId,
                                      sourceType: p.sourceType,
                                      sourceId: p.sourceId,
                                      requestedQty: p.proposedQty,
                                      idempotencyKey: `sol_${p.proposalId}`,
                                      overrideJustification: `${solverResult.algorithm} approval`,
                                    })
                                  }
                                  className="px-2.5 py-1 rounded bg-[#32B88A] text-[#101C28] font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  Approve & Reserve
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Concurrency Guard (Canonical 300 + 500 vs 500) */}
          {coordTab === 'concurrency' && (
            <div className="space-y-4">
              <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-5 space-y-3">
                <h2 className="font-display font-semibold text-base text-[#F2F5F7] inline-flex items-center gap-2">
                  <Zap className="w-4 h-4 text-[#F4B942]" />
                  Atomic Reservation Concurrency Proof
                </h2>
                <p className="text-xs text-[#B6C3CE] leading-relaxed max-w-3xl">
                  Executes simultaneous reservations against a 500-unit verified requirement via the
                  Cloudflare Worker Fetch API (<span className="font-mono text-[#F2F5F7]">POST /api/v1/allocations/simulate-concurrency</span>).
                  Live production reservations execute identically using Cloud Firestore <span className="font-mono text-[#F2F5F7]">runTransaction</span> with idempotency lock documents.
                </p>
                <div className="flex flex-wrap gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={concLoading}
                    onClick={() => void runCanonicalConcurrency(false)}
                    className="px-4 py-2 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold hover:brightness-105 cursor-pointer"
                  >
                    Run Canonical 300 + 500 vs 500 Split
                  </button>
                  <button
                    type="button"
                    disabled={concLoading}
                    onClick={() => void runCanonicalConcurrency(true)}
                    className="px-4 py-2 rounded-md border border-[#F2F5F7]/20 text-xs font-medium text-[#F2F5F7] hover:bg-[#25394A] cursor-pointer"
                  >
                    Run 50-Parallel × 20-Unit Stress Test
                  </button>
                </div>
              </div>

              {concResult && (
                <div className="bg-[#1B2C3B] border border-[#32B88A]/40 rounded-lg p-5 space-y-4">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
                    <div className="bg-[#101C28] rounded p-3">
                      <p className="text-[#B6C3CE]">Verified Requirement (R)</p>
                      <p className="font-mono text-xl font-semibold text-[#F2F5F7]">
                        {concResult.initialRequirementR}
                      </p>
                    </div>
                    <div className="bg-[#101C28] rounded p-3">
                      <p className="text-[#B6C3CE]">Final Committed (C)</p>
                      <p className="font-mono text-xl font-semibold text-[#32B88A]">
                        {concResult.finalCommittedC}
                      </p>
                    </div>
                    <div className="bg-[#101C28] rounded p-3">
                      <p className="text-[#B6C3CE]">Over-Allocated?</p>
                      <StatusText
                        label={concResult.overAllocatedDetected ? 'YES (FAIL)' : 'NO (0 excess)'}
                        tone={concResult.overAllocatedDetected ? 'red' : 'emerald'}
                        icon={concResult.overAllocatedDetected ? 'error' : 'check'}
                      />
                    </div>
                    <div className="bg-[#101C28] rounded p-3">
                      <p className="text-[#B6C3CE]">Negative Stock?</p>
                      <StatusText
                        label={concResult.negativeInventoryDetected ? 'YES (FAIL)' : 'NO (0 negative)'}
                        tone={concResult.negativeInventoryDetected ? 'red' : 'emerald'}
                        icon={concResult.negativeInventoryDetected ? 'error' : 'check'}
                      />
                    </div>
                  </div>

                  <div className="overflow-x-auto cc-scroll max-h-72">
                    <table className="w-full text-left text-xs tabular-nums">
                      <thead>
                        <tr className="bg-[#101C28]/70 text-[#B6C3CE] border-b border-[#F2F5F7]/10">
                          <th className="py-2 px-3">Organization</th>
                          <th className="py-2 px-3">Outcome</th>
                          <th className="py-2 px-3 text-right">Reserved</th>
                          <th className="py-2 px-3 text-right">Retained Free</th>
                          <th className="py-2 px-3 text-right">Unmet U After</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F2F5F7]/8">
                        {concResult.outcomes.slice(0, 15).map((o, idx) => (
                          <tr key={idx}>
                            <td className="py-2 px-3 text-[#F2F5F7]">{o.orgLabel}</td>
                            <td className="py-2 px-3 font-mono text-[#F4B942]">{o.status}</td>
                            <td className="py-2 px-3 text-right font-mono text-[#32B88A]">
                              {o.reservedQty}
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-[#B6C3CE]">
                              {concResult.batchBalances?.[idx]?.availableQty ?? '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-[#F2F5F7]">
                              {o.remainingUnmet}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Requirements Table */}
          {coordTab === 'requirements' && (
            <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg overflow-hidden">
              <div className="overflow-x-auto cc-scroll">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead>
                    <tr className="bg-[#101C28]/70 text-[#B6C3CE] border-b border-[#F2F5F7]/10">
                      <th className="py-2.5 px-4">Zone / Resource</th>
                      <th className="py-2.5 px-3 text-center">P</th>
                      <th className="py-2.5 px-3 text-right">R</th>
                      <th className="py-2.5 px-3 text-right">D</th>
                      <th className="py-2.5 px-3 text-right">C</th>
                      <th className="py-2.5 px-3 text-right">Unmet U</th>
                      <th className="py-2.5 px-3">Status</th>
                      {mode === 'simulation' && <th className="py-2.5 px-4">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2F5F7]/8">
                    {dataset.requirements.map((r) => {
                      const z = dataset.zones.find((zn) => zn.zoneId === r.zoneId);
                      const cat = CATALOG_BY_ID[r.resourceId];
                      return (
                        <tr key={r.requirementId}>
                          <td className="py-2.5 px-4">
                            <p className="font-medium text-[#F2F5F7]">{z?.name ?? r.zoneId}</p>
                            <p className="text-[11px] text-[#B6C3CE]">
                              {cat?.name ?? r.resourceId} ({r.baseUnit})
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-[#F4B942]">
                            P{r.priorityLevel}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#F2F5F7]">{r.verifiedQty}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#32B88A]">{r.deliveredQty}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#7DD3FC]">{r.committedQty}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#F4B942]">
                            {r.unallocatedQty}
                          </td>
                          <td className="py-2.5 px-3">
                            <StatusText
                              label={r.verificationStatus}
                              tone={r.verificationStatus === 'verified' ? 'emerald' : 'amber'}
                            />
                          </td>
                          {mode === 'simulation' && (
                            <td className="py-2.5 px-4">
                              <button
                                type="button"
                                onClick={() =>
                                  verifyOrReviseRequirement(
                                    r.requirementId,
                                    r.verifiedQty + 50,
                                    r.priorityLevel
                                  )
                                }
                                className="text-[#F4B942] hover:underline cursor-pointer whitespace-nowrap"
                              >
                                Verify +50
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Incident 7-State FSM & Zone Access */}
          {coordTab === 'incident' && (
            <div className="space-y-4">
              {dataset.incident && (
                <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-5 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-mono text-[#F4B942]">{dataset.incident.incidentId}</p>
                      <h2 className="font-display font-semibold text-base text-[#F2F5F7]">
                        7-State Lifecycle: <span className="uppercase">{dataset.incident.status}</span>
                      </h2>
                    </div>
                    <input
                      aria-label="Official DDMA reference"
                      value={officialRef}
                      onChange={(e) => setOfficialRef(e.target.value)}
                      className="bg-[#101C28] border border-[#F2F5F7]/15 rounded px-3 py-1.5 font-mono text-[#F2F5F7]"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(INCIDENT_TRANSITIONS[dataset.incident.status] ?? []).map((nextSt: IncidentStatus) => (
                      <button
                        key={nextSt}
                        type="button"
                        onClick={() => {
                          const res = transitionIncidentStatus(nextSt, officialRef);
                          if (!res.ok && res.error) notify(res.error, 'red');
                        }}
                        className="px-3 py-1.5 rounded bg-[#25394A] border border-[#F2F5F7]/15 text-[#F2F5F7] hover:border-[#F4B942] cursor-pointer"
                      >
                        Transition → {nextSt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-[#101C28]/70 text-[#B6C3CE] border-b border-[#F2F5F7]/10">
                      <th className="py-2.5 px-4">Zone</th>
                      <th className="py-2.5 px-3">Accessibility</th>
                      <th className="py-2.5 px-3">Alt Transport (Boat/Air)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2F5F7]/8">
                    {dataset.zones.map((z) => (
                      <tr key={z.zoneId}>
                        <td className="py-2.5 px-4 font-medium text-[#F2F5F7]">{z.name}</td>
                        <td className="py-2.5 px-3">
                          <select
                            aria-label={`Accessibility for ${z.name}`}
                            disabled={mode !== 'simulation'}
                            value={z.accessibilityStatus}
                            onChange={(e) =>
                              updateZoneAccessibility(z.zoneId, e.target.value as AccessibilityStatus)
                            }
                            className="bg-[#101C28] border border-[#F2F5F7]/15 rounded px-2 py-1 text-[#F2F5F7]"
                          >
                            <option value="accessible">Accessible</option>
                            <option value="restricted">Restricted</option>
                            <option value="cut_off">Cut off</option>
                            <option value="unassessed">Unassessed</option>
                          </select>
                        </td>
                        <td className="py-2.5 px-3">
                          <label className="inline-flex items-center gap-1.5 text-[#B6C3CE] cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={mode !== 'simulation'}
                              checked={Boolean(z.verifiedAlternativeTransport)}
                              onChange={(e) =>
                                updateZoneAccessibility(z.zoneId, z.accessibilityStatus, e.target.checked)
                              }
                              className="accent-[#F4B942]"
                            />
                            <span>Verified route</span>
                          </label>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Duplicates (Human-in-the-Loop — NEVER delete!) & Discrepancies */}
          {coordTab === 'duplicates' && (
            <div className="space-y-4">
              <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-5 space-y-3">
                <h2 className="font-display font-semibold text-base text-[#F2F5F7]">
                  Human-in-the-Loop Duplicate Review Queue (ALG-006 · Zero Auto-Deletion)
                </h2>
                {dataset.duplicateReviews.length === 0 ? (
                  <p className="text-xs text-[#B6C3CE]">No duplicate review candidates queued.</p>
                ) : (
                  <div className="space-y-3">
                    {dataset.duplicateReviews.map((rev) => {
                      const a = dataset.assistanceRequests.find((r) => r.requestId === rev.primaryRequestId);
                      const b = dataset.assistanceRequests.find((r) => r.requestId === rev.candidateRequestId);
                      return (
                        <div
                          key={rev.reviewId}
                          className="bg-[#101C28] border border-[#F2F5F7]/12 rounded-lg p-4 space-y-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[#F4B942]">
                              Score {(rev.similarityScore * 100).toFixed(0)}% · {rev.matchSignals.join(', ')}
                            </span>
                            <StatusText
                              label={rev.decision.replace(/_/g, ' ')}
                              tone={rev.decision === 'pending' ? 'amber' : 'emerald'}
                            />
                          </div>
                          <div className="grid sm:grid-cols-2 gap-3 text-[#B6C3CE]">
                            <div className="p-2.5 rounded bg-[#1B2C3B]">
                              <p className="font-mono text-[#F2F5F7]">Primary: {rev.primaryRequestId}</p>
                              <p>{a?.localityText} · qty {a?.requestedQty}</p>
                              <p className="mt-1">{a?.description}</p>
                            </div>
                            <div className="p-2.5 rounded bg-[#1B2C3B]">
                              <p className="font-mono text-[#F2F5F7]">Candidate: {rev.candidateRequestId}</p>
                              <p>{b?.localityText} · qty {b?.requestedQty}</p>
                              <p className="mt-1">{b?.description}</p>
                            </div>
                          </div>
                          {mode === 'simulation' && rev.decision === 'pending' && (
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  decideDuplicateReview(
                                    rev.reviewId,
                                    'distinct_households',
                                    'Confirmed separate neighbor households'
                                  )
                                }
                                className="px-3 py-1.5 rounded bg-[#32B88A] text-[#101C28] font-semibold cursor-pointer"
                              >
                                Distinct Households
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  decideDuplicateReview(
                                    rev.reviewId,
                                    'confirmed_duplicate',
                                    'Linked without deleting original'
                                  )
                                }
                                className="px-3 py-1.5 rounded bg-[#F4B942] text-[#101C28] font-semibold cursor-pointer"
                              >
                                Confirm Duplicate (Preserve Both)
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  decideDuplicateReview(rev.reviewId, 'appealed', 'Escalated for field check')
                                }
                                className="px-3 py-1.5 rounded border border-[#F2F5F7]/20 text-[#F2F5F7] cursor-pointer"
                              >
                                Appeal
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {openDiscrepancies.length > 0 && (
                <div className="bg-[#1B2C3B] border border-[#E56860]/40 rounded-lg p-5 space-y-3 text-xs">
                  <h2 className="font-display font-semibold text-base text-[#F2F5F7]">
                    Open Delivery Discrepancies ({openDiscrepancies.length})
                  </h2>
                  {openDiscrepancies.map((c) => (
                    <div
                      key={c.consignmentId}
                      className="bg-[#101C28] rounded p-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <p className="font-mono text-[#E56860]">
                          {c.consignmentId} · Damaged {c.damagedQty} · Shortage {c.shortageQty} {c.baseUnit}
                        </p>
                        <p className="text-[#B6C3CE]">{c.discrepancyNotes || 'Reported at handover'}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          resolveDiscrepancy(c.consignmentId, 'Shortage logged & replacement scheduled')
                        }
                        className="px-3 py-1.5 rounded bg-[#32B88A] text-[#101C28] font-semibold cursor-pointer"
                      >
                        Resolve & Audit
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Reproducible 3-Scenario Benchmark */}
          {coordTab === 'benchmark' && (
            <div className="space-y-4">
              <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-semibold text-base text-[#F2F5F7] inline-flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-[#F4B942]" />
                    Deterministic 3-Scenario Synthetic Benchmark (§37)
                  </h2>
                  <p className="text-xs text-[#B6C3CE] mt-0.5">
                    Includes honest abundant single-agency parity control case (SIM-BENCH-03). Synthetic simulation only.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={benchLoading}
                  onClick={() => void runBenchmark()}
                  className="px-4 py-2 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold hover:brightness-105 cursor-pointer"
                >
                  {benchLoading ? 'Running…' : 'Execute /api/v1/benchmark'}
                </button>
              </div>

              {benchReports && (
                <div className="space-y-4">
                  {benchReports.map((sc) => (
                    <div
                      key={sc.scenarioId}
                      className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg overflow-hidden"
                    >
                      <div className="px-4 py-3 border-b border-[#F2F5F7]/10">
                        <p className="font-mono text-[11px] text-[#F4B942]">{sc.scenarioId}</p>
                        <h3 className="font-display font-semibold text-sm text-[#F2F5F7]">
                          {sc.title} (Demand R={sc.strategies[0]?.totalVerifiedDemand ?? 0})
                        </h3>
                        <p className="text-xs text-[#B6C3CE] mt-0.5">{sc.note}</p>
                      </div>
                      <div className="overflow-x-auto cc-scroll">
                        <table className="w-full text-left text-xs tabular-nums">
                          <thead>
                            <tr className="bg-[#101C28]/70 text-[#B6C3CE] border-b border-[#F2F5F7]/10">
                              <th className="py-2 px-4">Strategy</th>
                              <th className="py-2 px-3 text-right">Demand Met</th>
                              <th className="py-2 px-3 text-right">Excess Waste</th>
                              <th className="py-2 px-3 text-right">Gini</th>
                              <th className="py-2 px-3 text-right">Remote %</th>
                              <th className="py-2 px-3 text-right">Ton·km</th>
                              <th className="py-2 px-4 text-right">CPU ms</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#F2F5F7]/8">
                            {sc.strategies.map((r) => (
                              <tr key={r.strategy}>
                                <td className="py-2 px-4 font-medium text-[#F2F5F7]">{r.label}</td>
                                <td className="py-2 px-3 text-right font-mono text-[#32B88A]">
                                  {r.effectiveDelivered}
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-[#E56860]">
                                  {r.excessOverAllocation}
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-[#F2F5F7]">
                                  {r.equityGini.toFixed(3)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-[#F4B942]">
                                  {r.remoteZoneCoveragePct.toFixed(1)}%
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-[#B6C3CE]">
                                  {r.estimatedTransportTonKm.toFixed(2)}
                                </td>
                                <td className="py-2 px-4 text-right font-mono text-[#7DD3FC]">
                                  {r.executionMs.toFixed(2)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── PLATFORM ADMIN SURFACE (PII-SHIELDED) ─────────────────────────── */}
      {surface === 'platform_admin' && (
        <div className="space-y-5">
          <div className="bg-[#1B2C3B] border border-[#32B88A]/35 rounded-lg p-3.5 flex items-start gap-2.5 text-xs">
            <Lock className="w-4 h-4 text-[#32B88A] shrink-0 mt-0.5" />
            <p className="text-[#B6C3CE]">
              <strong className="text-[#F2F5F7]">Platform Admin PII Shield Active:</strong> Deployed{' '}
              <span className="font-mono text-[#F2F5F7]">firestore.rules</span> block{' '}
              <span className="font-mono text-[#F2F5F7]">platform_admin</span> from reading raw{' '}
              <span className="font-mono text-[#F2F5F7]">assistanceRequests</span>,{' '}
              <span className="font-mono text-[#F2F5F7]">duplicateReviews</span>, or sensitive shelters without an explicit incident verifier membership.
            </p>
          </div>

          <div role="tablist" className="flex flex-wrap gap-1 border-b border-[#F2F5F7]/12 pb-2">
            {(
              [
                ['flags', 'Operational Feature Flags (9)'],
                ['orgs', `Org Verification (${dataset.orgApplications.length})`],
                ['health', 'Worker & Firebase Health'],
                ['audit', `Audit Logs (${dataset.auditLogs.length})`],
              ] as Array<[AdminTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={adminTab === id}
                onClick={() => setAdminTab(id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  adminTab === id
                    ? 'bg-[#25394A] text-[#F2F5F7]'
                    : 'text-[#B6C3CE] hover:bg-[#1B2C3B] hover:text-[#F2F5F7]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {adminTab === 'flags' && (
            <div className="space-y-4">
              <div className="bg-[#1B2C3B] border border-[#E56860]/50 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-sm font-display font-semibold text-[#E56860] inline-flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4" />
                    Master Emergency Suspension Switch
                  </p>
                  <p className="text-xs text-[#B6C3CE]">
                    Immediately pauses operational allocation approvals & writes with an immutable audit entry.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void updateOperationalSettings(
                      {
                        ...dataset.settings,
                        emergencySuspension: !dataset.settings.emergencySuspension,
                        suspensionBanner: !dataset.settings.emergencySuspension
                          ? 'EMERGENCY SUSPENSION ACTIVE — Operational mutations paused pending coordinator review.'
                          : '',
                      },
                      flagReason
                    )
                  }
                  className={`px-4 py-2 rounded-md text-xs font-semibold cursor-pointer ${
                    dataset.settings.emergencySuspension
                      ? 'bg-[#32B88A] text-[#101C28]'
                      : 'bg-[#E56860] text-[#101C28]'
                  }`}
                >
                  {dataset.settings.emergencySuspension ? 'Lift Suspension' : 'Activate Emergency Suspension'}
                </button>
              </div>

              <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 space-y-3 text-xs">
                <label className="block">
                  <span className="text-[#B6C3CE]">Mandatory audit reason for flag updates</span>
                  <input
                    type="text"
                    value={flagReason}
                    onChange={(e) => setFlagReason(e.target.value)}
                    className="mt-1 w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded px-3 py-2 text-[#F2F5F7]"
                  />
                </label>

                <div className="divide-y divide-[#F2F5F7]/8">
                  {flagKeys.map(({ key, label, desc }) => {
                    const enabled = Boolean(dataset.settings[key]);
                    return (
                      <div key={key} className="py-3 flex items-center justify-between gap-4">
                        <div>
                          <p className="font-medium text-[#F2F5F7]">{label}</p>
                          <p className="text-[11px] text-[#B6C3CE]">{desc}</p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          aria-label={label}
                          onClick={() =>
                            void updateOperationalSettings(
                              { ...dataset.settings, [key]: !enabled },
                              flagReason
                            )
                          }
                          className={`px-3 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                            enabled
                              ? 'bg-[#32B88A] text-[#101C28]'
                              : 'bg-[#101C28] border border-[#F2F5F7]/20 text-[#B6C3CE]'
                          }`}
                        >
                          {enabled ? 'Enabled' : 'Disabled'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {adminTab === 'orgs' && (
            <div className="space-y-4">
              {dataset.orgApplications.length > 0 && (
                <div className="space-y-2">
                  <h3 className="font-display font-semibold text-sm text-[#F2F5F7]">
                    Pending Onboarding Applications
                  </h3>
                  {dataset.orgApplications.map((app) => (
                    <div
                      key={app.appId}
                      className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#F2F5F7]">{app.orgName}</p>
                        <p className="font-mono text-[#B6C3CE]">
                          {app.orgType} · {app.registrationNumber} · status: {app.status}
                        </p>
                      </div>
                      {mode === 'simulation' && app.status === 'submitted' && (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              reviewOrgApplication(app.appId, 'approved', 'Verified registration docs')
                            }
                            className="px-3 py-1.5 rounded bg-[#32B88A] text-[#101C28] font-semibold cursor-pointer"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              reviewOrgApplication(app.appId, 'rejected', 'Incomplete registration')
                            }
                            className="px-3 py-1.5 rounded border border-[#E56860]/50 text-[#E56860] cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <h3 className="font-display font-semibold text-sm text-[#F2F5F7]">
                  Registered Organizations ({dataset.organizations.length})
                </h3>
                {dataset.organizations.map((o) => (
                  <div
                    key={o.orgId}
                    className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-medium text-[#F2F5F7]">{o.name}</p>
                      <p className="font-mono text-[11px] text-[#B6C3CE]">{o.registrationNumber}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <StatusText
                        label={o.verificationStatus}
                        tone={o.verificationStatus === 'verified' ? 'emerald' : 'amber'}
                      />
                      {mode === 'simulation' && (
                        <button
                          type="button"
                          onClick={() =>
                            setOrganizationStatus(
                              o.orgId,
                              o.verificationStatus === 'verified' ? 'suspended' : 'verified'
                            )
                          }
                          className="text-[#F4B942] hover:underline cursor-pointer"
                        >
                          {o.verificationStatus === 'verified' ? 'Suspend' : 'Restore'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {adminTab === 'health' && (
            <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-semibold text-sm text-[#F2F5F7] inline-flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#32B88A]" />
                  Cloudflare Worker & Firebase Readiness Probe (/api/health)
                </h3>
                <button
                  type="button"
                  onClick={() => void refreshHealth(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#25394A] text-[#F2F5F7] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Run Live REST Probe
                </button>
              </div>
              <pre className="bg-[#0B141D] border border-[#F2F5F7]/10 rounded p-4 overflow-x-auto font-mono text-[11px] text-[#B6C3CE] leading-relaxed">
                {JSON.stringify({ apiHealth: health, clientFirestoreProbe: liveConnection }, null, 2)}
              </pre>
            </div>
          )}

          {adminTab === 'audit' && (
            <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 space-y-3">
              <input
                aria-label="Filter audit logs"
                placeholder="Filter by action, collection, or summary..."
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                className="w-full max-w-sm bg-[#101C28] border border-[#F2F5F7]/15 rounded px-3 py-1.5 text-xs text-[#F2F5F7]"
              />
              <div className="divide-y divide-[#F2F5F7]/8 text-xs max-h-96 overflow-y-auto cc-scroll">
                {dataset.auditLogs
                  .filter((l) =>
                    `${l.action} ${l.targetCollection} ${l.summary}`
                      .toLowerCase()
                      .includes(auditFilter.toLowerCase())
                  )
                  .map((log) => (
                    <div key={log.auditId} className="py-2.5 flex flex-wrap justify-between gap-2">
                      <div>
                        <span className="font-mono text-[#F4B942] mr-2">{log.action}</span>
                        <span className="text-[#F2F5F7]">{log.summary}</span>
                        {log.reason && (
                          <p className="text-[11px] text-[#B6C3CE] mt-0.5">Reason: {log.reason}</p>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-[#B6C3CE]">
                        <CheckCircle2 className="w-3 h-3 inline mr-1 text-[#32B88A]" />
                        {log.actorRole} · {formatDateTime(log.createdAt, lang)}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
