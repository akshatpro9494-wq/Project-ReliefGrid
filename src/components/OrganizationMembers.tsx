import { useEffect, useState } from 'react';
import type { Language, Organization } from '../domain/types';
import type { loadOrganizationMembers, OrganizationMemberRole } from '../services/firestoreOps';

type Member = Awaited<ReturnType<typeof loadOrganizationMembers>>[number];
const roles: Record<OrganizationMemberRole, [string, string]> = {
  org_admin: ['Organization administrator', 'संगठन प्रशासक'],
  org_staff: ['Organization staff', 'संगठन कर्मचारी'],
  warehouse_manager: ['Warehouse manager', 'भंडार प्रबंधक'],
  dispatcher: ['Dispatcher', 'प्रेषण प्रभारी'],
};

export function OrganizationMembers({ organization, lang }: { organization: Organization; lang: Language }) {
  const { orgId, applicantUid } = organization;
  const hi = lang === 'hi';
  const [uid, setUid] = useState(applicantUid);
  const [role, setRole] = useState<OrganizationMemberRole>('org_staff');
  const [members, setMembers] = useState<Member[]>();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string }>();

  useEffect(() => {
    let active = true;
    void import('../services/firestoreOps').then((firestore) => firestore.loadOrganizationMembers(orgId))
      .then((result) => { if (active) setMembers(result); })
      .catch(() => { if (active) setMessage({ error: true, text: hi ? 'सदस्य सूची नहीं खुली।' : 'Memberships could not be loaded.' }); });
    return () => { active = false; };
  }, [hi, orgId]);

  const change = async (target: string, nextRole: OrganizationMemberRole, status: 'active' | 'revoked') => {
    if (saving || !target) return;
    setSaving(true);
    setMessage(undefined);
    try {
      const firestore = await import('../services/firestoreOps');
      await firestore.saveOrganizationMember(orgId, target, nextRole, status);
      setMessage({ error: false, text: hi ? 'सदस्यता सहेजी गई।' : 'Membership saved.' });
      try {
        setMembers(await firestore.loadOrganizationMembers(orgId));
      } catch {
        setMessage({ error: false, text: hi ? 'सदस्यता सहेजी गई। सूची रीफ़्रेश करें।' : 'Membership saved. Reopen the list to refresh it.' });
      }
    } catch {
      setMessage({ error: true, text: hi ? 'सदस्यता सहेजी नहीं गई। खाता और संचालन सेटिंग जाँचें।' : 'Membership could not be saved. Check the account and operational settings.' });
    } finally {
      setSaving(false);
    }
  };

  return <section className="field-empty col-span-full w-full" aria-label={hi ? 'संगठन के सदस्य' : 'Organization members'}>
    <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
      event.preventDefault();
      void change(uid.trim(), role, 'active');
    }}>
      <label>
        {hi ? 'खाता आईडी' : 'Account ID'}
        <input className="field-input" required maxLength={128} value={uid} onChange={(event) => setUid(event.target.value)} />
      </label>
      <label>
        {hi ? 'भूमिका' : 'Membership role'}
        <select className="field-input" value={role} onChange={(event) => setRole(event.target.value as OrganizationMemberRole)}>
          {Object.entries(roles).map(([value, label]) => <option key={value} value={value}>{label[hi ? 1 : 0]}</option>)}
        </select>
      </label>
      <button className="field-button field-primary" type="submit" disabled={saving || organization.verificationStatus !== 'verified'}>
        {hi ? 'सदस्यता सहेजें' : 'Save membership'}
      </button>
    </form>
    {message && <p role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    {members && <ul className="space-y-1">
      {members.map((member) => <li key={member.memberId} className="flex flex-wrap items-center gap-2">
        <span className="font-mono">{member.uid}</span>
        <span>{roles[member.role]?.[hi ? 1 : 0] ?? member.role} · {member.status}</span>
        {member.status === 'active' && <button className="field-button" type="button" disabled={saving}
          onClick={() => void change(member.uid, member.role, 'revoked')}>
          {hi ? 'सदस्यता हटाएँ' : 'Revoke membership'}
        </button>}
      </li>)}
    </ul>}
  </section>;
}
