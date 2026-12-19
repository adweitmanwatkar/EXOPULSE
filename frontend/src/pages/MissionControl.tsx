import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BrainCircuit,
  CheckCircle2,
  Clock3,
  Database,
  FlaskConical,
  Globe2,
  History,
  RefreshCw,
  Radar,
  Server,
  Telescope,
} from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import Panel from '../components/ui/Panel';
import Badge from '../components/ui/Badge';
import StatTile from '../components/ui/StatTile';
import LoadingState from '../components/ui/LoadingState';
import ErrorState from '../components/ui/ErrorState';
import EmptyState from '../components/ui/EmptyState';
import { api, getErrorMessage } from '../lib/api';
import {
  formatDateTime,
  formatInteger,
  formatNumber,
  formatPercent,
  formatPpm,
  formatUtcTime,
  sourceLabel,
} from '../lib/format';
import type { HistoryItem, Overview } from '../types';

function statusTone(status: string): 'cyan' | 'amber' | 'violet' | 'muted' {
  if (status === 'live' || status === 'available') return 'cyan';
  if (status === 'fallback' || status === 'not-connected') return 'amber';
  if (status === 'demo') return 'violet';
  return 'muted';
}

function statusLabel(status: string): string {
  switch (status) {
    case 'live':
      return 'Live';
    case 'available':
      return 'Available';
    case 'fallback':
      return 'Fallback';
    case 'not-connected':
      return 'Not connected';
    case 'demo':
      return 'Demo';
    default:
      return status;
  }
}

function MetricBar({ label, value }: { label: string; value: number | null | undefined }) {
  const safe = value === null || value === undefined ? null : Math.max(0, Math.min(1, value));
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.14em]">
        <span className="text-mist">{label}</span>
        <span className="text-frost">{safe === null ? '—' : formatPercent(safe, 1)}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden bg-white/[0.06]">
        <div
          className="h-full bg-gradient-to-r from-violet via-stellar to-cyan transition-[width] duration-700"
          style={{ width: `${(safe ?? 0) * 100}%` }}
        />
      </div>
    </div>
  );
}

