/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { AppShell } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CrisisMap } from './gis/CrisisMap';
import { AdminCoordinatorPortal } from './portals/AdminCoordinatorPortal';
import { CitizenPortal } from './portals/CitizenPortal';
import { NgoPortal } from './portals/NgoPortal';
import { OverviewPortal } from './portals/OverviewPortal';
import { SupplierPortal } from './portals/SupplierPortal';
import { VolunteerPortal } from './portals/VolunteerPortal';
import { ReliefGridProvider, useReliefGrid } from './state/ReliefGridContext';

function ActivePortalView() {
  const { portal } = useReliefGrid();
  switch (portal) {
    case 'map':
      return (
        <div className="space-y-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#F2F5F7] tracking-tight">
              Interactive GIS Relief Map
            </h1>
            <p className="text-xs text-[#B6C3CE] mt-1">
              4-tier location sensitivity · OpenFreeMap vector tiles with offline GeoJSON SVG projection
            </p>
          </div>
          <CrisisMap />
        </div>
      );
    case 'citizen':
      return <CitizenPortal />;
    case 'volunteer':
      return <VolunteerPortal />;
    case 'ngo':
      return <NgoPortal />;
    case 'supplier':
      return <SupplierPortal />;
    case 'admin':
      return <AdminCoordinatorPortal />;
    default:
      return <OverviewPortal />;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <ReliefGridProvider>
        <AppShell>
          <ActivePortalView />
        </AppShell>
      </ReliefGridProvider>
    </ErrorBoundary>
  );
}
