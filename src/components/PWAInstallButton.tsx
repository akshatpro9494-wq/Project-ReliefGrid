import { useEffect, useState } from 'react';
import { Download, Share2, X } from 'lucide-react';
import { useReliefGrid } from '../state/ReliefGridContext';
import { t } from '../i18n/translations';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function usePWAInstall() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIosSafari, setIsIosSafari] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent;
    const ios = /iPad|iPhone|iPod/.test(ua);
    const webkit = /WebKit/.test(ua) && !/CriOS|FxiOS/.test(ua);
    setIsIosSafari(ios && webkit && !standalone);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferred(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const promptInstall = async (): Promise<boolean> => {
    if (!deferred) return false;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    if (outcome === 'accepted') setDeferred(null);
    return outcome === 'accepted';
  };

  return { canInstall: Boolean(deferred), isIosSafari, isInstalled, promptInstall };
}

export function PWAInstallButton() {
  const { lang } = useReliefGrid();
  const { canInstall, isIosSafari, isInstalled, promptInstall } = usePWAInstall();
  const [showIosGuide, setShowIosGuide] = useState(false);

  if (isInstalled || (!canInstall && !isIosSafari)) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (canInstall) void promptInstall();
          else setShowIosGuide(true);
        }}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--field-border)] text-xs font-medium text-[var(--field-ink)] hover:bg-[var(--field-active)] field-transition cursor-pointer"
        aria-label={t(lang, 'installApp')}
      >
        <Download className="w-3.5 h-3.5 text-[var(--field-amber)]" />
        <span className="hidden sm:inline">{t(lang, 'installApp')}</span>
      </button>

      {showIosGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install ReliefGrid on iOS"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md max-w-sm w-full p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-base text-[var(--field-ink)]">
                {t(lang, 'installApp')}
              </h2>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                aria-label="Close install instructions"
                className="p-1 rounded hover:bg-[var(--field-active)] text-[var(--field-muted)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-[var(--field-muted)] leading-relaxed">
              In Safari, tap <Share2 className="w-3.5 h-3.5 inline text-[var(--field-amber)] mx-0.5" /> Share,
              then choose <strong className="text-[var(--field-ink)]">Add to Home Screen</strong> to install
              ReliefGrid for offline field access.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
