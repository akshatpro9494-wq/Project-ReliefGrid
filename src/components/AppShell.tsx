import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle, Bell, Building2, CloudOff, Compass, Ellipsis, HeartHandshake, House,
  LogIn, MapPin, Package, Search, Settings, ShieldCheck, UserRound, Users, Wifi, X,
} from 'lucide-react';
import type { PortalId } from '../domain/types';
import { t, type TranslationKey } from '../i18n/translations';
import { useReliefGrid } from '../state/ReliefGridContext';
import { PWAInstallButton } from './PWAInstallButton';
import { SyncQueueDrawer } from './SyncQueueDrawer';

const NAV_ITEMS = [
  { id: 'overview', key: 'navOverview', Icon: House },
  { id: 'citizen', key: 'navCitizen', Icon: HeartHandshake },
  { id: 'map', key: 'navMap', Icon: MapPin },
  { id: 'volunteer', key: 'navVolunteer', Icon: Users },
  { id: 'ngo', key: 'navNgo', Icon: Building2 },
  { id: 'supplier', key: 'navSupplier', Icon: Package },
  { id: 'admin', key: 'navAdmin', Icon: ShieldCheck },
] satisfies Array<{ id: PortalId; key: TranslationKey; Icon: typeof House }>;

type Appearance = 'system' | 'light' | 'dark';
type Panel = 'preferences' | 'navigation' | 'notifications' | 'search';

