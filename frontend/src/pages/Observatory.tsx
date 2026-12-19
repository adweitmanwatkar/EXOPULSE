import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Globe2,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Panel from '../components/ui/Panel';
import Badge from '../components/ui/Badge';
import LoadingState from '../components/ui/LoadingState';
import ErrorState from '../components/ui/ErrorState';
import EmptyState from '../components/ui/EmptyState';
import PlanetViewer from '../components/space/PlanetViewer';
import OrbitMap from '../components/observatory/OrbitMap';
import { api, getErrorMessage } from '../lib/api';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { formatInteger, formatNumber, planetClass, sourceLabel } from '../lib/format';
import type { Planet } from '../types';

const PAGE_SIZE = 10;
const DEFAULT_SYSTEM = 'TRAPPIST-1';
const DEFAULT_PLANET = 'TRAPPIST-1 e';

const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest discoveries' },
  { value: 'name', label: 'Planet name A–Z' },
  { value: 'radius_desc', label: 'Largest radius' },
  { value: 'radius_asc', label: 'Smallest radius' },
  { value: 'period_asc', label: 'Shortest orbital period' },
  { value: 'distance_asc', label: 'Closest to Earth' },
];

function InfoCell({
  label,
  value,
  unit,
  wide = false,
}: {
  label: string;
  value: string;
  unit?: string;
  wide?: boolean;
}) {
  return (
    <div className={`border-t border-line/70 pt-3 ${wide ? 'col-span-2' : ''}`}>
      <dt className="hud-label mb-1.5">{label}</dt>
      <dd className="font-mono text-[13px] leading-snug text-frost">
        {value}
        {unit && value !== '—' && <span className="ml-1 text-[10px] text-mist">{unit}</span>}
      </dd>
    </div>
  );
}

