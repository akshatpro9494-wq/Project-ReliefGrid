import { lazy, Suspense } from 'react';
import { LockKeyhole } from 'lucide-react';
import { AppShell } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OverviewPortal } from './portals/OverviewPortal';
import { ReliefGridProvider, useReliefGrid } from './state/ReliefGridContext';
import { t } from './i18n/translations';

const CrisisMap = lazy(() => import('./gis/CrisisMap').then(({ CrisisMap }) => ({ default: CrisisMap })));
const AdminCoordinatorPortal = lazy(() => import('./portals/AdminCoordinatorPortal').then(({ AdminCoordinatorPortal }) => ({ default: AdminCoordinatorPortal })));
const CitizenPortal = lazy(() => import('./portals/CitizenPortal').then(({ CitizenPortal }) => ({ default: CitizenPortal })));
const NgoPortal = lazy(() => import('./portals/NgoPortal').then(({ NgoPortal }) => ({ default: NgoPortal })));
const SupplierPortal = lazy(() => import('./portals/SupplierPortal').then(({ SupplierPortal }) => ({ default: SupplierPortal })));
const VolunteerPortal = lazy(() => import('./portals/VolunteerPortal').then(({ VolunteerPortal }) => ({ default: VolunteerPortal })));
const AccountPortal = lazy(() => import('./portals/AccountPortal').then(({ AccountPortal }) => ({ default: AccountPortal })));

function ActivePortalView() {
  const { portal, lang, mode, authLoading, authUser, profile, incidentCoordinator, handleSignIn } = useReliefGrid();
  const hi = lang === 'hi';
  switch (portal) {
    case 'account':
      return <AccountPortal key={authUser?.uid ?? 'signed-out'} />;
    case 'map':
      return <>
        <header className="field-heading">
          <h1>{hi ? 'राहत केंद्र और क्षेत्र' : 'Relief centres and areas'}</h1>
          <p>{hi ? 'स्वीकृत सार्वजनिक राहत केंद्र और प्रभावित क्षेत्रों की जानकारी देखें।' : 'Find published relief centres and view approved information about affected areas.'}</p>
        </header>
        <CrisisMap />
      </>;
    case 'citizen':
      return <CitizenPortal key={mode === 'simulation' ? 'simulation' : authUser?.uid ?? 'public'} />;
    case 'volunteer':
      return <VolunteerPortal />;
    case 'ngo':
      return <NgoPortal />;
    case 'supplier':
      return <SupplierPortal />;
    case 'admin':
      if (mode === 'simulation' || (authUser && profile?.status === 'active' && (profile.isPlatformAdmin || incidentCoordinator))) return <AdminCoordinatorPortal />;
      return <section className="field-empty">
        <LockKeyhole size={23} aria-hidden="true" />
        <h1>{t(lang, 'navAdmin')}</h1>
        <p>{authLoading
          ? hi ? 'खाते की जाँच हो रही है।' : 'Checking your account.'
          : hi ? 'यह अनुभाग अधिकृत समन्वयकों और प्रशासकों के लिए है।' : 'This workspace is available to authorized coordinators and administrators.'}</p>
        {!authLoading && !authUser && <button type="button" className="field-button field-primary" onClick={() => void handleSignIn()}>{t(lang, 'signIn')}</button>}
      </section>;
    default:
      return <OverviewPortal />;
  }
}

function Workspace() {
  const { lang } = useReliefGrid();
  return (
    <AppShell>
      <Suspense fallback={<p className="field-empty" role="status">{lang === 'hi' ? 'अनुभाग खुल रहा है…' : 'Opening workspace…'}</p>}>
        <ActivePortalView />
      </Suspense>
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ReliefGridProvider><Workspace /></ReliefGridProvider>
    </ErrorBoundary>
  );
}