function savedAppearance(): Appearance {
  const stored = document.documentElement.dataset.appearance;
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

export function AppShell({ children }: { children: ReactNode }) {
  const {
    portal, setPortal, lang, setLang, mode, enterSimulation, exitSimulation, resetSimulation,
    dataset, authUser, profile, incidentCoordinator, authLoading, handleSignIn, isOnline, outbox,
    setSyncDrawerOpen, toast, dismissToast, markNotificationRead,
  } = useReliefGrid();
  const [appearance, setAppearance] = useState<Appearance>(savedAppearance);
  const [panel, setPanel] = useState<Panel>('navigation');
  const [query, setQuery] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);
  const hi = lang === 'hi';
  const showAdmin = mode === 'simulation' || Boolean(profile && profile.status === 'active' && (profile.isPlatformAdmin || incidentCoordinator));
  const navigation = NAV_ITEMS.filter(({ id }) => id !== 'admin' || showAdmin);
  const pending = outbox.filter(({ syncState }) => syncState !== 'server_accepted').length;
  const unread = dataset.notifications.filter(({ read }) => !read).length;
  const accountLabel = hi ? 'मेरा खाता' : 'My account';
  const pageTitle = portal === 'overview' ? 'ReliefGrid'
    : `${portal === 'account' ? accountLabel : t(lang, NAV_ITEMS.find(({ id }) => id === portal)!.key)} | ReliefGrid`;

  useEffect(() => {
    document.documentElement.dataset.appearance = appearance;
    try { localStorage.setItem('rg_appearance', appearance); } catch { /* Theme remains active in memory. */ }
  }, [appearance]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = pageTitle;
  }, [lang, pageTitle]);

  useEffect(() => {
    if (panel === 'search' && dialog.current?.open) search.current?.focus();
  }, [panel]);

  const open = (next: Panel) => {
    setPanel(next);
    setQuery('');
    if (!dialog.current?.open) dialog.current?.showModal();
    if (next === panel && next === 'search') search.current?.focus();
  };

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !event.defaultPrevented) {
        event.preventDefault();
        setPanel('search');
        setQuery('');
        if (!dialog.current?.open) dialog.current?.showModal();
        search.current?.focus();
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);

  const navigate = (id: PortalId) => {
    dialog.current?.close();
    if (portal === id) return;
    setPortal(id);
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  };

  const panelTitles: Record<Panel, string> = {
    preferences: hi ? 'पसंद' : 'Preferences',
    navigation: hi ? 'सभी अनुभाग' : 'All sections',
    notifications: hi ? 'सूचनाएँ' : 'Notifications',
    search: hi ? 'अनुभाग खोजें' : 'Find a section',
  };

  return (
    <div className="field-shell">
      <a className="field-skip" href="#main-content">{hi ? 'मुख्य सामग्री पर जाएँ' : 'Skip to content'}</a>
      {import.meta.env.DEV && mode === 'simulation' && (
        <div className="field-notice" role="status">
          <span>{t(lang, 'simBanner')}</span>
          <button type="button" onClick={resetSimulation}>{hi ? 'रीसेट करें' : 'Reset scenario'}</button>
          <button type="button" onClick={exitSimulation}>{t(lang, 'exitSim')}</button>
        </div>
      )}
      {dataset.settings.emergencySuspension && (
        <div className="field-notice field-critical" role="alert"><AlertTriangle size={18} aria-hidden="true" /> {dataset.settings.suspensionBanner || t(lang, 'suspendedBanner')}</div>
      )}

      <header className="field-header">
        <div className="field-header-inner">
          <button type="button" className="field-brand" onClick={() => navigate('overview')}>
            <span><Compass size={20} aria-hidden="true" /></span>ReliefGrid
          </button>
          <nav className="field-desktop-nav" aria-label={hi ? 'मुख्य अनुभाग' : 'Primary navigation'}>
            {navigation.filter(({ id }) => id !== 'overview').map(({ id, key }) => (
              <button type="button" key={id} aria-current={id === portal ? 'page' : undefined} onClick={() => navigate(id)}>{t(lang, key)}</button>
            ))}
          </nav>
          <div className="field-tools">
            {portal !== 'overview' && (
              <button type="button" className="field-icon field-search" aria-label={panelTitles.search} title={`${panelTitles.search} (Ctrl+K)`} onClick={() => open('search')}><Search size={18} aria-hidden="true" /></button>
            )}
            {portal !== 'overview' && (
              <button type="button" className="field-icon" title={t(lang, 'syncQueue')} aria-label={`${t(lang, 'syncQueue')} · ${t(lang, isOnline ? 'online' : 'offline')}${pending ? ` · ${pending}` : ''}`} onClick={() => setSyncDrawerOpen(true)}>
                {isOnline ? <Wifi size={18} aria-hidden="true" /> : <CloudOff size={18} aria-hidden="true" />}
                {pending > 0 && <span className="field-tool-count">{pending}</span>}
              </button>
            )}
            {authUser && (
              <button type="button" className="field-icon" aria-label={`${panelTitles.notifications} (${unread})`} title={panelTitles.notifications} onClick={() => open('notifications')}>
                <Bell size={18} aria-hidden="true" />{unread > 0 && <span className="field-tool-count">{unread}</span>}
              </button>
            )}
            <button type="button" className="field-icon" aria-label={panelTitles.preferences} title={panelTitles.preferences} onClick={() => open('preferences')}><Settings size={18} aria-hidden="true" /></button>
              <button type="button" className="field-account" disabled={authLoading && !authUser} aria-label={authUser ? accountLabel : t(lang, 'signIn')} onClick={() => authUser ? navigate('account') : void handleSignIn()}>
                {authUser ? <UserRound size={17} aria-hidden="true" /> : <LogIn size={17} aria-hidden="true" />}
                <span>{authUser ? accountLabel : hi ? 'साइन इन' : 'Sign in'}</span>
              </button>
          </div>
        </div>
      </header>

      <main id="main-content" ref={main} tabIndex={-1} className={`field-main ${portal === 'overview' ? 'field-public' : 'field-workspace'}`}>
        {children}
      </main>
      <nav className="field-bottom-nav" aria-label={hi ? 'मोबाइल अनुभाग' : 'Mobile navigation'}>
        {navigation.slice(0, 3).map(({ id, key, Icon }) => (
          <button type="button" key={id} aria-current={id === portal ? 'page' : undefined} onClick={() => navigate(id)}><Icon size={19} aria-hidden="true" /><span>{t(lang, key)}</span></button>
        ))}
        <button type="button" aria-current={navigation.slice(3).some(({ id }) => id === portal) ? 'page' : undefined} onClick={() => open('navigation')}><Ellipsis size={19} aria-hidden="true" /><span>{hi ? 'और' : 'More'}</span></button>
      </nav>

      <dialog ref={dialog} className="field-dialog" aria-labelledby="field-panel-title" onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <div className="field-dialog-body">
          <div className="field-dialog-heading">
            <h2 id="field-panel-title">{panelTitles[panel]}</h2>
            <button type="button" className="field-icon" aria-label={hi ? 'बंद करें' : 'Close'} onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button>
          </div>
          {(panel === 'search' || panel === 'navigation') && (
            <>
              {panel === 'search' && <input ref={search} type="search" className="field-input" aria-label={panelTitles.search} value={query} onChange={(event) => setQuery(event.target.value)} />}
              <div className="field-dialog-list">
                {navigation.filter(({ key }) => panel !== 'search' || t(lang, key).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).map(({ id, key, Icon }) => (
                  <button type="button" key={id} onClick={() => navigate(id)}><Icon size={18} aria-hidden="true" /> {t(lang, key)}</button>
                ))}
                {panel === 'search' && query.trim() && !navigation.some(({ key }) => t(lang, key).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) && <p role="status">{hi ? 'कोई अनुभाग नहीं मिला।' : 'No sections match your search.'}</p>}
              </div>
            </>
          )}
          {panel === 'preferences' && (
            <div className="field-preferences">
              <label>{hi ? 'भाषा' : 'Language'}
                <select className="field-input" value={lang} onChange={(event) => setLang(event.target.value === 'hi' ? 'hi' : 'en')}>
                  <option value="en">English</option><option value="hi">हिन्दी</option>
                </select>
              </label>
              <label>{hi ? 'दिखावट' : 'Appearance'}
                <select className="field-input" value={appearance} onChange={(event) => setAppearance(event.target.value as Appearance)}>
                  <option value="system">{hi ? 'डिवाइस के अनुसार' : 'System'}</option>
                  <option value="light">{hi ? 'हल्की' : 'Light'}</option>
                  <option value="dark">{hi ? 'गहरी' : 'Dark'}</option>
                </select>
              </label>
              <PWAInstallButton />
              {import.meta.env.DEV && mode === 'live' && <button type="button" className="field-button" onClick={() => { void enterSimulation(); dialog.current?.close(); }}>{t(lang, 'launchSim')}</button>}
            </div>
          )}
          {panel === 'notifications' && (
            <div className="field-dialog-list">{dataset.notifications.length === 0
              ? <p>{hi ? 'कोई नई सूचना नहीं है।' : 'No notifications to review.'}</p>
              : dataset.notifications.map((notification) => (
                <button type="button" key={notification.notificationId} onClick={() => markNotificationRead(notification.notificationId)}>
                  <span><strong>{notification.title}</strong><small>{notification.body}</small></span>
                  {!notification.read && <span className="field-unread">{hi ? 'नई' : 'Unread'}</span>}
                </button>
              ))}</div>
          )}
        </div>
      </dialog>
      {toast && (
        <div role={toast.tone === 'red' ? 'alert' : 'status'} className={`field-toast field-toast-${toast.tone}`}>
          <span>{toast.text}</span><button type="button" className="field-icon" onClick={dismissToast} aria-label={hi ? 'संदेश बंद करें' : 'Dismiss message'}><X size={18} aria-hidden="true" /></button>
        </div>
      )}
      <SyncQueueDrawer />
    </div>
  );
}
