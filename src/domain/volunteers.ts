import type { TaskAssignment, VolunteerProfile, VolunteerTask } from './types';

export interface EligibilityResult {
  eligible: boolean;
  canSelfAssign: boolean;
  requiresCoordinatorApproval: boolean;
  blockingReasons: string[];
  matchScore: number; // 0..1
  scoreBreakdown: {
    languageOverlap: number;
    skillMatch: number;
    districtMatch: number;
    workloadHeadroom: number;
  };
}

export function shiftsOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string
): boolean {
  const sA = Date.parse(startA);
  const eA = Date.parse(endA);
  const sB = Date.parse(startB);
  const eB = Date.parse(endB);
  if ([sA, eA, sB, eB].some((x) => Number.isNaN(x))) return false;
  return sA < eB && sB < eA;
}

/**
 * ALG-005 Deterministic Volunteer Matching & Hard Safety Gatekeeper.
 * - Enforces 18+ age gate on field tasks
 * - Enforces active, unexpired verified qualifications
 * - Blocks self-assignment to hazardous/medical/rescue tasks (always requires coordinator approval)
 * - Prevents overlapping shifts and exceeding maxConcurrentTasks
 */
export function evaluateVolunteerEligibility(
  profile: VolunteerProfile,
  task: VolunteerTask,
  existingAssignments: Array<{ assignment: TaskAssignment; task: VolunteerTask }>,
  actorMode: 'self' | 'coordinator',
  nowIso = new Date().toISOString()
): EligibilityResult {
  const blockingReasons: string[] = [];
  const nowMs = Date.parse(nowIso);

  if (task.status !== 'open' && task.status !== 'assigned') {
    blockingReasons.push(`Task is currently '${task.status}'.`);
  }
  if (task.slotsFilled >= task.slotsNeeded) {
    blockingReasons.push('All volunteer slots for this task are filled.');
  }
  if (task.minAge18 && profile.ageBracket !== '18_plus') {
    blockingReasons.push('Minimum age 18+ required for this operational field task.');
  }

  // Active unexpired verified qualification codes
  const activeQuals = new Set(
    profile.verifiedQualifications
      .filter((q) => Date.parse(q.expiresAt) > nowMs)
      .map((q) => q.code)
  );
  for (const reqQual of task.requiredQualifications) {
    if (!activeQuals.has(reqQual)) {
      blockingReasons.push(`Missing active verified qualification: ${reqQual}.`);
    }
  }

  // Duplicate assignment guard
  const alreadyAssigned = existingAssignments.some(
    (e) =>
      e.assignment.taskId === task.taskId &&
      e.assignment.uid === profile.uid &&
      ['proposed', 'accepted', 'active'].includes(e.assignment.status)
  );
  if (alreadyAssigned) {
    blockingReasons.push('Volunteer is already assigned to this task.');
  }

  // Workload cap check
  const activeCount = existingAssignments.filter(
    (e) =>
      e.assignment.uid === profile.uid &&
      ['accepted', 'active'].includes(e.assignment.status)
  ).length;
  const effectiveActive = Math.max(activeCount, profile.activeAssignmentsCount);
  if (effectiveActive >= profile.maxConcurrentTasks) {
    blockingReasons.push(
      `Workload cap reached (${effectiveActive}/${profile.maxConcurrentTasks} concurrent tasks).`
    );
  }

  // Shift overlap check
  for (const item of existingAssignments) {
    if (
      item.assignment.uid === profile.uid &&
      ['accepted', 'active'].includes(item.assignment.status) &&
      shiftsOverlap(task.shiftStart, task.shiftEnd, item.task.shiftStart, item.task.shiftEnd)
    ) {
      blockingReasons.push(`Shift overlaps with assigned task '${item.task.title}'.`);
      break;
    }
  }

  // Hard safety prohibition on self-assigning hazardous/specialized tasks
  const requiresCoordinatorApproval = task.isHazardousOrSpecialized;
  if (task.isHazardousOrSpecialized && actorMode === 'self') {
    blockingReasons.push(
      'Self-assignment is prohibited for hazardous, medical, or rescue tasks. Requires authorized coordinator assignment and qualification verification.'
    );
  }

  // Deterministic ranking score
  const reqLangs = task.requiredLanguages;
  const volLangs = new Set(profile.languages.map((l) => l.toLowerCase()));
  const languageOverlap =
    reqLangs.length === 0
      ? 1
      : reqLangs.filter((l) => volLangs.has(l.toLowerCase())).length / reqLangs.length;

  const volSkills = new Set(profile.skills.map((s) => s.toLowerCase()));
  const categorySkillHit = volSkills.has(task.category.toLowerCase()) ? 1 : 0;
  const partialSkillHit = profile.skills.some((s) =>
    task.category.toLowerCase().includes(s.toLowerCase().split('_')[0])
  )
    ? 0.65
    : 0.25;
  const skillMatch = categorySkillHit === 1 ? 1 : partialSkillHit;

  const districtMatch = profile.preferredDistricts.some(
    (d) => d.toLowerCase() === task.district.toLowerCase()
  )
    ? 1
    : 0.2;

  const workloadHeadroom = Math.max(
    0,
    (profile.maxConcurrentTasks - effectiveActive) / Math.max(1, profile.maxConcurrentTasks)
  );

  const matchScore =
    Math.round(
      (languageOverlap * 0.35 +
        skillMatch * 0.35 +
        districtMatch * 0.2 +
        workloadHeadroom * 0.1) *
        1000
    ) / 1000;

  return {
    eligible: blockingReasons.length === 0,
    canSelfAssign: !task.isHazardousOrSpecialized && blockingReasons.length === 0,
    requiresCoordinatorApproval,
    blockingReasons,
    matchScore,
    scoreBreakdown: {
      languageOverlap: Math.round(languageOverlap * 100) / 100,
      skillMatch: Math.round(skillMatch * 100) / 100,
      districtMatch,
      workloadHeadroom: Math.round(workloadHeadroom * 100) / 100,
    },
  };
}

export function rankVolunteersForTask(
  volunteers: VolunteerProfile[],
  task: VolunteerTask,
  existingAssignments: Array<{ assignment: TaskAssignment; task: VolunteerTask }>,
  nowIso = new Date().toISOString()
): Array<{ profile: VolunteerProfile; evaluation: EligibilityResult }> {
  return volunteers
    .map((profile) => ({
      profile,
      evaluation: evaluateVolunteerEligibility(profile, task, existingAssignments, 'coordinator', nowIso),
    }))
    .sort((a, b) => {
      if (a.evaluation.eligible !== b.evaluation.eligible) {
        return a.evaluation.eligible ? -1 : 1;
      }
      if (b.evaluation.matchScore !== a.evaluation.matchScore) {
        return b.evaluation.matchScore - a.evaluation.matchScore;
      }
      return a.profile.uid.localeCompare(b.profile.uid);
    });
}
