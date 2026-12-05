import { useEffect, useState, type FormEvent } from 'react';
import { t } from '../i18n/translations';
import { useReliefGrid } from '../state/ReliefGridContext';

export function AccountPortal() {
  const { lang, authUser, authLoading, profile, handleSignIn, handleSignOut, saveAccountName, retryAccount } = useReliefGrid();
  const hi = lang === 'hi';
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<'saved' | 'failed' | null>(null);
  useEffect(() => { setName(profile?.displayName ?? ''); }, [profile?.displayName]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || !name.trim()) return;
    setSaving(true);
    setResult(null);
    try {
      await saveAccountName(name);
      setResult('saved');
    } catch {
      setResult('failed');
    } finally {
      setSaving(false);
    }
  };

  return <section className="field-empty">
    <h1>{hi ? 'मेरा खाता' : 'My account'}</h1>
    {authLoading ? <p role="status">{hi ? 'खाता लोड हो रहा है…' : 'Loading your account…'}</p>
      : !authUser ? <>
        <p>{hi ? 'अपनी प्रोफ़ाइल देखने के लिए साइन इन करें।' : 'Sign in to view your account profile.'}</p>
        <button type="button" className="field-button field-primary" onClick={() => void handleSignIn()}>{t(lang, 'signIn')}</button>
      </> : !profile ? <>
        <p role="alert">{hi ? 'आपकी प्रोफ़ाइल लोड नहीं हुई।' : 'Your profile could not be loaded.'}</p>
        <button type="button" className="field-button" onClick={retryAccount}>{hi ? 'फिर कोशिश करें' : 'Try again'}</button>
      </> : profile.status === 'suspended' ? <p>{hi ? 'यह खाता निलंबित है।' : 'This account is suspended.'}</p>
      : <form className="grid gap-3" onSubmit={save}>
        <p>{profile.email}</p>
        <label htmlFor="account-name">{hi ? 'दिखने वाला नाम' : 'Display name'}</label>
        <input id="account-name" className="field-input" value={name} required maxLength={120} onChange={(event) => { setName(event.target.value); setResult(null); }} />
        <button type="submit" className="field-button field-primary" disabled={saving || !name.trim() || name.trim() === profile.displayName}>
          {saving ? hi ? 'सेव हो रहा है…' : 'Saving…' : hi ? 'नाम सेव करें' : 'Save name'}
        </button>
        {result === 'saved' && <p role="status">{hi ? 'प्रोफ़ाइल सेव हो गई।' : 'Profile saved.'}</p>}
        {result === 'failed' && <p role="alert">{hi ? 'प्रोफ़ाइल सेव नहीं हुई। फिर कोशिश करें।' : 'Your profile could not be saved. Try again.'}</p>}
      </form>}
    {authUser && <button type="button" className="field-button" onClick={() => void handleSignOut()}>{t(lang, 'signOut')}</button>}
  </section>;
}
