import { useEffect, useMemo, useRef, useState } from 'react';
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
    authUser,
    handleSignIn,
    profile,
    personalWorkspaceLoading,
    saveVolunteerProfile,
    assignVolunteerTask,
    updateTaskAssignmentStatus,
    notify,
  } = useReliefGrid();

  const currentProfile = useMemo(
    () =>
      dataset.volunteers.find((v) => v.uid === activeVolunteerUid) ?? {
        uid: activeVolunteerUid,
        displayName: profile?.displayName ?? '',
        ageBracket: '18_plus' as const,
        skills: [],
        verifiedQualifications: [],
        languages: ['en', 'hi'],
        availabilitySlots: [],
        preferredDistricts: [],
        verificationStatus: 'pending' as const,
        activeAssignmentsCount: 0,
        maxConcurrentTasks: 2,
        safetyPolicyAcceptedAt: new Date().toISOString(),
      },
    [dataset.volunteers, activeVolunteerUid, profile?.displayName]
  );

  const [displayName, setDisplayName] = useState(currentProfile.displayName);
  const [ageBracket, setAgeBracket] = useState<'18_plus' | 'under_18'>(currentProfile.ageBracket);
  const [skillsText, setSkillsText] = useState(currentProfile.skills.join(', '));
  const [languagesText, setLanguagesText] = useState(currentProfile.languages.join(', '));
  const [districtsText, setDistrictsText] = useState(currentProfile.preferredDistricts.join(', '));
  const [maxTasks, setMaxTasks] = useState(String(currentProfile.maxConcurrentTasks));
  const [confirmTaskId, setConfirmTaskId] = useState<string | null>(null);
  const [showRoster, setShowRoster] = useState(false);
  const [availability, setAvailability] = useState(currentProfile.availabilityText ?? '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [assignmentSaving, setAssignmentSaving] = useState(false);
  const [hours, setHours] = useState<Record<string, string>>({});
  const draftDirty = useRef(false);
  const draftOwner = useRef(currentProfile.uid);
  const hi = lang === 'hi';

  useEffect(() => {
    if (draftOwner.current === currentProfile.uid && draftDirty.current) return;
    draftOwner.current = currentProfile.uid;
    draftDirty.current = false;
    setDisplayName(currentProfile.displayName);
    setAgeBracket(currentProfile.ageBracket);
    setSkillsText(currentProfile.skills.join(', '));
    setLanguagesText(currentProfile.languages.join(', '));
    setDistrictsText(currentProfile.preferredDistricts.join(', '));
    setMaxTasks(String(currentProfile.maxConcurrentTasks));
    setAvailability(currentProfile.availabilityText ?? '');
  }, [currentProfile]);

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
    if (profileSaving) return;
    setProfileSaving(true);
    try { await saveVolunteerProfile({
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
      availabilityText: availability.trim(),
    });
      draftDirty.current = false;
    } catch {
      notify(hi ? 'प्रोफ़ाइल सेव नहीं हुई।' : 'The volunteer profile could not be saved.', 'red');
    } finally {
      setProfileSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--field-ink)] tracking-tight">
            {lang === 'hi' ? 'स्वयंसेवी कार्य' : 'Volunteer assignments'}
          </h1>
          <p className="text-xs text-[var(--field-muted)] mt-1">
            {lang === 'hi' ? 'अपने कार्य देखें और स्वयंसेवा का विवरण अपडेट करें।' : 'Review your assignments and update your volunteering details.'}
          </p>
        </div>
        {mode === 'simulation' && dataset.volunteers.length > 0 && (
          <button
            type="button"
            onClick={() => setShowRoster((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--field-border)] text-xs text-[var(--field-ink)] hover:bg-[var(--field-active)] cursor-pointer"
          >
            <Users className="w-3.5 h-3.5 text-[var(--field-amber)]" />
            {showRoster ? 'Hide Roster' : `Inspect Roster (${dataset.volunteers.length})`}
          </button>
        )}
      </div>

      {/* Hazardous Self-Assignment Hard-Block Notice */}
      <div className="bg-[var(--field-surface)] border border-[var(--field-amber)] rounded-md p-3.5 flex items-start gap-2.5 text-xs">
        <ShieldAlert className="w-4 h-4 text-[var(--field-amber)] shrink-0 mt-0.5" />
        <p className="text-[var(--field-muted)] leading-relaxed">{t(lang, 'hazardousVolunteerNote')}</p>
      </div>

      {mode === 'live' && !authUser && <div className="field-open-section"><button type="button" className="field-button field-primary" onClick={() => void handleSignIn()}>{t(lang, 'signIn')}</button></div>}
      <div className="grid lg:grid-cols-12 gap-6">
        {/* Volunteer Profile Editor */}
        <section className="lg:col-span-4 field-open-section space-y-4 h-fit">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-semibold text-base text-[var(--field-ink)]">
              Volunteer Profile
            </h2>
            {dataset.volunteers.some((volunteer) => volunteer.uid === activeVolunteerUid) && <StatusText label={currentProfile.verificationStatus}
              tone={currentProfile.verificationStatus === 'verified' ? 'emerald' : 'amber'}
              icon={currentProfile.verificationStatus === 'verified' ? 'check' : 'clock'}
            />}
          </div>

          <form onSubmit={handleSaveProfile} onChange={() => { draftDirty.current = true; }} className="text-xs">
            <fieldset disabled={mode === 'live' && (!profile || personalWorkspaceLoading)} className="space-y-3">
              <div>
                <label htmlFor="vol-name" className="block text-[var(--field-muted)] mb-1">
                  Display name
                </label>
                <input
                  id="vol-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-sm text-[var(--field-ink)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="vol-age" className="block text-[var(--field-muted)] mb-1">
                    Age bracket
                  </label>
                  <select
                    id="vol-age"
                    value={ageBracket}
                    onChange={(e) => setAgeBracket(e.target.value as '18_plus' | 'under_18')}
                    className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-2.5 py-2 text-xs text-[var(--field-ink)]"
                  >
                    <option value="18_plus">18+ Adult</option>
                    <option value="under_18">Under 18 (Field Restricted)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="vol-max" className="block text-[var(--field-muted)] mb-1">
                    Max concurrent tasks
                  </label>
                  <input
                    id="vol-max"
                    type="number"
                    min={1}
                    max={5}
                    value={maxTasks}
                    onChange={(e) => setMaxTasks(e.target.value)}
                    className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-2.5 py-2 text-xs font-mono text-[var(--field-ink)]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="vol-skills" className="block text-[var(--field-muted)] mb-1">
                  Skills (comma-separated)
                </label>
                <input
                  id="vol-skills"
                  type="text"
                  value={skillsText}
                  onChange={(e) => setSkillsText(e.target.value)}
                  className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-xs text-[var(--field-ink)]"
                />
              </div>

              <div>
                <label htmlFor="vol-langs" className="block text-[var(--field-muted)] mb-1">
                  Languages
                </label>
                <input
                  id="vol-langs"
                  type="text"
                  value={languagesText}
                  onChange={(e) => setLanguagesText(e.target.value)}
                  className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-xs text-[var(--field-ink)]"
                />
              </div>

              <div>
                <label htmlFor="vol-dist" className="block text-[var(--field-muted)] mb-1">
                  Preferred districts
                </label>
                <input
                  id="vol-dist"
                  type="text"
                  value={districtsText}
                  onChange={(e) => setDistrictsText(e.target.value)}
                  className="w-full bg-[var(--field-bg)] border border-[var(--field-border)] rounded-md px-3 py-2 text-xs text-[var(--field-ink)]"
                />
              </div>

              <button
                type="submit" disabled={profileSaving || (mode === 'live' && (!authUser || !dataset.settings.volunteerRegistration || dataset.settings.emergencySuspension))}
                className="w-full px-4 py-2 rounded-md bg-[var(--field-active)] border border-[var(--field-border)] text-xs font-semibold text-[var(--field-ink)] hover:bg-[var(--field-inset)] cursor-pointer"
              >
                Save Profile & Safety Policy
              </button>
              <label className="block">{hi ? 'उपलब्धता' : 'Availability'}
                <input className="field-input" maxLength={160} value={availability} onChange={(event) => setAvailability(event.target.value)} />
              </label>
            </fieldset>
          </form>

          {currentProfile.verifiedQualifications.length > 0 && (
            <div className="pt-3 border-t border-[var(--field-border)] space-y-1.5">
              <p className="text-[11px] font-medium text-[var(--field-success)] flex items-center gap-1">
                <Award className="w-3.5 h-3.5" />
                Verified qualifications
              </p>
              {currentProfile.verifiedQualifications.map((q) => (
                <p key={q.code} className="text-xs text-[var(--field-muted)]">
                  {q.label} <span className="font-mono text-[11px]">({q.code})</span>
                </p>
              ))}
            </div>
          )}
        </section>

        {/* Deterministic Task Matching Feed (ALG-005) */}
        <section className="lg:col-span-8 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-semibold text-base text-[var(--field-ink)]">
              Task Matching Feed ({dataset.tasks.length} tasks)
            </h2>
            <span className="text-xs text-[var(--field-muted)] tabular-nums">
              Active workload: {currentProfile.activeAssignmentsCount}/{currentProfile.maxConcurrentTasks}
            </span>
          </div>

          {dataset.tasks.length === 0 ? (
            <div className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-8 text-center text-sm text-[var(--field-muted)]">
              {lang === 'hi' ? 'अभी कोई कार्य उपलब्ध नहीं है।' : 'No assignments are available.'}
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
                    className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-4 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-mono text-[var(--field-muted)]">
                          {task.category.replace(/_/g, ' ')} · {task.district} · Slots{' '}
                          {task.slotsFilled}/{task.slotsNeeded}
                        </p>
                        <h3 className="font-display font-semibold text-sm text-[var(--field-ink)] mt-0.5">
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

                    <p className="text-xs text-[var(--field-muted)] tabular-nums">
                      Shift: {formatDateTime(task.shiftStart, lang)} → {formatDateTime(task.shiftEnd, lang)} ·
                      Languages: {task.requiredLanguages.join(', ') || 'Any'} ·
                      {task.minAge18 ? ' 18+ required' : ' All ages'}
                    </p>

                    {!evaluation.eligible && evaluation.blockingReasons.length > 0 && (
                      <div className="bg-[var(--field-bg)] border border-[var(--field-danger)] rounded p-2.5 text-xs text-[var(--field-danger)] space-y-0.5">
                        {evaluation.blockingReasons.map((reason, idx) => (
                          <p key={idx} className="flex items-start gap-1.5">
                            <Ban className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{reason}</span>
                          </p>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] font-mono text-[var(--field-muted)]">
                        lang {(evaluation.scoreBreakdown.languageOverlap * 100).toFixed(0)} · skill{' '}
                        {(evaluation.scoreBreakdown.skillMatch * 100).toFixed(0)} · dist{' '}
                        {(evaluation.scoreBreakdown.districtMatch * 100).toFixed(0)} · load{' '}
                        {(evaluation.scoreBreakdown.workloadHeadroom * 100).toFixed(0)}
                      </span>
                      {alreadyMine ? (
                        <StatusText label={mode === 'live' && myAssignments.some((item) =>
                          item.taskId === task.taskId && item.status === 'proposed')
                          ? hi ? 'आवेदन भेज दिया गया' : 'Application submitted'
                          : hi ? 'आपका असाइनमेंट' : 'Assigned to you'} tone="emerald" icon="check" />
                      ) : (
                        <button
                          type="button"
                          disabled={!evaluation.eligible}
                          onClick={() => setConfirmTaskId(task.taskId)}
                          className="px-3 py-1.5 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold hover:brightness-105 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {task.isHazardousOrSpecialized ? 'Self-Assign Blocked'
                            : mode === 'live' ? hi ? 'कार्य के लिए आवेदन करें' : 'Apply for task' : 'Self-Assign Task'}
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
            <div className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-4 space-y-3">
              <h3 className="font-display font-semibold text-sm text-[var(--field-ink)]">
                My Assignments ({myAssignments.length})
              </h3>
              <div className="space-y-2">
                {myAssignments.map((a) => {
                  const tk = dataset.tasks.find((x) => x.taskId === a.taskId);
                  return (
                    <div
                      key={a.assignmentId}
                      className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-medium text-[var(--field-ink)]">{tk?.title ?? a.taskId}</p>
                        <p className="text-[11px] text-[var(--field-muted)] font-mono">
                          status: {a.status} {a.hoursLogged ? `· ${a.hoursLogged}h logged` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {mode === 'live' && a.status === 'proposed' && a.approvedByUid && (
                          <button type="button" className="field-button" onClick={() => void updateTaskAssignmentStatus(a.assignmentId, 'accepted')}>
                            {hi ? 'असाइनमेंट स्वीकार करें' : 'Accept assignment'}
                          </button>
                        )}
                        {a.status === 'accepted' && (
                          <button
                            type="button"
                            onClick={() => updateTaskAssignmentStatus(a.assignmentId, 'active')}
                            className="px-2.5 py-1 rounded bg-[var(--field-active)] text-[var(--field-ink)] cursor-pointer"
                          >
                            Start Shift
                          </button>
                        )}
                        {mode === 'live' && a.status === 'active' && <label>
                          {hi ? 'कार्य के घंटे' : 'Hours worked'}
                          <input className="field-input" type="number" min="0.25" max="24" step="0.25" value={hours[a.assignmentId] ?? ''}
                            onChange={(event) => setHours((previous) => ({ ...previous, [a.assignmentId]: event.target.value }))} />
                        </label>}
                        {(a.status === 'active' || (mode === 'simulation' && a.status === 'accepted')) && (
                          <button
                            type="button"
                            disabled={mode === 'live' && !(Number(hours[a.assignmentId]) >= 0.25 && Number(hours[a.assignmentId]) <= 24)}
                            onClick={() =>
                              updateTaskAssignmentStatus(a.assignmentId, 'completed', mode === 'live' ? Number(hours[a.assignmentId]) : 4)
                            }
                            className="px-2.5 py-1 rounded bg-[#32B88A] text-[#101C28] font-semibold cursor-pointer"
                          >
                            {hi ? 'कार्य पूरा दर्ज करें' : 'Mark completed'}
                          </button>
                        )}
                        {a.status === 'completed' && (
                          <CheckCircle2 className="w-4 h-4 text-[var(--field-success)]" />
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
        <section className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--field-border)] text-sm font-display font-semibold text-[var(--field-ink)]">
            Simulated Volunteer Roster (showing 20 of {dataset.volunteers.length})
          </div>
          <div className="overflow-x-auto field-scroll">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="bg-[var(--field-bg)] text-[var(--field-muted)] border-b border-[var(--field-border)]">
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
                    <td className="py-2 px-4 text-[var(--field-ink)]">{v.displayName}</td>
                    <td className="py-2 px-3 font-mono text-[var(--field-muted)]">{v.ageBracket}</td>
                    <td className="py-2 px-3 text-[var(--field-muted)]">{v.skills.slice(0, 3).join(', ')}</td>
                    <td className="py-2 px-3 font-mono text-[var(--field-success)]">
                      {v.verifiedQualifications.map((q) => q.code).join(', ') || '—'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-[var(--field-ink)]">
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
          <div className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md max-w-md w-full p-5 space-y-4">
            <h2 className="font-display font-semibold text-base text-[var(--field-ink)]">
              Safety Policy Acknowledgement
            </h2>
            <p className="text-xs text-[var(--field-muted)] leading-relaxed">
              I confirm this is a non-hazardous support task, I meet the age and shift requirements,
              and I will report any unsafe field conditions directly to the local incident coordinator
              or call 112.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmTaskId(null)}
                className="px-3 py-1.5 rounded-md border border-[var(--field-border)] text-xs text-[var(--field-ink)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={assignmentSaving}
                onClick={async () => {
                  setAssignmentSaving(true);
                  try {
                    const result = await assignVolunteerTask(confirmTaskId, 'self');
                    if (result.ok) setConfirmTaskId(null);
                    else if (result.error) notify(result.error, 'red');
                  } finally {
                    setAssignmentSaving(false);
                  }
                }}
                className="px-4 py-1.5 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold cursor-pointer"
              >
                {mode === 'live' ? hi ? 'असाइनमेंट का अनुरोध करें' : 'Request assignment' : 'Acknowledge & Accept Task'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
