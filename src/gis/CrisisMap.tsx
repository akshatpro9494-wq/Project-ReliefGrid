import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  EyeOff,
  Layers,
  Lock,
  MapPin,
  ShieldAlert,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { exportPublicGeoJson } from '../domain/analytics';
import { coarsenCoordinates } from '../domain/duplicates';
import { formatFreshnessHours, isCapacityStale } from '../domain/fsm';
import { computeUnmetDemand } from '../domain/inventory';
import type {
  Incident,
  ReliefCenter,
  ReliefZone,
  Requirement,
  Warehouse,
} from '../domain/types';
import { formatNumber, t } from '../i18n/translations';
import { useReliefGrid } from '../state/ReliefGridContext';
import { StatusText } from '../components/StatusText';

interface CrisisMapProps {
  compact?: boolean;
}

type SortKey = 'unmet' | 'remoteness' | 'pop' | 'name';

function zoneFill(unmet: number, accessibility: ReliefZone['accessibilityStatus']): string {
  if (accessibility === 'cut_off') return '#E56860';
  if (accessibility === 'unassessed') return '#64748B';
  if (unmet >= 700) return '#D97706';
  if (unmet >= 300) return '#F4B942';
  if (unmet > 0) return '#32B88A';
  return '#1F6F5B';
}