export default function MissionControl() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const initialised = useRef(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [overviewResult, historyResult] = await Promise.all([
        api.getOverview(),
        api.getHistory(8),
      ]);
      setOverview(overviewResult);
      setHistory(historyResult.items);
      setHistoryTotal(historyResult.total);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (initialised.current) return;
    initialised.current = true;
    void load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const model = overview?.model;
  const archive = overview?.archive;
  const analysis = overview?.analysis;
  const liveMetrics = model?.trained ? model.metrics : null;
  const metrics = liveMetrics ?? model?.demo_metrics ?? null;
  const metricsIllustrative = !liveMetrics;

  const topMethods = archive?.top_methods ?? [];
  const topMethodMax = Math.max(1, ...topMethods.map((item) => item.count));

  const utcTime = now.toISOString().slice(11, 19);
  const utcDate = now.toISOString().slice(0, 10);

  if (loading && !overview) {
    return (
      <div className="page-wrap">
        <PageHeader
          module="Module E // Operations"
          title="Mission Control"
          description="Loading verified run counters, archive totals and model status."
        />
        <Panel>
          <LoadingState label="Syncing control room telemetry" rows={7} />
        </Panel>
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div className="page-wrap">
        <PageHeader
          module="Module E // Operations"
          title="Mission Control"
          description="One room for analysed observations, detected candidate signals, archive totals and the real model status."
        />
        <Panel>
          <ErrorState title="Control room link failed" message={error} onRetry={() => void load()} />
        </Panel>
      </div>
    );
  }

  if (!overview || !analysis || !archive || !model) return null;

  return (
    <div className="page-wrap">
      <PageHeader
        module="Module E // Operations"
        title="Mission Control"
        description="A live control room for the observatory. Every counter below is either read from the analysis history, queried from the NASA Exoplanet Archive, or clearly marked as an illustrative demo value."
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={archive.live ? 'cyan' : 'amber'} dot pulse={archive.live}>
              Archive: {archive.live ? 'live' : 'fallback'}
            </Badge>
            <Badge tone={model.trained ? 'cyan' : 'amber'} dot>
              Model: {model.trained ? 'live' : 'demo mode'}
            </Badge>
          </div>
        }
        actions={
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing}
            className="btn-secondary px-4 py-2.5 text-[10px]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            {refreshing ? 'Refreshing…' : 'Refresh telemetry'}
          </button>
        }
      />

      {error && (
        <div className="mb-5">
          <ErrorState
            title="Telemetry refresh failed"
            message={`${error} Values below are from the previous successful read.`}
            onRetry={() => void load(true)}
            compact
          />
        </div>
      )}

      {/* Control room strip */}
      <Panel padded={false} className="mb-5 overflow-hidden">
        <div className="grid lg:grid-cols-[1.05fr_1.2fr_1fr]">
          <div className="relative border-b border-line px-5 py-5 sm:px-6 lg:border-b-0 lg:border-r">
            <div className="hud-label mb-2">Mission clock // UTC</div>
            <div className="font-mono text-[2rem] font-medium leading-none tracking-tight text-frost sm:text-[2.4rem]">
              {utcTime}
              <span className="ml-2 text-[11px] uppercase tracking-[0.2em] text-cyan-soft/80">UTC</span>
            </div>
            <div className="mt-2.5 font-mono text-[10px] uppercase tracking-[0.18em] text-mist">
              {utcDate} · Observatory cycle
            </div>
          </div>

          <div className="grid grid-cols-1 gap-0 border-b border-line sm:grid-cols-3 lg:border-b-0 lg:border-r">
            <div className="border-b border-line px-4 py-4 sm:border-b-0 sm:border-r">
              <div className="hud-label mb-2">API link</div>
              <div className="flex items-center gap-2 text-[13px] text-frost">
                <CheckCircle2 className="h-4 w-4 text-cyan" aria-hidden="true" /> Online
              </div>
              <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-mist/65">FastAPI · v1</div>
            </div>
            <div className="border-b border-line px-4 py-4 sm:border-b-0 sm:border-r">
              <div className="hud-label mb-2">Archive link</div>
              <div className="flex items-center gap-2 text-[13px] text-frost">
                {archive.live ? (
                  <CheckCircle2 className="h-4 w-4 text-cyan" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-200" aria-hidden="true" />
                )}
                {archive.live ? 'NASA TAP live' : 'Curated fallback'}
              </div>
              <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-mist/65">Cached 10 min</div>
            </div>
            <div className="px-4 py-4">
              <div className="hud-label mb-2">AI engine</div>
              <div className="flex items-center gap-2 text-[13px] text-frost">
                {model.trained ? (
                  <CheckCircle2 className="h-4 w-4 text-cyan" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-200" aria-hidden="true" />
                )}
                {model.trained ? 'Live model' : 'Demo mode'}
              </div>
              <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-mist/65">Hybrid CNN · Keras</div>
            </div>
          </div>

          <div className="flex flex-col justify-center gap-3 px-5 py-5 sm:px-6">
            <div className="flex items-center justify-between gap-3">
              <span className="hud-label">Read at</span>
              <span className="font-mono text-[10px] text-mist">{formatUtcTime(overview.generated_at)}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/light-curve" className="btn-primary px-3.5 py-2 text-[10px]">
                Run analysis <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Link to="/detection" className="btn-secondary px-3.5 py-2 text-[10px]">
                AI engine
              </Link>
            </div>
          </div>
        </div>
      </Panel>

      {/* Primary counters */}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Observations analysed"
          value={formatInteger(analysis.total_observations)}
          unit="points"
          hint={`${formatInteger(analysis.total_runs)} analysis runs in local history · ${formatInteger(analysis.demo_runs)} demo`}
          icon={<Activity className="h-4 w-4" />}
          badge={<Badge tone="muted">Verified history</Badge>}
        />
        <StatTile
          label="Candidate signals detected"
          value={formatInteger(analysis.total_candidates)}
          unit="dips"
          hint="Grouped samples below the noise threshold by the classical dip finder"
          icon={<Radar className="h-4 w-4" />}
          tone="violet"
          badge={<Badge tone="violet">Unverified candidates</Badge>}
        />
        <StatTile
          label="Confirmed exoplanets"
          value={formatInteger(archive.total_planets)}
          unit="archive entries"
          hint={`All discovery methods · ${formatInteger(archive.total_methods)} methods indexed`}
          icon={<Globe2 className="h-4 w-4" />}
          badge={
            <Badge tone={archive.live ? 'cyan' : 'amber'} dot>
              {archive.live ? 'NASA archive live' : 'Fallback list'}
            </Badge>
          }
        />
        <StatTile
          label="Model accuracy"
          value={metrics ? formatPercent(metrics.accuracy, 1) : '—'}
          hint={
            metricsIllustrative
              ? 'No trained artifact loaded. This value is an illustrative placeholder.'
              : 'Measured on the held-out, target-grouped test split.'
          }
          icon={<BrainCircuit className="h-4 w-4" />}
          tone={metricsIllustrative ? 'violet' : 'cyan'}
          badge={
            <Badge tone={metricsIllustrative ? 'amber' : 'cyan'} dot>
              {metricsIllustrative ? 'Demo · illustrative' : 'Held-out evaluation'}
            </Badge>
          }
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-12">
        {/* Recent analyses */}
        <Panel
          className="xl:col-span-7"
          padded={false}
          kicker="Activity log // latest runs"
          title="Recent analysis history"
          actions={<Badge tone="muted">{formatInteger(historyTotal)} total runs</Badge>}
        >
          {history.length === 0 ? (
            <EmptyState
              icon={<History className="h-5 w-5" />}
              title="No analyses recorded yet"
              message="Open the Light Curve Lab and load the synthetic sample or upload a CSV. Each run appears here with its real observation and dip counts."
              action={
                <Link to="/light-curve" className="btn-primary px-4 py-2.5 text-[10px]">
                  Open Light Curve Lab <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table min-w-[760px]">
                <thead>
                  <tr>
                    <th scope="col">Time (local)</th>
                    <th scope="col">Light curve</th>
                    <th scope="col">Source</th>
                    <th scope="col" className="text-right">Observations</th>
                    <th scope="col" className="text-right">Dips</th>
                    <th scope="col" className="text-right">Deepest dip</th>
                    <th scope="col" className="text-right">Runtime</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((item) => (
                    <tr key={item.id}>
                      <td className="whitespace-nowrap font-mono text-[11px] text-mist">
                        {formatDateTime(item.created_at)}
                      </td>
                      <td>
                        <div className="max-w-[220px] truncate text-[13px] text-frost" title={item.name}>
                          {item.name}
                        </div>
                        <div className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-mist/65">
                          Run {item.id}
                        </div>
                      </td>
                      <td>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={item.is_demo ? 'violet' : 'muted'}>
                            {item.is_demo ? 'Demo' : sourceLabel(item.source)}
                          </Badge>
                        </div>
                      </td>
                      <td className="text-right font-mono text-[12px] text-frost/90">
                        {formatInteger(item.n_observations)}
                      </td>
                      <td className="text-right font-mono text-[12px] text-frost/90">
                        {formatInteger(item.n_candidates)}
                      </td>
                      <td className="text-right font-mono text-[12px] text-frost/90">
                        {item.deepest_depth_ppm !== null ? formatPpm(item.deepest_depth_ppm) : '—'}
                      </td>
                      <td className="text-right font-mono text-[11px] text-mist">
                        {item.duration_ms !== null ? `${formatNumber(item.duration_ms, 0)} ms` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3.5 text-[11px] text-mist sm:px-6">
            <span>Counts cover every analysis run in the local SQLite history, including labelled demo samples.</span>
            <Link to="/light-curve" className="btn-ghost">
              New analysis <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </Panel>

        {/* Dataset information */}
        <Panel
          className="xl:col-span-5"
          kicker="Data sources // lineage"
          title="Dataset information"
          accent="violet"
        >
          <ul className="space-y-3">
            {overview.datasets.map((dataset) => {
              const tone = statusTone(dataset.status);
              const Icon =
                dataset.key === 'nasa-exoplanet-archive'
                  ? Database
                  : dataset.key === 'mast-kepler'
                    ? Telescope
                    : dataset.key === 'synthetic-sample'
                      ? FlaskConical
                      : dataset.key === 'csv-upload'
                        ? Server
                        : BrainCircuit;
              return (
                <li key={dataset.key} className="border border-line bg-[#060a16]/55 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center border border-line bg-white/[0.025] text-mist">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div>
                        <div className="font-display text-[15px] font-medium text-frost">{dataset.name}</div>
                        <div className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-mist/70">
                          {dataset.kind}
                        </div>
                      </div>
                    </div>
                    <Badge tone={tone} dot>
                      {statusLabel(dataset.status)}
                    </Badge>
                  </div>
                  <p className="mt-3 text-[12.5px] leading-relaxed text-mist">{dataset.detail}</p>
                  {dataset.endpoint && (
                    <div className="mt-2.5 font-mono text-[9px] uppercase tracking-[0.12em] text-mist/55">
                      API {dataset.endpoint}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-12">
        {/* Model evaluation */}
        <Panel
          className="xl:col-span-6"
          kicker="Classification quality"
          title="Model evaluation"
          actions={
            <Badge tone={metricsIllustrative ? 'amber' : 'cyan'} dot>
              {metricsIllustrative ? 'Illustrative · demo only' : 'Held-out test split'}
            </Badge>
          }
        >
          {metrics ? (
            <>
              {metricsIllustrative && (
                <div className="mb-5 flex items-start gap-3 border border-amber-300/25 bg-amber-300/[0.045] px-4 py-3.5 text-[12.5px] leading-relaxed text-amber-50/85">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-200" aria-hidden="true" />
                  <p>
                    DEMO VALUES. No trained artifact is loaded, so these numbers are placeholders and
                    do not measure any model. Train the 1D CNN to replace them with held-out metrics.
                  </p>
                </div>
              )}
              <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
                <MetricBar label="Accuracy" value={metrics.accuracy} />
                <MetricBar label="ROC-AUC" value={metrics.roc_auc} />
                <MetricBar label="Precision" value={metrics.precision} />
                <MetricBar label="Recall" value={metrics.recall} />
                <MetricBar label="F1-score" value={metrics.f1} />
                <div className="flex items-end justify-between border-t border-line pt-3 text-[11px] text-mist">
                  <span>Test samples</span>
                  <span className="font-mono text-frost">
                    {liveMetrics?.n_test ? formatInteger(liveMetrics.n_test) : '20 + 20 per class (illustrative)'}
                  </span>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                <span className="text-[11px] leading-relaxed text-mist/75">
                  {metricsIllustrative
                    ? 'Live metrics appear after training with a target-grouped split.'
                    : 'Metrics come from the held-out test split, grouped by target star.'}
                </span>
                <Link to="/detection" className="btn-ghost">
                  Open AI engine <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </>
          ) : (
            <p className="text-sm text-mist">No model metrics are available.</p>
          )}
        </Panel>

        {/* Archive composition */}
        <Panel
          className="xl:col-span-6"
          kicker="Confirmed planet catalog"
          title="Discovery methods in the archive"
          accent="violet"
          actions={
            <Badge tone={archive.live ? 'cyan' : 'amber'} dot>
              {archive.live ? 'Live archive' : 'Fallback list'}
            </Badge>
          }
        >
          {topMethods.length > 0 ? (
            <div className="space-y-4">
              {topMethods.map((item) => (
                <div key={item.method}>
                  <div className="mb-1.5 flex items-center justify-between gap-3 font-mono text-[10px] uppercase tracking-[0.12em]">
                    <span className="truncate text-mist">{item.method}</span>
                    <span className="shrink-0 text-frost">{formatInteger(item.count)}</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden bg-white/[0.06]">
                    <div
                      className="h-full bg-gradient-to-r from-violet to-cyan"
                      style={{ width: `${Math.max(3, (item.count / topMethodMax) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-[11px] text-mist/75">
                <span>
                  Top {topMethods.length} methods of {formatInteger(archive.total_methods)} ·{' '}
                  {formatInteger(archive.total_planets)} archive entries
                </span>
                <Link to="/discovery" className="btn-ghost">
                  Discovery Center <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          ) : (
            <p className="text-sm text-mist">No method breakdown is available right now.</p>
          )}
        </Panel>
      </div>

      <div className="mt-6 flex items-start gap-2.5 text-[11px] leading-relaxed text-mist/70">
        <Clock3 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan/60" aria-hidden="true" />
        <p>
          Counter sources: observations and candidate signals come from the local analysis history
          (SQLite); confirmed exoplanets and discovery methods come from the NASA Exoplanet Archive
          PSCompPars table, or from the labelled curated fallback when the archive is unreachable.
          Model accuracy is a held-out test metric only when a trained artifact exists; otherwise it
          is explicitly marked as illustrative demo data.
        </p>
      </div>
    </div>
  );
}
