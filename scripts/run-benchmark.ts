import { runAlgorithmicBenchmark } from '../src/domain/simulation';

const reports = runAlgorithmicBenchmark();
console.log('=== RELIEFGRID ALGORITHMIC BENCHMARK (SIMULATED DATA ONLY) ===\n');
for (const r of reports) {
  console.log(`${r.scenarioId}: ${r.title} (seed=${r.seed})`);
  console.log(`Note: ${r.note}`);
  console.table(
    r.strategies.map((s) => ({
      Strategy: s.label,
      Demand: s.totalVerifiedDemand,
      EffectiveMet: s.effectiveDelivered,
      Unmet: s.unmetVerifiedDemand,
      ExcessWaste: s.excessOverAllocation,
      DupCommits: s.duplicateCommitments,
      UtilPct: s.inventoryUtilizationPct,
      Gini: s.equityGini,
      RemotePct: s.remoteZoneCoveragePct,
      TonKm: s.estimatedTransportTonKm,
      TimeMs: s.executionMs,
    }))
  );
  console.log('');
}
