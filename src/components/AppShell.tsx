import { useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Bell,
  Building2,
  CloudOff,
  Compass,
  FlaskConical,
  HeartHandshake,
  LayoutDashboard,
  LogIn,
  LogOut,
  Map as MapIcon,
  Package,
  RefreshCw,
  ShieldCheck,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import type { PortalId } from '../domain/types';
import { t, type TranslationKey } from '../i18n/translations';
import { useReliefGrid } from '../state/ReliefGridContext';
import { PWAInstallButton } from './PWAInstallButton';
import { SyncQueueDrawer } from './SyncQueueDrawer';

const NAV_ITEMS: Array<{ id: PortalId; labelKey: TranslationKey; icon: typeof LayoutDashboard }> = [
  { id: 'overview', labelKey: 'navOverview', icon: LayoutDashboard },
  { id: 'map', labelKey: 'navMap', icon: MapIcon },
  { id: 'citizen', labelKey: 'navCitizen', icon: HeartHandshake },
  { id: 'volunteer', labelKey: 'navVolunteer', icon: Users },
  { id: 'ngo', labelKey: 'navNgo', icon: Building2 },
  { id: 'supplier', labelKey: 'navSupplier', icon: Package },
  { id: 'admin', labelKey: 'navAdmin', icon: ShieldCheck },
];

export function AppShell({ children }: { children: ReactNode }) {
  const {
    portal,
    setPortal,
    lang,
    setLang,
    mode,
    enterSimulation,
    exitSimulation,
    dataset,
    authUser,
    profile,
    handleSignIn,
    handleSignOut,
    isOnline,
    outbox,
    setSyncDrawerOpen,
    toast,
    dismissToast,
    markNotificationRead,
  } = useReliefGrid();

  const [notifOpen, setNotifOpen] = useState(false);

  const pendingSyncCount = outbox.filter((o) => o.syncState !== 'server_accepted').length;
  const unreadNotifs = dataset.notifications.filter((n) => !n.read);

  return (
    <div className="min-h-screen bg-[#101C28] text-[#F2F5F7] flex flex-col">
      {/* Persistent Simulation Banner (ONLY when in isolated simulation sandbox) */}
      {mode === 'simulation' && (
        <div
          role="status"
          className="bg-[#F4B942] text-[#101C28] px-4 py-1.5 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 z-40"
        >
          <span className="inline-flex items-center gap-1.5">
            <FlaskConical className="w-3.5 h-3.5 shrink-0" />
            {t(lang, 'simBanner')}
          </span>
          <button
            type="button"
            onClick={exitSimulation}
            className="underline font-bold hover:opacity-80 cursor-pointer"
          >
            {t(lang, 'exitSim')}
          </button>
        </div>
      )}

      {/* Emergency Suspension Banner (ONLY when admin activates suspension) */}
      {dataset.settings.emergencySuspension && (
        <div
          role="alert"
          className="bg-[#B93830] text-[#F2F5F7] px-4 py-2 text-xs font-semibold flex items-center gap-2 z-40"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{dataset.settings.suspensionBanner || t(lang, 'suspendedBanner')}</span>
        </div>
      )}

      <div className="flex-1 flex min-w-0">
        {/* Desktop Sidebar (248px) */}
        <aside
          aria-label="Primary navigation"
          className={`hidden lg:flex lg:flex-col lg:w-[248px] lg:shrink-0 lg:sticky lg:top-0 ${
            mode === 'simulation' ? 'lg:h-[calc(100vh-2rem)]' : 'lg:h-screen'
          } bg-[#0B141D] border-r border-[#F2F5F7]/10`}
        >
          <div className="px-5 py-4 border-b border-[#F2F5F7]/10">
            <button
              type="button"
              onClick={() => setPortal('overview')}
              className="flex items-center gap-2.5 text-left cursor-pointer w-full"
            >
              <span className="w-8 h-8 rounded-md bg-[#F4B942] text-[#101C28] flex items-center justify-center shrink-0">
                <Compass className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block font-display font-bold text-base tracking-tight text-[#F2F5F7]">
                  {t(lang, 'brand')}
                </span>
                <span className="block text-[11px] text-[#B6C3CE] truncate">
                  {mode === 'simulation' ? t(lang, 'simMode') : t(lang, 'liveMode')}
                </span>
              </span>
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
            {NAV_ITEMS.map(({ id, labelKey, icon: Icon }) => {
              const active = portal === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPortal(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium cc-transition cursor-pointer ${
                    active
                      ? 'bg-[#25394A] text-[#F2F5F7]'
                      : 'text-[#B6C3CE] hover:bg-[#1B2C3B] hover:text-[#F2F5F7]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#F4B942]' : ''}`} />
                  <span>{t(lang, labelKey)}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-[#F2F5F7]/10 space-y-3">
            {mode === 'live' ? (
              <button
                type="button"
                onClick={enterSimulation}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-[#F4B942]/45 text-xs font-semibold text-[#F4B942] hover:bg-[#F4B942]/10 cursor-pointer"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                {t(lang, 'launchSim')}
              </button>
            ) : (
              <button
                type="button"
                onClick={exitSimulation}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md border border-[#F2F5F7]/20 text-xs font-medium text-[#F2F5F7] hover:bg-[#25394A] cursor-pointer"
              >
                {t(lang, 'exitSim')}
              </button>
            )}
            <p className="text-[11px] text-[#B6C3CE] leading-snug">
              Emergency helpline: <span className="font-mono text-[#F2F5F7]">112</span> · NDRF{' '}
              <span className="font-mono text-[#F2F5F7]">011-24363260</span>
            </p>
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Single-Row Top Bar */}
          <header className="sticky top-0 z-30 h-14 bg-[#101C28]/95 backdrop-blur border-b border-[#F2F5F7]/10 px-4 lg:px-6 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setPortal('overview')}
                className="lg:hidden inline-flex items-center gap-2 font-display font-bold text-sm text-[#F2F5F7] cursor-pointer"
              >
                <span className="w-6 h-6 rounded bg-[#F4B942] text-[#101C28] flex items-center justify-center">
                  <Compass className="w-4 h-4" />
                </span>
                <span>{t(lang, 'brand')}</span>
              </button>
              <div className="hidden lg:block min-w-0">
                <p className="text-xs text-[#B6C3CE] truncate">
                  {dataset.incident
                    ? `${lang === 'hi' ? dataset.incident.titleHi : dataset.incident.title} · ${dataset.incident.officialReference}`
                    : t(lang, 'tagline')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton />

              {/* EN / HI Toggle */}
              <div
                role="group"
                aria-label="Language"
                className="inline-flex rounded-md border border-[#F2F5F7]/15 bg-[#0B141D] p-0.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`px-2 py-1 rounded font-medium cursor-pointer ${
                    lang === 'en' ? 'bg-[#25394A] text-[#F2F5F7]' : 'text-[#B6C3CE]'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLang('hi')}
                  className={`px-2 py-1 rounded font-medium cursor-pointer ${
                    lang === 'hi' ? 'bg-[#25394A] text-[#F2F5F7]' : 'text-[#B6C3CE]'
                  }`}
                >
                  हिं
                </button>
              </div>

              {/* Offline Sync Queue Trigger */}
              <button
                type="button"
                onClick={() => setSyncDrawerOpen(true)}
                aria-label={`${t(lang, 'syncQueue')} (${pendingSyncCount} ${lang === 'hi' ? 'लंबित' : 'pending'})`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#F2F5F7]/15 text-xs font-medium text-[#F2F5F7] hover:bg-[#25394A] cursor-pointer tabular-nums"
              >
                {isOnline ? (
                  <Wifi className="w-3.5 h-3.5 text-[#32B88A]" />
                ) : (
                  <CloudOff className="w-3.5 h-3.5 text-[#F4B942]" />
                )}
                <span className="hidden sm:inline">{t(lang, 'syncQueue')}</span>
                {pendingSyncCount > 0 && (
                  <span className="font-mono text-[#F4B942]">{pendingSyncCount}</span>
                )}
              </button>

              {/* Notifications */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((v) => !v)}
                  aria-label={`Notifications (${unreadNotifs.length} unread)`}
                  aria-expanded={notifOpen}
                  className="p-1.5 rounded-md border border-[#F2F5F7]/15 text-[#B6C3CE] hover:bg-[#25394A] hover:text-[#F2F5F7] cursor-pointer relative"
                >
                  <Bell className="w-4 h-4" />
                  {unreadNotifs.length > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#F4B942] text-[#101C28] text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {unreadNotifs.length}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 bg-[#1B2C3B] border border-[#F2F5F7]/15 rounded-lg shadow-xl p-3 space-y-2 z-50">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#F2F5F7]">
                      <span>Operational Alerts</span>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        aria-label="Close notifications"
                        className="text-[#B6C3CE] hover:text-[#F2F5F7] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {dataset.notifications.length === 0 ? (
                      <p className="text-xs text-[#B6C3CE] py-4 text-center">No active notifications.</p>
                    ) : (
                      <div className="max-h-64 overflow-y-auto cc-scroll space-y-2">
                        {dataset.notifications.map((n) => (
                          <button
                            key={n.notificationId}
                            type="button"
                            onClick={() => markNotificationRead(n.notificationId)}
                            className={`w-full text-left p-2 rounded border text-xs cursor-pointer ${
                              n.read
                                ? 'border-[#F2F5F7]/8 text-[#B6C3CE]'
                                : 'border-[#F4B942]/35 bg-[#101C28] text-[#F2F5F7]'
                            }`}
                          >
                            <p className="font-medium">{n.title}</p>
                            <p className="text-[11px] text-[#B6C3CE] mt-0.5">{n.body}</p>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Google Auth Button */}
              {authUser ? (
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  aria-label={t(lang, 'signOut')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#25394A] text-xs font-medium text-[#F2F5F7] hover:bg-[#2F475C] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5 text-[#B6C3CE]" />
                  <span className="hidden md:inline max-w-[110px] truncate">
                    {profile?.displayName || authUser.email}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSignIn()}
                  aria-label={t(lang, 'signIn')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#F4B942] text-[#101C28] text-xs font-semibold hover:brightness-105 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t(lang, 'signIn')}</span>
                </button>
              )}
            </div>
          </header>

          {/* Main Workspace */}
          <main className="flex-1 px-4 lg:px-6 py-5 pb-20 lg:pb-8 max-w-[1440px] w-full mx-auto min-w-0">
            {children}
          </main>
        </div>
      </div>

      {/* Compact Mobile Bottom Navigation (52px height <= 15% of 844px viewport) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-[#0B141D]/98 border-t border-[#F2F5F7]/12 grid grid-cols-7"
      >
        {NAV_ITEMS.map(({ id, labelKey, icon: Icon }) => {
          const active = portal === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setPortal(id)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
                active ? 'text-[#F4B942]' : 'text-[#B6C3CE]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-full px-0.5">{t(lang, labelKey)}</span>
            </button>
          );
        })}
      </nav>

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-16 lg:bottom-5 right-4 z-50 max-w-sm px-4 py-3 rounded-lg border text-xs font-medium shadow-lg flex items-center gap-2.5 ${
            toast.tone === 'emerald'
              ? 'bg-[#101C28] border-[#32B88A]/60 text-[#F2F5F7]'
              : toast.tone === 'amber'
                ? 'bg-[#101C28] border-[#F4B942]/60 text-[#F2F5F7]'
                : 'bg-[#101C28] border-[#E56860]/60 text-[#F2F5F7]'
          }`}
        >
          <RefreshCw className="w-3.5 h-3.5 shrink-0 hidden" />
          <span className="flex-1 leading-snug">{toast.text}</span>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss message"
            className="text-[#B6C3CE] hover:text-[#F2F5F7] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <SyncQueueDrawer />
    </div>
  );
}
