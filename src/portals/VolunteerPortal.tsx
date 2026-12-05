import { useMemo, useState } from 'react';
import { Award, Ban, CheckCircle2, ShieldAlert, Users } from 'lucide-react';
import { evaluateVolunteerEligibility } from '../domain/volunteers';
import { formatDateTime, t } from '../i18n/translations';
import { useReliefGrid } from '../state/ReliefGridContext';
import { StatusText } from '../components/StatusText';

export function VolunteerPortal() {
  const {
    lang,
    mode,
    dataset,
    activeVolunteerUid,
    saveVolunteerProfile,
    assignVolunteerTask,
    updateTaskAssignmentStatus,
  } = useReliefGrid();

  const currentProfile = useMemo(
    () =>
      dataset.volunteers.find((v) => v.uid === activeVolunteerUid) ?? {
        uid: activeVolunteerUid,
        displayName: 'Field Volunteer',
        ageBracket: '18_plus' as const,
        skills: ['warehouse', 'food_packaging', 'translation'],
        verifiedQualifications: [],
        languages: ['en', 'hi'],
        availabilitySlots: [],
        preferredDistricts: ['Thanjavur', 'Tiruchirappalli'],
        verificationStatus: 'pending' as const,
        activeAssignmentsCount: 0,
        maxConcurrentTasks: 2,
        safetyPolicyAcceptedAt: new Date().toISOString(),
      },
    [dataset.volunteers, activeVolunteerUid]
  );

  const [displayName, setDisplayName] = useState(currentProfile.displayName);
  const [ageBracket, setAgeBracket] = useState<'18_plus' | 'under_18'>(currentProfile.ageBracket);
  const [skillsText, setSkillsText] = useState(currentProfile.skills.join(', '));
  const [languagesText, setLanguagesText] = useState(currentProfile.languages.join(', '));
  const [districtsText, setDistrictsText] = useState(currentProfile.preferredDistricts.join(', '));
  const [maxTasks, setMaxTasks] = useState(String(currentProfile.maxConcurrentTasks));
  const [confirmTaskId, setConfirmTaskId] = useState<string | null>(null);
  const [showRoster, setShowRoster] = useState(false);

  const myAssignments = useMemo(
    () => dataset.taskAssignments.filter((a) => a.uid === activeVolunteerUid),
    [dataset.taskAssignments, activeVolunteerUid]
  );

  const activePairs = useMemo(
    () =>
      myAssignments
        .filter((a) => ['proposed', 'accepted', 'active'].includes(a.status))
        .map((a) => ({
          assignment: a,
          task: dataset.tasks.find((tk) => tk.taskId === a.taskId)!,
        }))
        .filter((x) => Boolean(x.task)),
    [myAssignments, dataset.tasks]
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveVolunteerProfile({
      displayName: displayName.trim() || 'Volunteer',
      ageBracket,
      skills: skillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      languages: languagesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      preferredDistricts: districtsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      maxConcurrentTasks: Math.max(1, Math.min(5, Number(maxTasks) || 2)),
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F2F5F7] tracking-tight">
            {t(lang, 'navVolunteer')} Portal
          </h1>
          <p className="text-xs text-[#B6C3CE] mt-1">
            Deterministic ALG-005 matching · Shift overlap, age-bracket & hazardous-task safety gates
          </p>
        </div>
        {dataset.volunteers.length > 0 && (
          <button
            type="button"
            onClick={() => setShowRoster((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#F2F5F7]/15 text-xs text-[#F2F5F7] hover:bg-[#25394A] cursor-pointer"
          >
            <Users className="w-3.5 h-3.5 text-[#F4B942]" />
            {showRoster ? 'Hide Roster' : `Inspect Roster (${dataset.volunteers.length})`}
          </button>
        )}
      </div>

      {/* Hazardous Self-Assignment Hard-Block Notice */}
      <div className="bg-[#1B2C3B] border border-[#F4B942]/40 rounded-lg p-3.5 flex items-start gap-2.5 text-xs">
        <ShieldAlert className="w-4 h-4 text-[#F4B942] shrink-0 mt-0.5" />
        <p className="text-[#B6C3CE] leading-relaxed">{t(lang, 'hazardousVolunteerNote')}</p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Volunteer Profile Editor */}
        <section className="lg:col-span-4 bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-5 space-y-4 h-fit">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-semibold text-base text-[#F2F5F7]">
              Volunteer Profile
            </h2>
            <StatusText
              label={currentProfile.verificationStatus}
              tone={currentProfile.verificationStatus === 'verified' ? 'emerald' : 'amber'}
              icon={currentProfile.verificationStatus === 'verified' ? 'check' : 'clock'}
            />
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-3 text-xs">
            <div>
              <label htmlFor="vol-name" className="block text-[#B6C3CE] mb-1">
                Display name
              </label>
              <input
                id="vol-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-2 text-sm text-[#F2F5F7]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="vol-age" className="block text-[#B6C3CE] mb-1">
                  Age bracket
                </label>
                <select
                  id="vol-age"
                  value={ageBracket}
                  onChange={(e) => setAgeBracket(e.target.value as '18_plus' | 'under_18')}
                  className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-2.5 py-2 text-xs text-[#F2F5F7]"
                >
                  <option value="18_plus">18+ Adult</option>
                  <option value="under_18">Under 18 (Field Restricted)</option>
                </select>
              </div>
              <div>
                <label htmlFor="vol-max" className="block text-[#B6C3CE] mb-1">
                  Max concurrent tasks
                </label>
                <input
                  id="vol-max"
                  type="number"
                  min={1}
                  max={5}
                  value={maxTasks}
                  onChange={(e) => setMaxTasks(e.target.value)}
                  className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-2.5 py-2 text-xs font-mono text-[#F2F5F7]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="vol-skills" className="block text-[#B6C3CE] mb-1">
                Skills (comma-separated)
              </label>
              <input
                id="vol-skills"
                type="text"
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-2 text-xs text-[#F2F5F7]"
              />
            </div>

            <div>
              <label htmlFor="vol-langs" className="block text-[#B6C3CE] mb-1">
                Languages
              </label>
              <input
                id="vol-langs"
                type="text"
                value={languagesText}
                onChange={(e) => setLanguagesText(e.target.value)}
                className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-2 text-xs text-[#F2F5F7]"
              />
            </div>

            <div>
              <label htmlFor="vol-dist" className="block text-[#B6C3CE] mb-1">
                Preferred districts
              </label>
              <input
                id="vol-dist"
                type="text"
                value={districtsText}
                onChange={(e) => setDistrictsText(e.target.value)}
                className="w-full bg-[#101C28] border border-[#F2F5F7]/15 rounded-md px-3 py-2 text-xs text-[#F2F5F7]"
              />
            </div>

            <button
              type="submit"
              className="w-full px-4 py-2 rounded-md bg-[#25394A] border border-[#F2F5F7]/15 text-xs font-semibold text-[#F2F5F7] hover:bg-[#2F475C] cursor-pointer"
            >
              Save Profile & Safety Policy
            </button>
          </form>

          {currentProfile.verifiedQualifications.length > 0 && (
            <div className="pt-3 border-t border-[#F2F5F7]/10 space-y-1.5">
              <p className="text-[11px] font-medium text-[#32B88A] flex items-center gap-1">
                <Award className="w-3.5 h-3.5" />
                Verified qualifications
              </p>
              {currentProfile.verifiedQualifications.map((q) => (
                <p key={q.code} className="text-xs text-[#B6C3CE]">
                  {q.label} <span className="font-mono text-[11px]">({q.code})</span>
                </p>
              ))}
            </div>
          )}
        </section>

        {/* Deterministic Task Matching Feed (ALG-005) */}
        <section className="lg:col-span-8 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-semibold text-base text-[#F2F5F7]">
              Task Matching Feed ({dataset.tasks.length} tasks)
            </h2>
            <span className="text-xs text-[#B6C3CE] tabular-nums">
              Active workload: {currentProfile.activeAssignmentsCount}/{currentProfile.maxConcurrentTasks}
            </span>
          </div>

          {dataset.tasks.length === 0 ? (
            <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-8 text-center text-sm text-[#B6C3CE]">
              No active volunteer tasks published in {mode === 'live' ? 'Live Firebase' : 'this dataset'}.
            </div>
          ) : (
            <div className="space-y-3">
              {dataset.tasks.map((task) => {
                const evaluation = evaluateVolunteerEligibility(
                  currentProfile,
                  task,
                  activePairs,
                  'self'
                );
                const alreadyMine = myAssignments.some(
                  (a) => a.taskId === task.taskId && ['accepted', 'active', 'completed'].includes(a.status)
                );
                return (
                  <div
                    key={task.taskId}
                    className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-mono text-[#B6C3CE]">
                          {task.category.replace(/_/g, ' ')} · {task.district} · Slots{' '}
                          {task.slotsFilled}/{task.slotsNeeded}
                        </p>
                        <h3 className="font-display font-semibold text-sm text-[#F2F5F7] mt-0.5">
                          {lang === 'hi' && task.titleHi ? task.titleHi : task.title}
                        </h3>
                      </div>
                      {task.isHazardousOrSpecialized ? (
                        <StatusText label="Hazardous / Coordinator Only" tone="red" icon="block" />
                      ) : evaluation.eligible ? (
                        <StatusText
                          label={`Match ${(evaluation.matchScore * 100).toFixed(0)}%`}
                          tone="emerald"
                          icon="check"
                        />
                      ) : (
                        <StatusText label="Blocked" tone="amber" icon="warn" />
                      )}
                    </div>

                    <p className="text-xs text-[#B6C3CE] tabular-nums">
                      Shift: {formatDateTime(task.shiftStart, lang)} → {formatDateTime(task.shiftEnd, lang)} ·
                      Languages: {task.requiredLanguages.join(', ') || 'Any'} ·
                      {task.minAge18 ? ' 18+ required' : ' All ages'}
                    </p>

                    {!evaluation.eligible && evaluation.blockingReasons.length > 0 && (
                      <div className="bg-[#101C28] border border-[#E56860]/30 rounded p-2.5 text-xs text-[#E56860] space-y-0.5">
                        {evaluation.blockingReasons.map((reason, idx) => (
                          <p key={idx} className="flex items-start gap-1.5">
                            <Ban className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{reason}</span>
                          </p>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] font-mono text-[#B6C3CE]">
                        lang {(evaluation.scoreBreakdown.languageOverlap * 100).toFixed(0)} · skill{' '}
                        {(evaluation.scoreBreakdown.skillMatch * 100).toFixed(0)} · dist{' '}
                        {(evaluation.scoreBreakdown.districtMatch * 100).toFixed(0)} · load{' '}
                        {(evaluation.scoreBreakdown.workloadHeadroom * 100).toFixed(0)}
                      </span>
                      {alreadyMine ? (
                        <StatusText label="Assigned to you" tone="emerald" icon="check" />
                      ) : (
                        <button
                          type="button"
                          disabled={!evaluation.eligible}
                          onClick={() => setConfirmTaskId(task.taskId)}
                          className="px-3 py-1.5 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold hover:brightness-105 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {task.isHazardousOrSpecialized ? 'Self-Assign Blocked' : 'Self-Assign Task'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* My Active Assignments */}
          {myAssignments.length > 0 && (
            <div className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg p-4 space-y-3">
              <h3 className="font-display font-semibold text-sm text-[#F2F5F7]">
                My Assignments ({myAssignments.length})
              </h3>
              <div className="space-y-2">
                {myAssignments.map((a) => {
                  const tk = dataset.tasks.find((x) => x.taskId === a.taskId);
                  return (
                    <div
                      key={a.assignmentId}
                      className="bg-[#101C28] border border-[#F2F5F7]/10 rounded p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-medium text-[#F2F5F7]">{tk?.title ?? a.taskId}</p>
                        <p className="text-[11px] text-[#B6C3CE] font-mono">
                          status: {a.status} {a.hoursLogged ? `· ${a.hoursLogged}h logged` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {a.status === 'accepted' && (
                          <button
                            type="button"
                            onClick={() => updateTaskAssignmentStatus(a.assignmentId, 'active')}
                            className="px-2.5 py-1 rounded bg-[#25394A] text-[#F2F5F7] cursor-pointer"
                          >
                            Start Shift
                          </button>
                        )}
                        {(a.status === 'accepted' || a.status === 'active') && (
                          <button
                            type="button"
                            onClick={() =>
                              updateTaskAssignmentStatus(a.assignmentId, 'completed', 4, 'Shift completed safely.')
                            }
                            className="px-2.5 py-1 rounded bg-[#32B88A] text-[#101C28] font-semibold cursor-pointer"
                          >
                            Mark Completed (4h)
                          </button>
                        )}
                        {a.status === 'completed' && (
                          <CheckCircle2 className="w-4 h-4 text-[#32B88A]" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Optional 100-Volunteer Roster Preview */}
      {showRoster && dataset.volunteers.length > 0 && (
        <section className="bg-[#1B2C3B] border border-[#F2F5F7]/12 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#F2F5F7]/10 text-sm font-display font-semibold text-[#F2F5F7]">
            Simulated Volunteer Roster (showing 20 of {dataset.volunteers.length})
          </div>
          <div className="overflow-x-auto cc-scroll">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="bg-[#101C28]/70 text-[#B6C3CE] border-b border-[#F2F5F7]/10">
                  <th className="py-2 px-4">Volunteer</th>
                  <th className="py-2 px-3">Age</th>
                  <th className="py-2 px-3">Skills</th>
                  <th className="py-2 px-3">Verified Quals</th>
                  <th className="py-2 px-3 text-right">Load</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F5F7]/8">
                {dataset.volunteers.slice(0, 20).map((v) => (
                  <tr key={v.uid}>
                    <td className="py-2 px-4 text-[#F2F5F7]">{v.displayName}</td>
                    <td className="py-2 px-3 font-mono text-[#B6C3CE]">{v.ageBracket}</td>
                    <td className="py-2 px-3 text-[#B6C3CE]">{v.skills.slice(0, 3).join(', ')}</td>
                    <td className="py-2 px-3 font-mono text-[#32B88A]">
                      {v.verifiedQualifications.map((q) => q.code).join(', ') || '—'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-[#F2F5F7]">
                      {v.activeAssignmentsCount}/{v.maxConcurrentTasks}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Safety Acknowledgement Modal */}
      {confirmTaskId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm safety policy"
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div className="bg-[#1B2C3B] border border-[#F2F5F7]/15 rounded-lg max-w-md w-full p-5 space-y-4">
            <h2 className="font-display font-semibold text-base text-[#F2F5F7]">
              Safety Policy Acknowledgement
            </h2>
            <p className="text-xs text-[#B6C3CE] leading-relaxed">
              I confirm this is a non-hazardous support task, I meet the age and shift requirements,
              and I will report any unsafe field conditions directly to the local incident coordinator
              or call 112.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmTaskId(null)}
                className="px-3 py-1.5 rounded-md border border-[#F2F5F7]/20 text-xs text-[#F2F5F7] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  assignVolunteerTask(confirmTaskId, 'self');
                  setConfirmTaskId(null);
                }}
                className="px-4 py-1.5 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold cursor-pointer"
              >
                Acknowledge & Accept Task
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
