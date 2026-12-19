import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Database,
  Orbit,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Panel from '../components/ui/Panel';
import Badge from '../components/ui/Badge';
import LoadingState from '../components/ui/LoadingState';
import ErrorState from '../components/ui/ErrorState';
import EmptyState from '../components/ui/EmptyState';
import { api, getErrorMessage } from '../lib/api';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { formatInteger, formatNumber, planetClass, sourceLabel } from '../lib/format';
import type { MethodCount, Planet, PlanetPage } from '../types';

const PAGE_SIZE = 15;
const CURRENT_YEAR = new Date().getFullYear();

const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest discoveries first' },
  { value: 'oldest', label: 'Oldest discoveries first' },
  { value: 'name', label: 'Planet name A–Z' },
  { value: 'radius_desc', label: 'Largest radius first' },
  { value: 'radius_asc', label: 'Smallest radius first' },
  { value: 'period_asc', label: 'Shortest period first' },
  { value: 'distance_asc', label: 'Closest to Earth first' },
];

function periodDigits(value: number | null): number {
  if (value === null) return 2;
  if (value < 10) return 3;
  return 2;
}

export default function DiscoveryCenter() {
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [method, setMethod] = useState(searchParams.get('method') ?? '');
  const [year, setYear] = useState(searchParams.get('year') ?? '');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(0);
  const [retryTick, setRetryTick] = useState(0);

  const debouncedSearch = useDebouncedValue(search, 400);

  const [result, setResult] = useState<PlanetPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [methods, setMethods] = useState<MethodCount[]>([]);

  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api
      .getMethods()
      .then((response) => setMethods(response.items))
      .catch(() => setMethods([]));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getExoplanets({
        search: debouncedSearch,
        method,
        year: year ? Number(year) : null,
        sort,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      })
      .then((response) => {
        if (cancelled) return;
        setResult(response);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(getErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, method, year, sort, page, retryTick]);

  const years = useMemo(() => {
    const list: number[] = [];
    for (let y = CURRENT_YEAR; y >= 1992; y -= 1) list.push(y);
    return list;
  }, []);

  const total = result?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rangeStart = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const rangeEnd = Math.min(total, (page + 1) * PAGE_SIZE);
  const hasFilters = search.trim() !== '' || method !== '' || year !== '' || sort !== 'newest';

  const resetFilters = () => {
    setSearch('');
    setMethod('');
    setYear('');
    setSort('newest');
    setPage(0);
  };

  const goToPage = (next: number) => {
    setPage(next);
    if (resultsRef.current) {
      resultsRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const methodLabel = methods.find((item) => item.method === method)?.count;

  return (
    <div className="page-wrap">
      <PageHeader
        module="Module D // Archive"
        title="Discovery Center"
        description="Search the confirmed exoplanet catalog. Each row carries its archive source, discovery method, orbital period and radius so you can compare worlds directly."
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={result?.live === false ? 'amber' : 'cyan'} dot pulse={loading}>
              {loading
                ? 'Querying archive'
                : result?.live === false
                  ? 'Fallback dataset'
                  : result?.cache === 'hit'
                    ? 'Live NASA archive · cached'
                    : 'Live NASA archive'}
            </Badge>
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-mist">
              {result ? `${formatInteger(total)} matches` : '—'}
            </span>
          </div>
        }
      />

      <Panel padded={false} className="mb-5">
        <div className="p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-2">
            <SlidersHorizontal className="h-3.5 w-3.5 text-cyan" aria-hidden="true" />
            <span className="hud-label">Filter archive</span>
          </div>
          <div className="grid gap-3 lg:grid-cols-12">
            <div className="relative lg:col-span-4">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-mist/60" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(0);
                }}
                className="field pl-10"
                placeholder="Planet or host star…"
                aria-label="Search by planet or host star"
              />
            </div>
            <div className="lg:col-span-3">
              <select
                value={method}
                onChange={(event) => {
                  setMethod(event.target.value);
                  setPage(0);
                }}
                className="select-dark"
                aria-label="Filter by discovery method"
              >
                <option value="">All discovery methods</option>
                {methods.map((item) => (
                  <option key={item.method} value={item.method}>
                    {item.method} ({formatInteger(item.count)})
                  </option>
                ))}
                {method && !methods.some((item) => item.method === method) && (
                  <option value={method}>{method}</option>
                )}
              </select>
            </div>
            <div className="lg:col-span-2">
              <select
                value={year}
                onChange={(event) => {
                  setYear(event.target.value);
                  setPage(0);
                }}
                className="select-dark"
                aria-label="Filter by discovery year"
              >
                <option value="">Any year</option>
                {years.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
            <div className="lg:col-span-3">
              <select
                value={sort}
                onChange={(event) => {
                  setSort(event.target.value);
                  setPage(0);
                }}
                className="select-dark"
                aria-label="Sort results"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-mist">
              {method && <Badge tone="violet">Method: {method}</Badge>}
              {year && <Badge tone="violet">Year: {year}</Badge>}
              {search.trim() && <Badge tone="muted">Search: “{search.trim()}”</Badge>}
              {!hasFilters && <span className="text-mist/70">No filters applied. Showing the newest archive entries.</span>}
              {methodLabel !== undefined && method && (
                <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-mist/70">
                  {formatInteger(methodLabel)} archive-wide
                </span>
              )}
            </div>
            {hasFilters && (
              <button type="button" onClick={resetFilters} className="btn-ghost">
                <RotateCcw className="h-3 w-3" /> Reset filters
              </button>
            )}
          </div>
        </div>
      </Panel>

      {result?.warning && (
        <div className="mb-5 border border-amber-300/25 bg-amber-300/[0.045] px-4 py-3.5 text-[13px] leading-relaxed text-amber-100/85">
          {result.warning}
        </div>
      )}

      <div ref={resultsRef} className="scroll-mt-24">
        <Panel padded={false}>
          {loading && !result ? (
            <div className="p-5 sm:p-6">
              <LoadingState label="Querying NASA Exoplanet Archive" rows={8} />
            </div>
          ) : error && !result ? (
            <div className="p-5 sm:p-6">
              <ErrorState
                title="Archive link failed"
                message={error}
                onRetry={() => setRetryTick((value) => value + 1)}
              />
            </div>
          ) : result && result.items.length === 0 ? (
            <EmptyState
              icon={<Database className="h-5 w-5" />}
              title="No confirmed planets match"
              message="Try a broader name, another discovery method, or clear the year filter. The live archive may also have no entry with this exact combination."
              action={
                <button type="button" onClick={resetFilters} className="btn-secondary px-4 py-2 text-[10px]">
                  <RotateCcw className="h-3.5 w-3.5" /> Reset filters
                </button>
              }
            />
          ) : result ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-6">
                <div>
                  <div className="hud-label mb-1">Archive results</div>
                  <div className="text-sm text-frost">
                    {loading ? (
                      <span className="text-mist">Updating results…</span>
                    ) : (
                      <>
                        Showing <span className="font-mono text-cyan-soft">{formatInteger(rangeStart)}–{formatInteger(rangeEnd)}</span>{' '}
                        of <span className="font-mono text-cyan-soft">{formatInteger(total)}</span> planets
                      </>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {result.live && (
                    <Badge tone={result.cache === 'hit' ? 'muted' : 'cyan'} dot>
                      {result.cache === 'hit' ? 'Served from 10-minute cache' : 'Fresh archive query'}
                    </Badge>
                  )}
                  <Badge tone={result.live ? 'cyan' : 'amber'} dot>
                    {result.live ? 'Source: NASA Exoplanet Archive' : 'Source: curated fallback snapshot'}
                  </Badge>
                </div>
              </div>

              {/* Desktop / tablet table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="data-table min-w-[980px]">
                  <thead>
                    <tr>
                      <th scope="col">Planet</th>
                      <th scope="col">Host star</th>
                      <th scope="col">Discovery method</th>
                      <th scope="col" className="text-right">Orbital period</th>
                      <th scope="col" className="text-right">Planet radius</th>
                      <th scope="col" className="text-right">Year</th>
                      <th scope="col">Source</th>
                      <th scope="col" className="text-right">3D</th>
                    </tr>
                  </thead>
                  <tbody className={loading ? 'opacity-55 transition-opacity' : 'transition-opacity'}>
                    {result.items.map((planet: Planet) => (
                      <tr key={`${planet.id}-${planet.name}`}>
                        <td>
                          <div className="font-display text-[15px] font-medium text-frost">{planet.name}</div>
                          <div className="mt-0.5 text-[11px] text-mist">{planetClass(planet.radius_earth).label}</div>
                        </td>
                        <td className="text-[13px] text-[#C4D0E6]">{planet.host ?? '—'}</td>
                        <td>
                          <span className="inline-flex border border-line bg-white/[0.025] px-2 py-1 font-mono text-[10px] uppercase tracking-[0.1em] text-mist">
                            {planet.method ?? 'Unknown'}
                          </span>
                        </td>
                        <td className="text-right font-mono text-[12px] text-frost/90">
                          {formatNumber(planet.period_days, periodDigits(planet.period_days))}
                          <span className="ml-1 text-[9px] text-mist">d</span>
                        </td>
                        <td className="text-right font-mono text-[12px] text-frost/90">
                          {formatNumber(planet.radius_earth, 2)}
                          <span className="ml-1 text-[9px] text-mist">R⊕</span>
                        </td>
                        <td className="text-right font-mono text-[12px] text-mist">
                          {planet.discovery_year ?? '—'}
                        </td>
                        <td>
                          <Badge tone={planet.source === 'nasa-exoplanet-archive' ? 'cyan' : 'amber'}>
                            {sourceLabel(planet.source)}
                          </Badge>
                        </td>
                        <td className="text-right">
                          <Link
                            to={`/observatory?planet=${encodeURIComponent(planet.name)}`}
                            className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-mist transition-colors hover:text-cyan"
                            aria-label={`View ${planet.name} in the 3D observatory`}
                          >
                            <Orbit className="h-3.5 w-3.5" aria-hidden="true" />
                            View
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile cards */}
              <div className={`divide-y divide-line md:hidden ${loading ? 'opacity-55' : ''}`}>
                {result.items.map((planet) => (
                  <article key={`${planet.id}-${planet.name}`} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-display text-base font-medium text-frost">{planet.name}</h3>
                        <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-mist">
                          Host // {planet.host ?? 'Unknown'}
                        </p>
                      </div>
                      <Badge tone={planet.source === 'nasa-exoplanet-archive' ? 'cyan' : 'amber'}>
                        {planet.source === 'nasa-exoplanet-archive' ? 'NASA archive' : 'Fallback'}
                      </Badge>
                    </div>
                    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-[12px]">
                      <div>
                        <dt className="hud-label mb-1">Method</dt>
                        <dd className="text-[#C4D0E6]">{planet.method ?? 'Unknown'}</dd>
                      </div>
                      <div>
                        <dt className="hud-label mb-1">Year</dt>
                        <dd className="font-mono text-frost/90">{planet.discovery_year ?? '—'}</dd>
                      </div>
                      <div>
                        <dt className="hud-label mb-1">Orbital period</dt>
                        <dd className="font-mono text-frost/90">
                          {formatNumber(planet.period_days, periodDigits(planet.period_days))} d
                        </dd>
                      </div>
                      <div>
                        <dt className="hud-label mb-1">Planet radius</dt>
                        <dd className="font-mono text-frost/90">{formatNumber(planet.radius_earth, 2)} R⊕</dd>
                      </div>
                    </dl>
                    <Link
                      to={`/observatory?planet=${encodeURIComponent(planet.name)}`}
                      className="mt-4 inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-cyan"
                    >
                      <Orbit className="h-3.5 w-3.5" aria-hidden="true" /> View in 3D observatory
                      <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  </article>
                ))}
              </div>

              <div className="flex flex-col items-center justify-between gap-4 border-t border-line px-4 py-4 sm:flex-row sm:px-6">
                <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-mist">
                  Page {page + 1} of {totalPages} · {PAGE_SIZE} rows per page
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => goToPage(Math.max(0, page - 1))}
                    disabled={page === 0 || loading}
                    className="btn-secondary px-3.5 py-2 text-[10px]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> Previous
                  </button>
                  <button
                    type="button"
                    onClick={() => goToPage(Math.min(totalPages - 1, page + 1))}
                    disabled={page >= totalPages - 1 || loading}
                    className="btn-secondary px-3.5 py-2 text-[10px]"
                  >
                    Next <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </>
          ) : null}
        </Panel>
      </div>

      <p className="mt-6 text-[11px] leading-relaxed text-mist/70">
        Data source: NASA Exoplanet Archive, Planetary Systems Composite Parameters table
        (PSCompPars), queried live through the TAP service and cached briefly in memory. Missing
        values appear as “—”. Archive tables update over time; numbers shown here are not a
        substitute for a citation-grade download.
      </p>
    </div>
  );
}