export default function Observatory() {
  const [searchParams] = useSearchParams();
  const requestedPlanet = searchParams.get('planet');

  const [selected, setSelected] = useState<Planet | null>(null);
  const [systemPlanets, setSystemPlanets] = useState<Planet[]>([]);
  const [systemLoading, setSystemLoading] = useState(true);
  const [systemWarning, setSystemWarning] = useState<string | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);

  const [catalogItems, setCatalogItems] = useState<Planet[]>([]);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [catalogLive, setCatalogLive] = useState(true);
  const [catalogSource, setCatalogSource] = useState('nasa-exoplanet-archive');
  const [catalogWarning, setCatalogWarning] = useState<string | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 350);
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(0);
  const [retryTick, setRetryTick] = useState(0);

  const initialised = useRef(false);
  const systemHostRef = useRef<string | null>(null);
  const systemRequestRef = useRef(0);

  const loadSystem = useCallback((planet: Planet) => {
    setSelected(planet);
    setAutoRotate(true);
    const host = (planet.host ?? '').trim();
    const hostKey = host.toLowerCase();
    if (hostKey && systemHostRef.current === hostKey) return;
    systemHostRef.current = hostKey;
    setSystemPlanets([planet]);
    if (!hostKey) {
      setSystemWarning(null);
      setSystemLoading(false);
      return;
    }
    const requestId = ++systemRequestRef.current;
    setSystemLoading(true);
    setSystemWarning(null);
    api
      .getExoplanets({ search: host, limit: 20, sort: 'period_asc' })
      .then((result) => {
        if (requestId !== systemRequestRef.current) return;
        const matches = result.items.filter((item) => (item.host ?? '').trim().toLowerCase() === hostKey);
        setSystemPlanets(matches.length > 0 ? matches : [planet]);
        setSystemWarning(
          result.warning
            ? `Companion worlds could not be loaded from the live archive. ${result.warning}`
            : null,
        );
      })
      .catch(() => {
        if (requestId !== systemRequestRef.current) return;
        setSystemPlanets([planet]);
        setSystemWarning('Could not load companion planets for this host star.');
      })
      .finally(() => {
        if (requestId === systemRequestRef.current) setSystemLoading(false);
      });
  }, []);

  // Initial load: featured multi-planet system, optionally overridden by ?planet=.
  useEffect(() => {
    if (initialised.current) return;
    initialised.current = true;

    const initialise = async () => {
      setSystemLoading(true);
      try {
        if (requestedPlanet) {
          const wanted = await api.getExoplanets({ search: requestedPlanet, limit: 8, sort: 'name' });
          const exact =
            wanted.items.find((item) => item.name.toLowerCase() === requestedPlanet.toLowerCase()) ??
            wanted.items[0];
          if (exact) {
            systemHostRef.current = null;
            loadSystem(exact);
            return;
          }
        }
        const result = await api.getExoplanets({ search: DEFAULT_SYSTEM, limit: 20, sort: 'period_asc' });
        const matches = result.items.filter(
          (item) => (item.host ?? '').trim().toLowerCase() === DEFAULT_SYSTEM.toLowerCase(),
        );
        const system = matches.length > 0 ? matches : result.items;
        const featured = system.find((item) => item.name === DEFAULT_PLANET) ?? system[0] ?? null;
        systemRequestRef.current += 1;
        systemHostRef.current = featured ? (featured.host ?? '').trim().toLowerCase() : null;
        setSelected(featured);
        setSystemPlanets(featured ? system : []);
        setSystemWarning(result.warning);
      } catch (error) {
        setSystemWarning(getErrorMessage(error));
      } finally {
        setSystemLoading(false);
      }
    };
    void initialise();
  }, [loadSystem, requestedPlanet]);

  // Catalog query.
  useEffect(() => {
    let cancelled = false;
    setCatalogLoading(true);
    setCatalogError(null);
    api
      .getExoplanets({
        search: debouncedSearch,
        sort,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      })
      .then((result) => {
        if (cancelled) return;
        setCatalogItems(result.items);
        setCatalogTotal(result.total);
        setCatalogLive(result.live);
        setCatalogSource(result.source);
        setCatalogWarning(result.warning);
      })
      .catch((error) => {
        if (cancelled) return;
        setCatalogError(getErrorMessage(error));
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, sort, page, retryTick]);

  const totalPages = Math.max(1, Math.ceil(catalogTotal / PAGE_SIZE));
  const rangeStart = catalogTotal === 0 ? 0 : page * PAGE_SIZE + 1;
  const rangeEnd = Math.min(catalogTotal, (page + 1) * PAGE_SIZE);
  const planetMeta = selected ? planetClass(selected.radius_earth) : null;

  return (
    <div className="page-wrap">
      <PageHeader
        module="Module A // Exploration"
        title="Exoplanet Observatory"
        description="Explore interactive 3D worlds and the star systems they belong to. Archive values come from the NASA Exoplanet Archive; planet surfaces are procedural visualisations and are not real imagery."
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="cyan" dot>
              Real-time 3D
            </Badge>
            <Badge tone={catalogLive ? 'muted' : 'amber'} dot>
              {catalogLive ? 'NASA archive catalog' : 'Curated fallback catalog'}
            </Badge>
          </div>
        }
      />

      <div className="grid gap-5 xl:grid-cols-12">
        {/* 3D viewport */}
        <Panel
          className="xl:col-span-7"
          padded={false}
          kicker="Render viewport // real-time"
          title="Interactive planetary scan"
          actions={
            <button
              type="button"
              onClick={() => setAutoRotate((value) => !value)}
              className="btn-secondary px-3 py-2 text-[10px]"
              aria-pressed={autoRotate}
            >
              {autoRotate ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {autoRotate ? 'Pause orbit' : 'Auto orbit'}
            </button>
          }
        >
          <div className="relative h-[440px] sm:h-[540px] lg:h-[600px]">
            {selected ? (
              <>
                <PlanetViewer planet={selected} autoRotate={autoRotate} />
                <div className="pointer-events-none absolute left-5 top-5 max-w-[70%]">
                  <div className="hud-label mb-2 text-cyan-soft/80">Now viewing</div>
                  <div className="font-display text-2xl font-medium leading-tight tracking-tight text-frost sm:text-3xl">
                    {selected.name}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Badge tone="violet">{planetMeta?.label}</Badge>
                    <span className="font-mono text-[10px] text-mist">
                      {formatNumber(selected.radius_earth, 2)} R⊕
                    </span>
                  </div>
                </div>
                <div className="pointer-events-none absolute inset-x-5 bottom-5 flex flex-wrap items-end justify-between gap-2">
                  <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-mist/80">
                    Drag to rotate · scroll to zoom
                  </span>
                  <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-mist/60">
                    Procedural render · not to scale
                  </span>
                </div>
              </>
            ) : systemLoading ? (
              <div className="flex h-full items-center justify-center px-6">
                <div className="w-full max-w-sm">
                  <LoadingState label="Calibrating render viewport" rows={3} />
                </div>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center">
                <EmptyState
                  icon={<Globe2 className="h-5 w-5" />}
                  title="No planet selected"
                  message={
                    systemWarning ??
                    'Choose a world from the archive catalog below to load its 3D visualisation.'
                  }
                />
              </div>
            )}
          </div>
        </Panel>

        {/* Dossier */}
        <Panel
          className="xl:col-span-5"
          kicker="Archive record // selected world"
          title="Planet dossier"
          accent="violet"
          actions={
            selected && (
              <Link
                to={`/discovery?search=${encodeURIComponent(selected.name)}`}
                className="btn-ghost"
              >
                Open in archive <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            )
          }
        >
          {selected ? (
            <div>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-3xl font-medium leading-tight tracking-tight text-frost">
                    {selected.name}
                  </h3>
                  <p className="mt-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-mist">
                    Host star // <span className="text-cyan-soft">{selected.host ?? 'Not reported'}</span>
                  </p>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <Badge tone={selected.source === 'nasa-exoplanet-archive' ? 'cyan' : 'amber'} dot>
                    {sourceLabel(selected.source)}
                  </Badge>
                  <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-mist/70">
                    ID {selected.id.slice(0, 18)}
                  </span>
                </div>
              </div>

              <p className="mt-5 text-sm leading-relaxed text-mist">
                {selected.name} orbits {selected.host ?? 'its host star'}
                {selected.discovery_year ? ` and was reported in ${selected.discovery_year}` : ''}
                {selected.method ? ` using the ${selected.method} method` : ''}.{' '}
                {planetMeta ? `${planetMeta.label}: ${planetMeta.note}` : ''}
              </p>

              <dl className="mt-6 grid grid-cols-2 gap-x-5 gap-y-4">
                <InfoCell label="Planet radius" value={formatNumber(selected.radius_earth, 2)} unit="R⊕" />
                <InfoCell label="Orbital period" value={formatNumber(selected.period_days, selected.period_days !== null && selected.period_days < 10 ? 3 : 2)} unit="days" />
                <InfoCell label="Discovery method" value={selected.method ?? '—'} />
                <InfoCell label="Discovery year" value={selected.discovery_year ? String(selected.discovery_year) : '—'} />
                <InfoCell
                  label="Distance from Earth"
                  value={
                    selected.distance_pc !== null
                      ? `${formatNumber(selected.distance_pc * 3.26156, 1)} ly`
                      : '—'
                  }
                />
                <InfoCell label="Equilibrium temp." value={formatNumber(selected.equilibrium_temp_k, 0)} unit="K" />
                <InfoCell label="Host star temp." value={formatNumber(selected.stellar_temp_k, 0)} unit="K" />
                <InfoCell label="Planet mass" value={formatNumber(selected.mass_earth, 2)} unit="M⊕" />
                <InfoCell label="Semi-major axis" value={formatNumber(selected.semi_major_axis_au, 3)} unit="AU" />
                <InfoCell label="Discovery facility" value={selected.facility ?? '—'} />
              </dl>

              {selected.source !== 'nasa-exoplanet-archive' && (
                <p className="mt-5 border border-amber-300/20 bg-amber-300/[0.035] px-3.5 py-3 text-[12px] leading-relaxed text-amber-100/80">
                  This record comes from the curated fallback snapshot because the live archive was
                  not available. Values are approximate reference figures.
                </p>
              )}
            </div>
          ) : systemLoading ? (
            <LoadingState label="Loading archive record" rows={5} />
          ) : (
            <EmptyState
              icon={<Orbit className="h-5 w-5" />}
              title="No archive record selected"
              message={systemWarning ?? 'Select a planet in the catalog to open its archive record.'}
            />
          )}
        </Panel>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-12">
        {/* Star system explorer */}
        <Panel
          className="xl:col-span-5"
          kicker="Star system explorer"
          title="Orbital schematic"
          accent="violet"
          actions={
            systemLoading ? (
              <span className="flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.18em] text-mist">
                <span className="h-3 w-3 animate-spin rounded-full border border-cyan/25 border-t-cyan" />
                Syncing system
              </span>
            ) : (
              <Badge tone="muted">{systemPlanets.length} in system</Badge>
            )
          }
        >
          {selected ? (
            <>
              <OrbitMap
                systemPlanets={systemPlanets}
                selected={selected}
                systemName={selected.host ?? selected.name}
                onSelect={(planet) => {
                  if (planet.id !== selected.id) loadSystem(planet);
                }}
              />
              {systemWarning && (
                <p className="mt-4 border border-amber-300/20 bg-amber-300/[0.035] px-3.5 py-3 text-[12px] leading-relaxed text-amber-100/80">
                  {systemWarning}
                </p>
              )}
            </>
          ) : (
            <EmptyState
              icon={<Orbit className="h-5 w-5" />}
              title="System map on standby"
              message="Select a world to draw its host system."
            />
          )}
        </Panel>

        {/* Catalog */}
        <Panel
          className="xl:col-span-7"
          padded={false}
          kicker="Searchable planet catalog"
          title="Archive worlds"
          actions={
            <Badge tone={catalogLive ? 'cyan' : 'amber'} dot>
              {catalogLive ? 'Live query' : 'Fallback data'}
            </Badge>
          }
        >
          <div className="border-b border-line p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-mist/60" aria-hidden="true" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(0);
                  }}
                  placeholder="Search planet or host star (e.g. TRAPPIST-1, Kepler-452)"
                  className="field pl-10"
                  aria-label="Search exoplanet catalog"
                />
              </div>
              <select
                value={sort}
                onChange={(event) => {
                  setSort(event.target.value);
                  setPage(0);
                }}
                className="select-dark sm:w-[220px]"
                aria-label="Sort catalog"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-mist">
                {catalogLoading
                  ? 'Querying archive…'
                  : `${formatInteger(catalogTotal)} matching planets · showing ${rangeStart}–${rangeEnd}`}
              </span>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setSearch('');
                  setSort('newest');
                  setPage(0);
                }}
              >
                <RotateCcw className="h-3 w-3" /> Reset catalog
              </button>
            </div>
          </div>

          {(catalogWarning || (!catalogLive && catalogItems.length > 0)) && (
            <div className="border-b border-amber-300/20 bg-amber-300/[0.04] px-4 py-3 text-[12px] leading-relaxed text-amber-100/80 sm:px-5">
              {catalogWarning ??
                'Live archive unavailable. Showing the curated fallback list, not live NASA data.'}
            </div>
          )}

          <div className="min-h-[420px]">
            {catalogLoading ? (
              <div className="px-4 sm:px-5">
                <LoadingState label="Searching the archive" rows={6} />
              </div>
            ) : catalogError ? (
              <div className="p-4 sm:p-5">
                <ErrorState
                  title="Catalog query failed"
                  message={catalogError}
                  onRetry={() => setRetryTick((value) => value + 1)}
                />
              </div>
            ) : catalogItems.length === 0 ? (
              <EmptyState
                icon={<Search className="h-5 w-5" />}
                title="No planets match this search"
                message="Try a shorter name, a host star such as TRAPPIST-1, or reset the catalog."
                action={
                  <button
                    type="button"
                    className="btn-secondary px-4 py-2 text-[10px]"
                    onClick={() => {
                      setSearch('');
                      setPage(0);
                    }}
                  >
                    Clear search
                  </button>
                }
              />
            ) : (
              <>
                <div className="hidden grid-cols-[minmax(0,1.55fr)_minmax(0,0.95fr)_86px_78px_58px] gap-3 border-b border-line px-5 py-2.5 font-mono text-[9px] uppercase tracking-[0.18em] text-mist md:grid">
                  <span>Planet / host star</span>
                  <span>Method</span>
                  <span className="text-right">Period</span>
                  <span className="text-right">Radius</span>
                  <span className="text-right">Year</span>
                </div>
                <div className="max-h-[520px] overflow-y-auto">
                  {catalogItems.map((planet) => {
                    const active = planet.id === selected?.id;
                    return (
                      <button
                        key={`${planet.id}-${planet.source}`}
                        type="button"
                        onClick={() => loadSystem(planet)}
                        aria-pressed={active}
                        className={`grid w-full grid-cols-2 items-center gap-x-4 gap-y-1.5 border-b border-line/60 px-4 py-3.5 text-left transition-colors sm:px-5 md:grid-cols-[minmax(0,1.55fr)_minmax(0,0.95fr)_86px_78px_58px] md:gap-3 ${
                          active
                            ? 'bg-cyan/[0.07] shadow-[inset_2px_0_0_#35DFFF]'
                            : 'hover:bg-cyan/[0.035]'
                        }`}
                      >
                        <span className="col-span-2 min-w-0 md:col-span-1">
                          <span className={`block truncate font-display text-[15px] font-medium ${active ? 'text-cyan-soft' : 'text-frost'}`}>
                            {planet.name}
                          </span>
                          <span className="mt-0.5 block truncate font-mono text-[10px] uppercase tracking-[0.12em] text-mist">
                            {planet.host ?? 'Host unknown'}
                            {active && <span className="ml-2 text-cyan">// selected</span>}
                          </span>
                        </span>
                        <span className="truncate text-xs text-mist" title={planet.method ?? undefined}>
                          {planet.method ?? '—'}
                        </span>
                        <span className="text-right font-mono text-[11px] text-frost/90">
                          {formatNumber(planet.period_days, 2)} <span className="text-[9px] text-mist">d</span>
                        </span>
                        <span className="text-right font-mono text-[11px] text-frost/90">
                          {formatNumber(planet.radius_earth, 2)} <span className="text-[9px] text-mist">R⊕</span>
                        </span>
                        <span className="text-right font-mono text-[11px] text-mist">
                          {planet.discovery_year ?? '—'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-4 sm:px-5">
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-mist">
              Page {page + 1} / {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((value) => Math.max(0, value - 1))}
                disabled={page === 0 || catalogLoading}
                className="btn-secondary px-3 py-2 text-[10px]"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Previous
              </button>
              <button
                type="button"
                onClick={() => setPage((value) => Math.min(totalPages - 1, value + 1))}
                disabled={page >= totalPages - 1 || catalogLoading}
                className="btn-secondary px-3 py-2 text-[10px]"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </Panel>
      </div>

      <p className="mt-6 flex items-start gap-2 text-[11px] leading-relaxed text-mist/70">
        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan/60" aria-hidden="true" />
        Catalog source: {sourceLabel(catalogSource)}. 3D planet surfaces are generated in the browser
        from the selected world&apos;s radius class. They are illustrative, not telescope images.
      </p>
    </div>
  );
}