export function CrisisMap({ compact = false }: CrisisMapProps) {
  const { lang, dataset, mode, isOnline, liveConnection, publicDataLoading, incidentCoordinator } = useReliefGrid();
  const [renderer, setRenderer] = useState<'schematic' | 'maplibre'>('schematic');
  const [mapLibreError, setMapLibreError] = useState<string | null>(null);
  const [showRestricted, setAuthorizedView] = useState(false);
  const canInspect = mode === 'simulation' || incidentCoordinator;
  const authorizedView = canInspect && showRestricted;
  const [revealSensitive, setRevealSensitive] = useState(false);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<SortKey>('unmet');

  const mapContainerRef = useRef<HTMLDivElement | null>(null);

  const zoneStats = useMemo(() => {
    const map = new Map<string, { r: number; d: number; c: number; u: number; reqCount: number }>();
    for (const z of dataset.zones) {
      map.set(z.zoneId, { r: 0, d: 0, c: 0, u: 0, reqCount: 0 });
    }
    for (const r of dataset.requirements) {
      if (r.verificationStatus !== 'verified') continue;
      const cur = map.get(r.zoneId) ?? { r: 0, d: 0, c: 0, u: 0, reqCount: 0 };
      const u = computeUnmetDemand(r.verifiedQty, r.deliveredQty, r.committedQty);
      cur.r += r.verifiedQty;
      cur.d += r.deliveredQty;
      cur.c += r.committedQty;
      cur.u += u;
      cur.reqCount += 1;
      map.set(r.zoneId, cur);
    }
    return map;
  }, [dataset.zones, dataset.requirements]);

  const sortedZones = useMemo(() => {
    return [...dataset.zones].sort((a, b) => {
      const sa = zoneStats.get(a.zoneId)?.u ?? 0;
      const sb = zoneStats.get(b.zoneId)?.u ?? 0;
      if (sortBy === 'unmet') return sb - sa;
      if (sortBy === 'remoteness') return b.remotenessScore - a.remotenessScore;
      if (sortBy === 'pop') return b.estimatedAffectedPop - a.estimatedAffectedPop;
      return a.name.localeCompare(b.name);
    });
  }, [dataset.zones, zoneStats, sortBy]);

  const visibleCenters = useMemo(() => {
    return dataset.centers.filter((c) => {
      if (c.visibilityTier === 'public' && c.publicVisible) return true;
      if (!authorizedView) return false;
      if (c.visibilityTier === 'sensitive') return revealSensitive;
      return true;
    });
  }, [dataset.centers, authorizedView, revealSensitive]);

  const sensitiveCount = useMemo(
    () => dataset.centers.filter((c) => c.visibilityTier === 'sensitive').length,
    [dataset.centers]
  );

  const visibleWarehouses = useMemo<Warehouse[]>(() => authorizedView ? dataset.warehouses : [], [authorizedView, dataset.warehouses]);

  const selectedZone = useMemo(
    () => dataset.zones.find((z) => z.zoneId === selectedZoneId) ?? sortedZones[0] ?? null,
    [dataset.zones, selectedZoneId, sortedZones]
  );

  // Compute SVG bounding projection from zones/centers/warehouses
  const bounds = useMemo(() => {
    const pts: Array<{ lat: number; lng: number }> = [];
    for (const z of dataset.zones) {
      pts.push(z.centroid);
      for (const [lng, lat] of z.polygonCoords) pts.push({ lat, lng });
    }
    for (const { location: { lat, lng } } of visibleCenters) {
      if (lat !== null && lng !== null) pts.push({ lat, lng });
    }
    for (const w of visibleWarehouses) pts.push({ lat: w.location.lat, lng: w.location.lng });
    if (pts.length === 0) return { minLat: 10.6, maxLat: 11.1, minLng: 78.5, maxLng: 79.1 };
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (const p of pts) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }
    const padLat = Math.max(0.025, (maxLat - minLat) * 0.14);
    const padLng = Math.max(0.025, (maxLng - minLng) * 0.14);
    return {
      minLat: minLat - padLat,
      maxLat: maxLat + padLat,
      minLng: minLng - padLng,
      maxLng: maxLng + padLng,
    };
  }, [dataset.zones, visibleCenters, visibleWarehouses]);

  const project = (lat: number, lng: number, w = 840, h = 420) => {
    const x = ((lng - bounds.minLng) / Math.max(0.0001, bounds.maxLng - bounds.minLng)) * (w - 48) + 24;
    const y =
      h - (((lat - bounds.minLat) / Math.max(0.0001, bounds.maxLat - bounds.minLat)) * (h - 48) + 24);
    return { x, y };
  };

  // Lazy MapLibre GL JS mount when user chooses Vector Tiles
  useEffect(() => {
    if (renderer !== 'maplibre' || !mapContainerRef.current) return;
    if (!isOnline) {
      setMapLibreError('Offline detected — MapLibre remote tiles unavailable. Showing schematic fallback.');
      setRenderer('schematic');
      return;
    }
    let mapInstance: { remove: () => void } | null = null;
    let cancelled = false;
    setMapLibreError(null);

    import('maplibre-gl')
      .then((maplibregl) => {
        if (cancelled || !mapContainerRef.current) return;
        const centerLng = (bounds.minLng + bounds.maxLng) / 2;
        const centerLat = (bounds.minLat + bounds.maxLat) / 2;
        const styleUrl =
          import.meta.env.VITE_MAP_TILE_STYLE_URL || 'https://tiles.openfreemap.org/styles/positron';

        const map = new maplibregl.Map({
          container: mapContainerRef.current,
          style: styleUrl,
          center: [centerLng, centerLat],
          zoom: 10,
          attributionControl: { compact: true },
        });
        mapInstance = map;
        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

        map.on('error', () => {
          if (!cancelled) {
            setMapLibreError('Vector tile source unreachable or WebGL restricted — switch to Schematic SVG anytime.');
          }
        });

        map.on('load', () => {
          if (cancelled || !dataset.incident) return;
          const geojson = exportPublicGeoJson({
            incident: dataset.incident as Incident,
            zones: dataset.zones,
            centers: visibleCenters,
            requirements: dataset.requirements as Requirement[],
            includeRestricted: authorizedView,
          });
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          map.addSource('rg-zones', { type: 'geojson', data: geojson as any });
          map.addLayer({
            id: 'rg-zone-fill',
            type: 'fill',
            source: 'rg-zones',
            filter: ['==', ['geometry-type'], 'Polygon'],
            paint: { 'fill-color': '#F4B942', 'fill-opacity': 0.25 },
          });
          map.addLayer({
            id: 'rg-zone-line',
            type: 'line',
            source: 'rg-zones',
            filter: ['==', ['geometry-type'], 'Polygon'],
            paint: { 'line-color': '#101C28', 'line-width': 2 },
          });
          map.addLayer({
            id: 'rg-centers',
            type: 'circle',
            source: 'rg-zones',
            filter: ['==', ['geometry-type'], 'Point'],
            paint: {
              'circle-radius': 7,
              'circle-color': '#32B88A',
              'circle-stroke-color': '#101C28',
              'circle-stroke-width': 2,
            },
          });
        });
      })
      .catch(() => {
        if (!cancelled) {
          setMapLibreError('WebGL initialization failed. Switched back to Schematic SVG view.');
          setRenderer('schematic');
        }
      });

    return () => {
      cancelled = true;
      mapInstance?.remove();
    };
  }, [renderer, isOnline, bounds, dataset, authorizedView, visibleCenters]);

  const handleDownloadGeoJson = () => {
    if (!dataset.incident) return;
    const fc = exportPublicGeoJson({
      incident: dataset.incident,
      zones: dataset.zones,
      centers: dataset.centers,
      requirements: dataset.requirements,
      includeRestricted: authorizedView,
    });
    const blob = new Blob([JSON.stringify(fc, null, 2)], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${dataset.incident.incidentId.toLowerCase()}-zones.geojson`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (dataset.zones.length === 0 && visibleCenters.length === 0) {
    const hi = lang === 'hi';
    const unavailable = !isOnline || liveConnection?.reachable === false;
    return <section className="field-empty" aria-live="polite">
      <MapPin size={23} aria-hidden="true" />
      <h2>{unavailable ? hi ? 'केंद्रों की जानकारी उपलब्ध नहीं है' : 'Relief centre information is unavailable' : publicDataLoading && mode === 'live' ? hi ? 'केंद्रों की जानकारी देखी जा रही है' : 'Checking relief centre information' : hi ? 'कोई राहत केंद्र प्रकाशित नहीं है' : 'No relief centres are published'}</h2>
      <p>{hi ? 'नवीनतम जानकारी के लिए बाद में फिर देखें।' : 'Check back for locations and opening information as they are published.'}</p>
    </section>;
  }

  return (
    <div className="space-y-4">
      {/* Map Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Map renderer"
            className="inline-flex rounded-md border border-[var(--field-border)] bg-[var(--field-bg)] p-0.5 text-xs"
          >
            <button
              type="button"
              onClick={() => setRenderer('schematic')}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                renderer === 'schematic'
                  ? 'bg-[var(--field-active)] text-[var(--field-ink)]'
                  : 'text-[var(--field-muted)] hover:text-[var(--field-ink)]'
              }`}
            >
              {lang === 'hi' ? 'क्षेत्र का नक्शा' : 'Area map'}
            </button>
            <button
              type="button"
              onClick={() => setRenderer('maplibre')}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer ${
                renderer === 'maplibre'
                  ? 'bg-[var(--field-active)] text-[var(--field-ink)]'
                  : 'text-[var(--field-muted)] hover:text-[var(--field-ink)]'
              }`}
            >
              {lang === 'hi' ? 'सड़क का नक्शा' : 'Street map'}
            </button>
          </div>

          {canInspect && <button
            type="button"
            onClick={() => {
              setAuthorizedView((v) => !v);
              if (authorizedView) setRevealSensitive(false);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium cursor-pointer ${
              authorizedView
                ? 'border-[var(--field-amber)] bg-[var(--field-active)] text-[var(--field-amber)]'
                : 'border-[var(--field-border)] text-[var(--field-muted)] hover:text-[var(--field-ink)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            {authorizedView ? 'Authorized layers' : 'Public layers'}
          </button>}

          {authorizedView && sensitiveCount > 0 && (
            <button
              type="button"
              onClick={() => setRevealSensitive((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--field-danger)] text-xs text-[var(--field-danger)] hover:bg-[var(--field-active)] cursor-pointer"
            >
              {revealSensitive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {revealSensitive
                ? 'Mask Sensitive Shelter'
                : `Unlock Sensitive (${sensitiveCount}, Coord)`}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleDownloadGeoJson}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--field-border)] text-xs text-[var(--field-ink)] hover:bg-[var(--field-active)] cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[var(--field-success)]" />
          Export GeoJSON (Sensitive Stripped)
        </button>
      </div>

      {mapLibreError && (
        <p className="text-xs text-[var(--field-amber)] flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{mapLibreError}</span>
        </p>
      )}

      {/* Map Viewport + Side Inspector */}
      <div className={`grid gap-4 ${compact ? 'lg:grid-cols-3' : 'lg:grid-cols-12'}`}>
        <div
          className={`relative bg-[var(--field-inset)] border border-[var(--field-border)] rounded-md overflow-hidden ${
            compact ? 'lg:col-span-2 min-h-[320px]' : 'lg:col-span-8 min-h-[420px]'
          }`}
        >
          {renderer === 'maplibre' ? (
            <div ref={mapContainerRef} className="w-full h-full min-h-[420px]" data-testid="maplibre-canvas" />
          ) : (
            <svg
              viewBox="0 0 840 420"
              className="w-full h-full block select-none"
              role="img"
              aria-label="Interactive Relief Zone Geospatial Map"
              data-testid="schematic-gis-svg"
            >
              {/* Subtle coordinate grid */}
              <defs>
                <pattern id="rgGrid" width="60" height="60" patternUnits="userSpaceOnUse">
                  <path d="M 60 0 L 0 0 0 60" fill="none" stroke="rgba(242,245,247,0.05)" strokeWidth="1" />
                </pattern>
              </defs>
              <rect width="840" height="420" fill="url(#rgGrid)" />

              {/* Simulated river corridor visual guide */}
              <path
                d="M 40 280 Q 260 220, 440 245 T 810 155"
                fill="none"
                stroke="rgba(56, 189, 248, 0.22)"
                strokeWidth="18"
                strokeLinecap="round"
              />

              {/* Relief Zones */}
              {dataset.zones.map((z) => {
                const st = zoneStats.get(z.zoneId) ?? { r: 0, d: 0, c: 0, u: 0, reqCount: 0 };
                const fill = zoneFill(st.u, z.accessibilityStatus);
                const isSelected = selectedZone?.zoneId === z.zoneId;
                const poly = z.polygonCoords
                  .map(([lng, lat]) => {
                    const p = project(lat, lng);
                    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                  })
                  .join(' ');
                const center = project(z.centroid.lat, z.centroid.lng);
                return (
                  <g
                    key={z.zoneId}
                    tabIndex={0}
                    role="button"
                    aria-label={`${z.name}: unmet demand ${st.u}, status ${z.accessibilityStatus}`}
                    onClick={() => setSelectedZoneId(z.zoneId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedZoneId(z.zoneId);
                      }
                    }}
                    className="cursor-pointer outline-none"
                  >
                    <polygon
                      points={poly}
                      fill={fill}
                      fillOpacity={isSelected ? 0.5 : 0.28}
                      stroke={isSelected ? '#F2F5F7' : fill}
                      strokeWidth={isSelected ? 2.6 : 1.3}
                      strokeDasharray={z.accessibilityStatus === 'unassessed' ? '5 4' : undefined}
                    />
                    <text
                      x={center.x}
                      y={z.accessibilityStatus === 'cut_off' ? center.y - 8 : center.y - 4}
                      textAnchor="middle"
                      fill="#F2F5F7"
                      fontSize="11"
                      fontWeight="600"
                    >
                      {z.zoneId.replace('sim_', '').toUpperCase()}
                    </text>
                    <text
                      x={center.x}
                      y={z.accessibilityStatus === 'cut_off' ? center.y + 4 : center.y + 10}
                      textAnchor="middle"
                      fill="#F2F5F7"
                      fontSize="9.5"
                      fontFamily="IBM Plex Mono, monospace"
                      opacity="0.92"
                    >
                      U:{st.u}
                    </text>
                    {z.accessibilityStatus === 'cut_off' && (
                      <text
                        x={center.x}
                        y={center.y + 14}
                        textAnchor="middle"
                        fill="#FECACA"
                        fontSize="7.5"
                        fontWeight="700"
                        letterSpacing="0.04em"
                      >
                        CUT OFF
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Authorized Warehouses */}
              {visibleWarehouses.map((w) => {
                const p = project(w.location.lat, w.location.lng);
                return (
                  <g key={w.warehouseId}>
                    <rect
                      x={p.x - 6}
                      y={p.y - 6}
                      width="12"
                      height="12"
                      rx="2"
                      fill="#38BDF8"
                      stroke="#101C28"
                      strokeWidth="1.5"
                    />
                    <title>{`${w.name} (${w.visibilityTier})`}</title>
                  </g>
                );
              })}

              {/* Relief Centres */}
              {visibleCenters.map((c: ReliefCenter) => {
                const { lat, lng } = c.location;
                if (lat === null || lng === null) return null;
                const coords =
                  c.visibilityTier === 'sensitive' && !revealSensitive
                    ? coarsenCoordinates(lat, lng)
                    : { lat, lng };
                const p = project(coords.lat, coords.lng);
                const isSensitive = c.visibilityTier === 'sensitive';
                return (
                  <g key={c.centerId}>
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={isSensitive ? 6 : 4.5}
                      fill={isSensitive ? '#E56860' : '#32B88A'}
                      stroke="#101C28"
                      strokeWidth="1.5"
                    />
                    <title>{`${c.name} (${c.operationalStatus})`}</title>
                  </g>
                );
              })}
            </svg>
          )}

          {/* Legend & Attribution */}
          <div className="field-map-overlay absolute bottom-2.5 left-2.5 right-2.5 px-3 py-1.5 rounded-md flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--field-muted)]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#32B88A]" /> Low U / Centre
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#F4B942]" /> High U
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#E56860]" /> Cut-off
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[var(--field-control-border)]" /> Unassessed
              </span>
              {authorizedView && (
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[var(--field-control-border)]" /> Warehouse
                </span>
              )}
            </div>
            <span className="text-[10px]">
              {renderer === 'maplibre' ? '© OpenStreetMap · OpenFreeMap' : 'Offline-ready GeoJSON projection'}
            </span>
          </div>
        </div>

        {/* Selected Zone Inspector */}
        <div
          className={`bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md p-4 flex flex-col justify-between gap-4 ${
            compact ? 'lg:col-span-1' : 'lg:col-span-4'
          }`}
        >
          {selectedZone ? (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-mono text-[var(--field-muted)]">
                    {selectedZone.zoneId} · geohash {selectedZone.geohash}
                  </p>
                  <h3 className="font-display font-semibold text-base text-[var(--field-ink)] mt-0.5">
                    {lang === 'hi' ? selectedZone.nameHi : selectedZone.name}
                  </h3>
                </div>
                <StatusText
                  label={selectedZone.accessibilityStatus.replace(/_/g, ' ')}
                  tone={
                    selectedZone.accessibilityStatus === 'accessible'
                      ? 'emerald'
                      : selectedZone.accessibilityStatus === 'restricted'
                        ? 'amber'
                        : selectedZone.accessibilityStatus === 'cut_off'
                          ? 'red'
                          : 'slate'
                  }
                  icon={
                    selectedZone.accessibilityStatus === 'accessible'
                      ? 'check'
                      : selectedZone.accessibilityStatus === 'cut_off'
                        ? 'block'
                        : selectedZone.accessibilityStatus === 'unassessed'
                          ? 'unknown'
                          : 'warn'
                  }
                />
              </div>

              {(() => {
                const st = zoneStats.get(selectedZone.zoneId) ?? { r: 0, d: 0, c: 0, u: 0, reqCount: 0 };
                return (
                  <div className="grid grid-cols-2 gap-2 pt-1 tabular-nums">
                    <div className="bg-[var(--field-bg)] rounded p-2.5 border border-[var(--field-border)]">
                      <p className="text-[11px] text-[var(--field-muted)]">Verified R</p>
                      <p className="font-mono text-base font-semibold text-[var(--field-ink)]">
                        {formatNumber(st.r, lang)}
                      </p>
                    </div>
                    <div className="bg-[var(--field-bg)] rounded p-2.5 border border-[var(--field-border)]">
                      <p className="text-[11px] text-[var(--field-muted)]">Unmet U</p>
                      <p className="font-mono text-base font-semibold text-[var(--field-amber)]">
                        {formatNumber(st.u, lang)}
                      </p>
                    </div>
                    <div className="bg-[var(--field-bg)] rounded p-2.5 border border-[var(--field-border)]">
                      <p className="text-[11px] text-[var(--field-muted)]">Delivered D</p>
                      <p className="font-mono text-base font-semibold text-[var(--field-success)]">
                        {formatNumber(st.d, lang)}
                      </p>
                    </div>
                    <div className="bg-[var(--field-bg)] rounded p-2.5 border border-[var(--field-border)]">
                      <p className="text-[11px] text-[var(--field-muted)]">Committed C</p>
                      <p className="font-mono text-base font-semibold text-[var(--field-muted)]">
                        {formatNumber(st.c, lang)}
                      </p>
                    </div>
                  </div>
                );
              })()}

              <div className="text-xs text-[var(--field-muted)] space-y-1 tabular-nums">
                <p>
                  Affected est.:{' '}
                  <span className="text-[var(--field-ink)] font-mono">
                    {formatNumber(selectedZone.estimatedAffectedPop, lang)}
                  </span>{' '}
                  · Remoteness:{' '}
                  <span className="text-[var(--field-ink)] font-mono">
                    {(selectedZone.remotenessScore * 100).toFixed(0)}%
                  </span>
                </p>
                <p>
                  Freshness lag:{' '}
                  <span className="text-[var(--field-ink)] font-mono">
                    {formatFreshnessHours(selectedZone.lastAssessedAt).toFixed(1)}h
                  </span>
                </p>
              </div>

              {selectedZone.accessibilityStatus === 'unassessed' && (
                <p className="text-xs text-[var(--field-amber)] bg-[var(--field-bg)] border border-[var(--field-amber)] rounded p-2.5">
                  {t(lang, 'unassessedWarn')}
                </p>
              )}

              {selectedZone.roadClosures.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-[var(--field-danger)] flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Verified road closures ({selectedZone.roadClosures.length})
                  </p>
                  {selectedZone.roadClosures.map((rc) => (
                    <p key={rc.id} className="text-xs text-[var(--field-muted)] bg-[var(--field-bg)] rounded p-2">
                      {rc.description}
                    </p>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          <div className="text-[11px] text-[var(--field-muted)] border-t border-[var(--field-border)] pt-3 flex items-start gap-1.5">
            <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--field-success)]" />
            <span>
              {t(lang, 'routeSafetyWarn')}
            </span>
          </div>
        </div>
      </div>

      {/* Synchronized Keyboard-Navigable Non-Map Table */}
      {!compact && (
        <div className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--field-border)] flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display font-semibold text-sm text-[var(--field-ink)]">
              Synchronized Relief Zone & Centre Table ({sortedZones.length} zones · {visibleCenters.length} visible centres)
            </h3>
            <label className="inline-flex items-center gap-2 text-xs text-[var(--field-muted)]">
              <span>Sort by</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                className="bg-[var(--field-bg)] border border-[var(--field-border)] rounded px-2 py-1 text-xs text-[var(--field-ink)]"
              >
                <option value="unmet">Unmet Demand (U)</option>
                <option value="remoteness">Remoteness Score</option>
                <option value="pop">Affected Population</option>
                <option value="name">Zone Name</option>
              </select>
            </label>
          </div>
          <div className="overflow-x-auto field-scroll">
            <table className="w-full text-left text-xs border-collapse tabular-nums">
              <thead>
                <tr className="bg-[var(--field-bg)] text-[var(--field-muted)] border-b border-[var(--field-border)]">
                  <th className="py-2.5 px-4 font-medium">Zone</th>
                  <th className="py-2.5 px-3 font-medium">Access</th>
                  <th className="py-2.5 px-3 font-medium text-right">Pop.</th>
                  <th className="py-2.5 px-3 font-medium text-right">Remote</th>
                  <th className="py-2.5 px-3 font-medium text-right">R</th>
                  <th className="py-2.5 px-3 font-medium text-right">D</th>
                  <th className="py-2.5 px-3 font-medium text-right">C</th>
                  <th className="py-2.5 px-4 font-medium text-right">Unmet U</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F5F7]/8">
                {sortedZones.map((z) => {
                  const st = zoneStats.get(z.zoneId) ?? { r: 0, d: 0, c: 0, u: 0, reqCount: 0 };
                  const active = selectedZone?.zoneId === z.zoneId;
                  return (
                    <tr
                      key={z.zoneId}
                      onClick={() => setSelectedZoneId(z.zoneId)}
                      className={`cursor-pointer field-transition ${
                        active ? 'bg-[var(--field-active)]' : 'hover:bg-[var(--field-active)]'
                      }`}
                    >
                      <td className="py-2.5 px-4 font-medium text-[var(--field-ink)]">
                        {lang === 'hi' ? z.nameHi : z.name}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusText
                          label={z.accessibilityStatus.replace(/_/g, ' ')}
                          tone={
                            z.accessibilityStatus === 'accessible'
                              ? 'emerald'
                              : z.accessibilityStatus === 'cut_off'
                                ? 'red'
                                : z.accessibilityStatus === 'restricted'
                                  ? 'amber'
                                  : 'slate'
                          }
                          icon={
                            z.accessibilityStatus === 'accessible'
                              ? 'check'
                              : z.accessibilityStatus === 'cut_off'
                                ? 'block'
                                : z.accessibilityStatus === 'unassessed'
                                  ? 'unknown'
                                  : 'warn'
                          }
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[var(--field-muted)]">
                        {formatNumber(z.estimatedAffectedPop, lang)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[var(--field-muted)]">
                        {(z.remotenessScore * 100).toFixed(0)}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[var(--field-ink)]">
                        {formatNumber(st.r, lang)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[var(--field-success)]">
                        {formatNumber(st.d, lang)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-[var(--field-muted)]">
                        {formatNumber(st.c, lang)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold text-[var(--field-amber)]">
                        {formatNumber(st.u, lang)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Relief Centres Freshness Strip */}
          {visibleCenters.length > 0 && (
            <div className="px-4 py-3 border-t border-[var(--field-border)] bg-[var(--field-bg)] space-y-2">
              <p className="text-xs font-medium text-[var(--field-muted)] flex items-center gap-1.5">
                <WarehouseIcon className="w-3.5 h-3.5 text-[var(--field-success)]" />
                Visible Relief Centres ({visibleCenters.length})
              </p>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {visibleCenters.map((c) => {
                  const stale = isCapacityStale(c.capacityVerifiedAt);
                  return (
                    <div
                      key={c.centerId}
                      className="bg-[var(--field-surface)] border border-[var(--field-border)] rounded p-2.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[var(--field-ink)] truncate">{c.name}</span>
                        <span className="text-[11px] font-mono text-[var(--field-muted)]">
                          {c.reportedOccupancy}/{c.verifiedCapacity}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--field-muted)]">{c.location.addressText}</p>
                      {(c.location.lat === null || c.location.lng === null) && <p className="text-[11px] text-[var(--field-muted)]">{lang === 'hi' ? 'नक्शे की स्थिति प्रकाशित नहीं है।' : 'Map location is unavailable.'}</p>}
                      {stale && (
                        <p className="text-[11px] text-[var(--field-amber)]">{t(lang, 'staleOccupancyWarn')}</p>
                      )}
                      {c.visibilityTier === 'sensitive' && (
                        <p className="text-[11px] text-[var(--field-danger)]">Sensitive safe space — coordinator unlocked</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
