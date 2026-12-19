import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Binary,
  BrainCircuit,
  Database,
  GitBranch,
  Network,
  Sigma,
  Sparkles,
} from 'lucide-react';
import PlotlyChart from '../charts/PlotlyChart';
import Panel from '../ui/Panel';
import Badge from '../ui/Badge';
import LoadingState from '../ui/LoadingState';
import ErrorState from '../ui/ErrorState';
import { api, getErrorMessage } from '../../lib/api';
import { formatInteger, formatNumber, formatPercent } from '../../lib/format';
import type {
  DatasetMetadata,
  GraphResponse,
  MLMetricsReport,
  ModelStatus,
  PredictionResult,
  TrainingEpoch,
  TrainingProgress,
} from '../../types';

const AXIS = {
  gridcolor: 'rgba(128,158,214,0.10)',
  zerolinecolor: 'rgba(128,158,214,0.18)',
  linecolor: 'rgba(128,158,214,0.25)',
  tickfont: { family: 'JetBrains Mono, monospace', size: 9, color: '#8D9DBE' },
  titlefont: { family: 'JetBrains Mono, monospace', size: 10, color: '#8D9DBE' },
};

function baseLayout(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor: 'rgba(0,0,0,0)',
    font: { family: 'JetBrains Mono, monospace', size: 10, color: '#9FB0CF' },
    margin: { l: 52, r: 18, t: 18, b: 42 },
    showlegend: true,
    legend: { orientation: 'h', x: 0, y: 1.14, font: { size: 9, color: '#8D9DBE' }, bgcolor: 'rgba(0,0,0,0)' },
    xaxis: { ...AXIS },
    yaxis: { ...AXIS, gridcolor: 'rgba(128,158,214,0.10)' },
    hoverlabel: { bgcolor: '#0A0F1F', bordercolor: 'rgba(53,223,255,0.4)', font: { family: 'JetBrains Mono, monospace', size: 10, color: '#EAF2FF' } },
    ...extra,
  };
}

const PLOT_CONFIG = { displayModeBar: false, responsive: true, scrollZoom: false };

function StatCard({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="border border-line bg-[#060a16]/65 px-4 py-3">
      <div className="hud-label mb-1.5">{label}</div>
      <div className={`font-display text-xl font-medium tracking-tight ${accent ? 'text-cyan' : 'text-frost'}`}>{value}</div>
    </div>
  );
}

function MathCard({
  title,
  formula,
  children,
  index,
}: {
  title: string;
  formula: string;
  children: React.ReactNode;
  index: string;
}) {
  return (
    <div className="border border-line bg-[#060a16]/55 p-4 sm:p-5">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="font-display text-base font-medium text-frost">{title}</h3>
        <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-violet-soft">{index}</span>
      </div>
      <pre className="mb-3 overflow-x-auto border border-violet/20 bg-[#04070f] px-3 py-2.5 font-mono text-[11px] leading-relaxed text-cyan-soft/95">
{formula}
      </pre>
      <p className="text-[12px] leading-relaxed text-mist">{children}</p>
    </div>
  );
}

export default function ResearchDashboard({
  prediction,
  model,
}: {
  prediction: PredictionResult | null;
  model: ModelStatus | null;
}) {
  const [metrics, setMetrics] = useState<MLMetricsReport | null>(null);
  const [progress, setProgress] = useState<TrainingProgress | null>(null);
  const [dataset, setDataset] = useState<DatasetMetadata | null>(null);
  const [graph, setGraph] = useState<GraphResponse | null>(null);
  const [graphError, setGraphError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadCore = useCallback(async () => {
    setError(null);
    try {
      const [metricsResponse, progressResponse, datasetResponse] = await Promise.all([
        api.getMlMetrics(),
        api.getMlTrainingProgress(),
        api.getMlDataset(),
      ]);
      setMetrics(metricsResponse);
      setProgress(progressResponse);
      setDataset(datasetResponse);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
    try {
      setGraph(await api.getMlGraph(5));
      setGraphError(null);
    } catch (err) {
      setGraphError(getErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    void loadCore();
  }, [loadCore]);

  // Live epoch tracking while a training run is active.
  useEffect(() => {
    if (progress?.status !== 'training') return;
    const timer = window.setInterval(async () => {
      try {
        const next = await api.getMlTrainingProgress();
        setProgress(next);
        if (next.status !== 'training') {
          const refreshed = await api.getMlMetrics();
          setMetrics(refreshed);
        }
      } catch {
        // Keep the last known progress; the next poll tries again.
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [progress?.status]);

  const epochs: TrainingEpoch[] = useMemo(() => {
    const live = progress?.progress?.history;
    if (Array.isArray(live) && live.length > 0) return live;
    const history = progress?.training?.history;
    if (!history) return [];
    const length = Math.max(0, ...Object.values(history).map((values) => (values ? values.length : 0)));
    const rows: TrainingEpoch[] = [];
    for (let i = 0; i < length; i += 1) {
      const row: TrainingEpoch = {
        epoch: i + 1,
        loss: history.loss?.[i] ?? undefined,
        accuracy: history.accuracy?.[i] ?? undefined,
        val_loss: history.val_loss?.[i] ?? undefined,
        val_accuracy: history.val_accuracy?.[i] ?? undefined,
        roc_auc: history.roc_auc?.[i] ?? undefined,
        val_roc_auc: history.val_roc_auc?.[i] ?? undefined,
      };
      rows.push(row);
    }
    return rows;
  }, [progress]);

  const trainingData = useMemo<Record<string, unknown>[]>(() => {
    const x = epochs.map((entry) => entry.epoch);
    return [
      { x, y: epochs.map((e) => e.loss ?? null), type: 'scatter', mode: 'lines+markers', name: 'train loss', line: { color: '#35DFFF', width: 2 }, marker: { size: 4 } },
      { x, y: epochs.map((e) => e.val_loss ?? null), type: 'scatter', mode: 'lines+markers', name: 'val loss', line: { color: '#795BFF', width: 2 }, marker: { size: 4 } },
    ];
  }, [epochs]);

  const accuracyData = useMemo<Record<string, unknown>[]>(() => {
    const x = epochs.map((entry) => entry.epoch);
    return [
      { x, y: epochs.map((e) => e.accuracy ?? null), type: 'scatter', mode: 'lines+markers', name: 'train accuracy', line: { color: '#35DFFF', width: 2 }, marker: { size: 4 } },
      { x, y: epochs.map((e) => e.val_accuracy ?? null), type: 'scatter', mode: 'lines+markers', name: 'val accuracy', line: { color: '#795BFF', width: 2 }, marker: { size: 4 } },
      { x, y: epochs.map((e) => e.val_roc_auc ?? null), type: 'scatter', mode: 'lines', name: 'val ROC-AUC', line: { color: '#F5C26B', width: 1.5, dash: 'dot' } },
    ];
  }, [epochs]);

  const test = metrics?.available ? metrics.test_metrics : undefined;

  const rocData = useMemo<Record<string, unknown>[]>(() => {
    const roc = test?.roc;
    if (!roc) return [];
    return [
      { x: roc.fpr, y: roc.tpr, type: 'scatter', mode: 'lines', name: `ROC (AUC ${formatNumber(test?.roc_auc ?? 0, 3)})`, line: { color: '#35DFFF', width: 2 }, fill: 'tozeroy', fillcolor: 'rgba(53,223,255,0.07)' },
      { x: [0, 1], y: [0, 1], type: 'scatter', mode: 'lines', name: 'chance', line: { color: '#8D9DBE', width: 1, dash: 'dash' } },
    ];
  }, [test]);

  const prData = useMemo<Record<string, unknown>[]>(() => {
    const pr = test?.pr;
    if (!pr) return [];
    return [
      { x: pr.recall, y: pr.precision, type: 'scatter', mode: 'lines', name: `PR (AP ${formatNumber(test?.pr_auc ?? 0, 3)})`, line: { color: '#9D88FF', width: 2 }, fill: 'tozeroy', fillcolor: 'rgba(121,91,255,0.08)' },
    ];
  }, [test]);

  const confusionData = useMemo<Record<string, unknown>[]>(() => {
    const matrix = test?.confusion_matrix ?? [
      [0, 0],
      [0, 0],
    ];
    return [
      {
        z: matrix,
        x: ['Pred FP', 'Pred candidate'],
        y: ['True FP', 'True candidate'],
        type: 'heatmap',
        colorscale: [
          [0, 'rgba(10,14,30,0.9)'],
          [0.5, 'rgba(121,91,255,0.55)'],
          [1, 'rgba(53,223,255,0.85)'],
        ],
        text: matrix.map((row) => row.map((v) => formatInteger(v))),
        texttemplate: '%{text}',
        showscale: false,
        hovertemplate: '%{y} → %{x}: %{z}<extra></extra>',
      },
    ];
  }, [test]);

  const calibrationData = useMemo<Record<string, unknown>[]>(() => {
    const bins = test?.calibration?.bins ?? [];
    if (bins.length === 0) return [];
    return [
      { x: bins.map((b) => b.mean_predicted), y: bins.map((b) => b.fraction_positive), type: 'scatter', mode: 'lines+markers', name: 'reliability', line: { color: '#35DFFF', width: 2 }, marker: { size: 5 } },
      { x: [0, 1], y: [0, 1], type: 'scatter', mode: 'lines', name: 'perfect', line: { color: '#8D9DBE', width: 1, dash: 'dash' } },
    ];
  }, [test]);

  const sweepData = useMemo<Record<string, unknown>[]>(() => {
    const sweep = test?.threshold_sweep ?? [];
    if (sweep.length === 0) return [];
    const x = sweep.map((row) => row.threshold);
    return [
      { x, y: sweep.map((r) => r.precision), type: 'scatter', mode: 'lines', name: 'precision', line: { color: '#35DFFF', width: 1.6 } },
      { x, y: sweep.map((r) => r.recall), type: 'scatter', mode: 'lines', name: 'recall', line: { color: '#9D88FF', width: 1.6 } },
      { x, y: sweep.map((r) => r.f1), type: 'scatter', mode: 'lines', name: 'F1', line: { color: '#F5C26B', width: 2 } },
      { x: [metrics?.decision?.threshold_used ?? 0.5, metrics?.decision?.threshold_used ?? 0.5], y: [0, 1], type: 'scatter', mode: 'lines', name: 'chosen', line: { color: '#EAF2FF', width: 1, dash: 'dot' } },
    ];
  }, [test, metrics]);

  const importanceData = useMemo<Record<string, unknown>[]>(() => {
    const items = [...(metrics?.feature_importance ?? [])].slice(0, 12).reverse();
    if (items.length === 0) return [];
    return [
      {
        x: items.map((item) => item.importance_mean),
        y: items.map((item) => item.label),
        error_x: { type: 'data', array: items.map((item) => item.importance_std), color: 'rgba(141,157,190,0.6)' },
        type: 'bar',
        orientation: 'h',
        marker: { color: items.map((item) => (item.importance_mean > 0 ? 'rgba(53,223,255,0.72)' : 'rgba(141,157,190,0.35)')) },
        hovertemplate: '%{y}: Δ score %{x:.4f}<extra></extra>',
        showlegend: false,
      },
    ];
  }, [metrics]);

  const explanation = prediction?.explanation ?? null;
  const attributionData = useMemo<Record<string, unknown>[]>(() => {
    if (!explanation) return [];
    const x = explanation.integrated_gradients_curve.map((_, i) => i);
    return [
      { x, y: explanation.integrated_gradients_signed, type: 'scatter', mode: 'lines', name: 'Integrated Gradients (signed)', line: { color: '#35DFFF', width: 1.6 }, fill: 'tozeroy', fillcolor: 'rgba(53,223,255,0.10)' },
      { x, y: explanation.saliency_curve, type: 'scatter', mode: 'lines', name: 'Gradient saliency', line: { color: '#9D88FF', width: 1.2 }, yaxis: 'y2' },
    ];
  }, [explanation]);

  const attributionLayout = useMemo(
    () =>
      baseLayout({
        xaxis: { ...AXIS, title: { text: 'Folded phase bin (0–511)' }, range: [0, 511] },
        yaxis: { ...AXIS, title: { text: 'IG contribution' } },
        yaxis2: { ...AXIS, overlaying: 'y', side: 'right', showgrid: false, title: { text: 'saliency (norm.)' } },
        legend: { orientation: 'h', x: 0, y: 1.16, font: { size: 9, color: '#8D9DBE' }, bgcolor: 'rgba(0,0,0,0)' },
      }),
    [],
  );

  const graphData = useMemo<Record<string, unknown>[]>(() => {
    if (!graph) return [];
    const byId = new Map(graph.nodes.map((node) => [node.id, node]));
    const edgeX: (number | null)[] = [];
    const edgeY: (number | null)[] = [];
    for (const edge of graph.edges) {
      const a = byId.get(edge.source);
      const b = byId.get(edge.target);
      if (!a || !b) continue;
      edgeX.push(a.x, b.x, null);
      edgeY.push(a.y, b.y, null);
    }
    const communityValues = graph.nodes.map((node) => node.community);
    const maxCommunity = Math.max(0, ...communityValues);
    const colorscale = [
      [0, '#35DFFF'],
      [0.33, '#795BFF'],
      [0.66, '#F5C26B'],
      [1, '#7DFFB2'],
    ];
    const nodeTrace = (label: number, name: string, symbol: string) => {
      const subset = graph.nodes.filter((node) => node.label === label);
      return {
        x: subset.map((n) => n.x),
        y: subset.map((n) => n.y),
        mode: 'markers',
        type: 'scatter',
        name,
        text: subset.map((n) => n.kepler_name || n.kepoi_name || n.id),
        customdata: subset.map((n) => [
          n.period_days !== null ? formatNumber(n.period_days, 3) : '—',
          n.depth_ppm !== null ? formatNumber(n.depth_ppm, 0) : '—',
          n.community,
          n.bls_snr !== null ? formatNumber(n.bls_snr, 1) : '—',
        ]),
        hovertemplate:
          '<b>%{text}</b><br>BLS period %{customdata[0]} d · depth %{customdata[1]} ppm<br>community %{customdata[2]} · BLS S/N %{customdata[3]}<extra></extra>',
        marker: {
          size: 8,
          symbol,
          color: subset.map((n) => n.community),
          colorscale,
          cmin: 0,
          cmax: Math.max(1, maxCommunity),
          line: { color: 'rgba(5,7,17,0.9)', width: 1 },
        },
      };
    };
    return [
      { x: edgeX, y: edgeY, mode: 'lines', type: 'scatter', line: { color: 'rgba(141,157,190,0.20)', width: 1 }, hoverinfo: 'skip', showlegend: false },
      nodeTrace(1, 'Confirmed planet', 'diamond'),
      nodeTrace(0, 'False positive', 'circle'),
    ];
  }, [graph]);

  const graphLayout = useMemo(
    () =>
      baseLayout({
        xaxis: { ...AXIS, visible: false },
        yaxis: { ...AXIS, visible: false },
        margin: { l: 12, r: 12, t: 12, b: 12 },
        legend: { orientation: 'h', x: 0, y: 1.05, font: { size: 9, color: '#8D9DBE' }, bgcolor: 'rgba(0,0,0,0)' },
      }),
    [],
  );

  const latestProgress = epochs.length > 0 ? epochs[epochs.length - 1] : null;
  const isTraining = progress?.status === 'training';

  return (
    <div className="mt-10 space-y-5" id="research">
      <div className="divider-glow" />
      <div className="flex flex-col gap-3 pt-2 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="hud-label mb-2">Module C.2 // Research console</div>
          <h2 className="font-display text-2xl font-medium tracking-tight text-frost sm:text-[1.9rem]">
            Model research &amp; evaluation dashboard
          </h2>
          <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-mist">
            Every number on this page is read from files written by the training pipeline.{' '}
            {model?.trained
              ? `Live artifact: ${model.name} v${model.model_version ?? '2.0.0'}.`
              : 'No trained artifact is loaded, so training and evaluation panels explain what is missing.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone={model?.trained ? 'cyan' : 'amber'} dot>
            {model?.trained ? 'Trained model loaded' : 'Demo mode'}
          </Badge>
          {isTraining && (
            <Badge tone="violet" dot pulse>
              Training · epoch {latestProgress?.epoch ?? 0}
            </Badge>
          )}
          {metrics?.available && <Badge tone="muted">Target-grouped test split</Badge>}
        </div>
      </div>

      {loading ? (
        <Panel>
          <LoadingState label="Loading training history, metrics and dataset metadata" rows={6} />
        </Panel>
      ) : error && !metrics ? (
        <Panel>
          <ErrorState title="Research data unavailable" message={error} onRetry={() => void loadCore()} />
        </Panel>
      ) : (
        <>
          {/* Training progress */}
          <div className="grid gap-5 xl:grid-cols-12">
            <Panel
              className="xl:col-span-7"
              kicker="Training progress // live epoch tracking"
              title="Loss and accuracy by epoch"
              actions={
                <Badge tone={isTraining ? 'violet' : metrics?.available ? 'cyan' : 'amber'} dot pulse={isTraining}>
                  {isTraining
                    ? `Epoch ${latestProgress?.epoch ?? 0} / ${progress?.progress?.total_epochs ?? '—'}`
                    : metrics?.available
                      ? `${progress?.training?.epochs_run ?? epochs.length} epochs`
                      : 'Not trained yet'}
                </Badge>
              }
            >
              {epochs.length === 0 ? (
                <div className="flex items-start gap-3 border border-line bg-[#060a16]/50 px-4 py-4 text-[13px] leading-relaxed text-mist">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-200" aria-hidden="true" />
                  <div>
                    <p>No training history is available yet.</p>
                    <pre className="mt-3 overflow-x-auto border border-line bg-[#04070f] px-3 py-2.5 font-mono text-[10px] leading-relaxed text-cyan-soft/90">
{`cd backend
python -m app.ml.dataset --per-class 35 --quarters 3
python -m app.ml.train --data data/processed/dataset.npz --epochs 30`}
                    </pre>
                  </div>
                </div>
              ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                  <div>
                    <div className="hud-label mb-2">Binary cross-entropy loss</div>
                    <PlotlyChart
                      data={trainingData}
                      layout={baseLayout({
                        yaxis: { ...AXIS, title: { text: 'loss' } },
                        xaxis: { ...AXIS, title: { text: 'epoch' } },
                      })}
                      config={PLOT_CONFIG}
                      className="h-[240px]"
                      ariaLabel="Training and validation loss by epoch"
                    />
                  </div>
                  <div>
                    <div className="hud-label mb-2">Accuracy and validation ROC-AUC</div>
                    <PlotlyChart
                      data={accuracyData}
                      layout={baseLayout({
                        yaxis: { ...AXIS, title: { text: 'score' }, range: [0, 1.02] },
                        xaxis: { ...AXIS, title: { text: 'epoch' } },
                      })}
                      config={PLOT_CONFIG}
                      className="h-[240px]"
                      ariaLabel="Training and validation accuracy by epoch"
                    />
                  </div>
                </div>
              )}
              {epochs.length > 0 && (
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <StatCard label="Epochs run" value={formatInteger(epochs.length)} />
                  <StatCard label="Best epoch" value={progress?.training?.best_epoch ? String(progress.training.best_epoch) : '—'} />
                  <StatCard label="Final train loss" value={latestProgress?.loss !== undefined ? formatNumber(latestProgress.loss, 4) : '—'} />
                  <StatCard label="Final val loss" value={latestProgress?.val_loss !== undefined ? formatNumber(latestProgress.val_loss, 4) : '—'} accent />
                </div>
              )}
            </Panel>

            <Panel className="xl:col-span-5" kicker="Model metadata // artifact" title="Network, data and decision rule" accent="violet">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-4 border-b border-line/60 pb-3">
                  <span className="hud-label pt-0.5">Architecture</span>
                  <span className="text-right font-mono text-[10px] leading-relaxed text-mist">
                    Hybrid 1D CNN + feature MLP · {model?.feature_shape?.[0] ?? 20} features
                  </span>
                </div>
                <div className="flex items-start justify-between gap-4 border-b border-line/60 pb-3">
                  <span className="hud-label pt-0.5">Inputs</span>
                  <span className="text-right font-mono text-[10px] leading-relaxed text-mist">
                    phase-folded curve {model?.input_shape?.join(' × ') ?? '512 × 1'} + feature vector
                  </span>
                </div>
                <div className="flex items-start justify-between gap-4 border-b border-line/60 pb-3">
                  <span className="hud-label pt-0.5">Threshold</span>
                  <span className="text-right font-mono text-[10px] leading-relaxed text-mist">
                    {metrics?.decision
                      ? `${formatNumber(metrics.decision.threshold_used, 2)} (${metrics.decision.chosen_on})`
                      : formatNumber(model?.threshold ?? 0.5, 2)}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-4 border-b border-line/60 pb-3">
                  <span className="hud-label pt-0.5">Calibration</span>
                  <span className="text-right font-mono text-[10px] leading-relaxed text-mist">
                    {metrics?.decision
                      ? `temperature T = ${formatNumber(metrics.decision.temperature, 3)}`
                      : 'temperature scaling on validation'}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-4 border-b border-line/60 pb-3">
                  <span className="hud-label pt-0.5">Dataset</span>
                  <span className="text-right font-mono text-[10px] leading-relaxed text-mist">
                    {dataset?.available && dataset.summary
                      ? `${formatInteger(dataset.summary.n_targets)} Kepler targets · ${formatInteger(dataset.summary.n_curve_samples)} samples`
                      : 'No processed dataset metadata'}
                  </span>
                </div>
                {dataset?.available && dataset.summary && (
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <div className="border border-cyan/20 bg-cyan/[0.04] px-3 py-2.5">
                      <div className="hud-label mb-1">Confirmed</div>
                      <div className="font-mono text-base text-frost">{formatInteger(dataset.summary.class_counts.planet_candidate)}</div>
                    </div>
                    <div className="border border-violet/25 bg-violet/[0.06] px-3 py-2.5">
                      <div className="hud-label mb-1">False pos.</div>
                      <div className="font-mono text-base text-frost">{formatInteger(dataset.summary.class_counts.false_positive)}</div>
                    </div>
                    <div className="border border-line bg-[#060a16]/60 px-3 py-2.5">
                      <div className="hud-label mb-1">Skipped</div>
                      <div className="font-mono text-base text-frost">{formatInteger(dataset.summary.n_skipped)}</div>
                    </div>
                  </div>
                )}
                {dataset?.available && dataset.splits && (
                  <p className="border-t border-line/60 pt-3 text-[11.5px] leading-relaxed text-mist">
                    Target-level splits: {dataset.splits.n_train_targets} train / {dataset.splits.n_validation_targets} validation /{' '}
                    {dataset.splits.n_test_targets} test stars. Grouped by {dataset.splits.grouped_by}; no star appears in two splits.
                  </p>
                )}
                {dataset?.available && dataset.label_mapping && (
                  <p className="text-[11.5px] leading-relaxed text-mist/85">
                    Label mapping:{' '}
                    {Object.entries(dataset.label_mapping)
                      .map(([key, value]) => `${key} → ${String(value)}`)
                      .join(' · ')}
                  </p>
                )}
                {dataset?.selection && <p className="text-[11px] leading-relaxed text-mist/75">{dataset.selection}</p>}
              </div>
            </Panel>
          </div>

          {/* Evaluation */}
          <Panel
            kicker="Mathematical evaluation // held-out test split"
            title="Evaluation report"
            actions={
              metrics?.available ? (
                <Badge tone="cyan" dot>
                  {metrics.model_name} v{metrics.model_version}
                </Badge>
              ) : (
                <Badge tone="amber" dot>
                  No report
                </Badge>
              )
            }
          >
            {!metrics?.available || !test ? (
              <div className="flex items-start gap-3 border border-amber-300/25 bg-amber-300/[0.045] px-4 py-3.5 text-[13px] leading-relaxed text-amber-50/85">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-200" aria-hidden="true" />
                <p>{metrics?.notice ?? 'No evaluation report exists yet. Train the model to generate one.'}</p>
              </div>
            ) : (
              <>
                <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <StatCard label="Test accuracy" value={formatPercent(test.accuracy, 1)} accent />
                  <StatCard label="Precision" value={formatPercent(test.precision, 1)} />
                  <StatCard label="Recall" value={formatPercent(test.recall, 1)} />
                  <StatCard label="F1-score" value={formatPercent(test.f1, 1)} />
                  <StatCard label="ROC-AUC" value={test.roc_auc !== null ? formatNumber(test.roc_auc, 3) : '—'} />
                  <StatCard label="PR-AUC" value={test.pr_auc !== null && test.pr_auc !== undefined ? formatNumber(test.pr_auc, 3) : '—'} />
                </div>

                <div className="grid gap-4 lg:grid-cols-12">
                  <div className="border border-line bg-[#060a16]/40 p-4 lg:col-span-4">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="hud-label">ROC curve</span>
                      <span className="font-mono text-[9px] text-mist/70">FPR → TPR</span>
                    </div>
                    <PlotlyChart
                      data={rocData}
                      layout={baseLayout({
                        xaxis: { ...AXIS, range: [0, 1], title: { text: 'false positive rate' } },
                        yaxis: { ...AXIS, range: [0, 1.02], title: { text: 'true positive rate' } },
                      })}
                      config={PLOT_CONFIG}
                      className="h-[250px]"
                      ariaLabel="ROC curve on the held-out test split"
                    />
                  </div>
                  <div className="border border-line bg-[#060a16]/40 p-4 lg:col-span-4">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="hud-label">Precision–recall curve</span>
                      <span className="font-mono text-[9px] text-mist/70">recall → precision</span>
                    </div>
                    <PlotlyChart
                      data={prData}
                      layout={baseLayout({
                        xaxis: { ...AXIS, range: [0, 1], title: { text: 'recall' } },
                        yaxis: { ...AXIS, range: [0, 1.02], title: { text: 'precision' } },
                      })}
                      config={PLOT_CONFIG}
                      className="h-[250px]"
                      ariaLabel="Precision recall curve on the held-out test split"
                    />
                  </div>
                  <div className="border border-line bg-[#060a16]/40 p-4 lg:col-span-4">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="hud-label">Confusion matrix</span>
                      <span className="font-mono text-[9px] text-mist/70">n = {formatInteger(test.n ?? 0)}</span>
                    </div>
                    <PlotlyChart
                      data={confusionData}
                      layout={baseLayout({
                        margin: { l: 92, r: 14, t: 12, b: 38 },
                        showlegend: false,
                        xaxis: { ...AXIS, side: 'bottom' },
                        yaxis: { ...AXIS, autorange: 'reversed' },
                      })}
                      config={PLOT_CONFIG}
                      className="h-[250px]"
                      ariaLabel="Confusion matrix on the held-out test split"
                    />
                  </div>
                </div>

                <div className="mt-4 grid gap-4 lg:grid-cols-3">
                  <div className="border border-line bg-[#060a16]/40 p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="hud-label">Calibration</span>
                      <span className="font-mono text-[9px] text-mist/70">
                        ECE {test.calibration.ece !== null ? formatNumber(test.calibration.ece, 4) : '—'} · Brier{' '}
                        {test.calibration.brier !== null ? formatNumber(test.calibration.brier, 4) : '—'}
                      </span>
                    </div>
                    {calibrationData.length > 0 ? (
                      <PlotlyChart
                        data={calibrationData}
                        layout={baseLayout({
                          xaxis: { ...AXIS, range: [0, 1], title: { text: 'predicted probability' } },
                          yaxis: { ...AXIS, range: [0, 1.02], title: { text: 'observed fraction' } },
                          showlegend: false,
                        })}
                        config={PLOT_CONFIG}
                        className="h-[220px]"
                        ariaLabel="Calibration reliability diagram"
                      />
                    ) : (
                      <p className="py-8 text-center text-[12px] text-mist">Too few test samples per class for calibration bins.</p>
                    )}
                  </div>
                  <div className="border border-line bg-[#060a16]/40 p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="hud-label">Threshold sweep</span>
                      <span className="font-mono text-[9px] text-mist/70">chosen on validation F1</span>
                    </div>
                    <PlotlyChart
                      data={sweepData}
                      layout={baseLayout({
                        xaxis: { ...AXIS, range: [0, 1], title: { text: 'threshold' } },
                        yaxis: { ...AXIS, range: [0, 1.02] },
                      })}
                      config={PLOT_CONFIG}
                      className="h-[220px]"
                      ariaLabel="Precision, recall and F1 against decision threshold"
                    />
                  </div>
                  <div className="border border-line bg-[#060a16]/40 p-4">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="hud-label">Error analysis</span>
                      <span className="font-mono text-[9px] text-mist/70">
                        FP {test.error_analysis.n_false_positives} · FN {test.error_analysis.n_false_negatives}
                      </span>
                    </div>
                    <div className="space-y-2 text-[11.5px] leading-relaxed text-mist">
                      {test.error_analysis.false_positives.slice(0, 3).map((item) => (
                        <div key={`fp-${item.target_id}`} className="flex items-center justify-between gap-3 border-b border-line/50 pb-1.5">
                          <span className="font-mono text-[10px] text-violet-soft">FP {item.target_id}</span>
                          <span className="font-mono text-[10px] text-frost">P = {formatNumber(item.probability, 3)}</span>
                        </div>
                      ))}
                      {test.error_analysis.false_negatives.slice(0, 3).map((item) => (
                        <div key={`fn-${item.target_id}`} className="flex items-center justify-between gap-3 border-b border-line/50 pb-1.5">
                          <span className="font-mono text-[10px] text-cyan-soft">FN {item.target_id}</span>
                          <span className="font-mono text-[10px] text-frost">P = {formatNumber(item.probability, 3)}</span>
                        </div>
                      ))}
                      {test.error_analysis.n_false_positives === 0 && test.error_analysis.n_false_negatives === 0 && (
                        <p>No misclassified held-out targets at the chosen threshold.</p>
                      )}
                      <p className="pt-1 text-[10.5px] text-mist/70">
                        Split: {formatInteger(metrics.splits?.n_train ?? 0)} train / {formatInteger(metrics.splits?.n_validation ?? 0)} validation /{' '}
                        {formatInteger(metrics.splits?.n_test ?? 0)} test samples, grouped by target star. Training accuracy is never reported as test accuracy.
                      </p>
                    </div>
                  </div>
                </div>
              </>
            )}
          </Panel>

          {/* Feature importance + dataset + graph */}
          <div className="grid gap-5 xl:grid-cols-12">
            <Panel
              className="xl:col-span-6"
              kicker="Feature attribution // permutation importance"
              title="Engineered feature importance"
              accent="violet"
              actions={
                metrics?.feature_importance_meta && (
                  <Badge tone="muted">Δ {metrics.feature_importance_meta.metric} on test</Badge>
                )
              }
            >
              {importanceData.length > 0 ? (
                <>
                  <PlotlyChart
                    data={importanceData}
                    layout={baseLayout({
                      margin: { l: 150, r: 20, t: 10, b: 40 },
                      xaxis: { ...AXIS, title: { text: 'drop in test score when shuffled' } },
                      yaxis: { ...AXIS, automargin: true },
                      showlegend: false,
                    })}
                    config={PLOT_CONFIG}
                    className="h-[340px]"
                    ariaLabel="Permutation feature importance on the test split"
                  />
                  <p className="mt-2 text-[11px] leading-relaxed text-mist/70">
                    {metrics?.feature_importance_meta?.note}
                  </p>
                </>
              ) : (
                <p className="text-[13px] leading-relaxed text-mist">
                  Feature importance is computed on the held-out test split after training. It is not available until a trained model and evaluation report exist.
                </p>
              )}
            </Panel>

            <Panel
              className="xl:col-span-6"
              kicker="Graph theory research module // optional"
              title="Candidate similarity network"
              actions={
                graph ? (
                  <Badge tone="muted">{formatInteger(graph.summary.n_nodes)} nodes · {formatInteger(graph.summary.n_edges)} edges</Badge>
                ) : (
                  <Badge tone="amber">Not available</Badge>
                )
              }
            >
              {graph ? (
                <>
                  <PlotlyChart
                    data={graphData}
                    layout={graphLayout}
                    config={PLOT_CONFIG}
                    className="h-[300px]"
                    ariaLabel="Candidate relationship graph with communities"
                  />
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <StatCard label="Components" value={String(graph.summary.n_components)} />
                    <StatCard label="Communities" value={String(graph.summary.n_communities)} />
                    <StatCard label="Modularity Q" value={formatNumber(graph.summary.modularity, 3)} accent />
                    <StatCard label="k neighbours" value={String(graph.summary.k_neighbours)} />
                  </div>
                  <div className="mt-3 space-y-1.5">
                    {graph.communities.slice(0, 4).map((community) => (
                      <div key={community.community} className="flex flex-wrap items-center justify-between gap-2 border-b border-line/50 pb-1.5 font-mono text-[10px] text-mist">
                        <span className="text-cyan-soft">Community {community.community}</span>
                        <span>
                          {community.size} stars · {community.confirmed_planets} confirmed · {community.false_positives} false positive
                        </span>
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-[11px] leading-relaxed text-mist/75">
                    <span className="text-mist">Edge weight:</span> {graph.summary.edge_weight}. {graph.summary.caveat}
                  </p>
                  <p className="mt-1.5 text-[10.5px] leading-relaxed text-mist/60">
                    Algorithms: {graph.summary.algorithms.join(' · ')}.
                  </p>
                </>
              ) : (
                <div className="flex items-start gap-3 border border-line bg-[#060a16]/50 px-4 py-4 text-[13px] leading-relaxed text-mist">
                  <Network className="mt-0.5 h-4 w-4 shrink-0 text-mist" aria-hidden="true" />
                  <p>{graphError ?? 'The graph is built from the processed Kepler dataset.'}</p>
                </div>
              )}
            </Panel>
          </div>

          {/* Explainability */}
          <Panel
            kicker="Explainability // model attribution"
            title="Transit signal attribution"
            actions={
              <Badge tone={prediction?.demo === false ? 'cyan' : 'amber'} dot>
                {prediction?.demo === false
                  ? prediction.explanation
                    ? 'Live · Integrated Gradients'
                    : 'Live · explanation off'
                  : 'Demo mode · no model attribution'}
              </Badge>
            }
          >
            {prediction?.demo === false && explanation ? (
              <div className="grid gap-5 lg:grid-cols-12">
                <div className="lg:col-span-7">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="hud-label">Folded light curve attribution · {prediction.label}</span>
                    <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-mist/70">{explanation.method}</span>
                  </div>
                  <PlotlyChart
                    data={attributionData}
                    layout={attributionLayout}
                    config={PLOT_CONFIG}
                    className="h-[280px]"
                    ariaLabel="Integrated gradients and saliency over folded light curve phase"
                  />
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <StatCard label="Candidate probability" value={formatPercent(prediction.probability_candidate, 1)} accent />
                    <StatCard label="Threshold" value={formatNumber(prediction.threshold ?? 0.5, 2)} />
                    <StatCard label="Entropy" value={prediction.entropy !== null && prediction.entropy !== undefined ? formatNumber(prediction.entropy, 3) : '—'} />
                    <StatCard
                      label="Sensitivity σ"
                      value={prediction.uncertainty !== null && prediction.uncertainty !== undefined ? formatNumber(prediction.uncertainty, 4) : '—'}
                    />
                  </div>
                  {prediction.uncertainty_method && (
                    <p className="mt-3 text-[11px] leading-relaxed text-mist/70">{prediction.uncertainty_method}</p>
                  )}
                  {(prediction.out_of_range_features ?? []).length > 0 && (
                    <div className="mt-3 flex items-start gap-2 border border-amber-300/25 bg-amber-300/[0.045] px-3 py-2.5 text-[11.5px] leading-relaxed text-amber-50/85">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-200" aria-hidden="true" />
                      <span>
                        Outside the training range (|z| &gt; 4): {(prediction.out_of_range_features ?? []).join(', ')}. Treat this prediction with extra caution.
                      </span>
                    </div>
                  )}
                </div>
                <div className="lg:col-span-5">
                  <div className="mb-2 hud-label">Top feature attributions</div>
                  <div className="space-y-2">
                    {explanation.feature_attributions.slice(0, 9).map((item) => {
                      const positive = item.attribution >= 0;
                      return (
                        <div key={item.name} className="border border-line bg-[#060a16]/55 px-3 py-2">
                          <div className="flex items-center justify-between gap-3">
                            <span className="font-mono text-[10px] text-frost">{item.label}</span>
                            <span className={`font-mono text-[10px] ${positive ? 'text-cyan-soft' : 'text-violet-soft'}`}>
                              {positive ? '+' : ''}
                              {formatNumber(item.attribution, 4)}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1 w-full overflow-hidden bg-white/[0.05]">
                            <div
                              className={`h-full ${positive ? 'bg-cyan/70' : 'bg-violet/70'}`}
                              style={{ width: `${Math.min(100, item.attribution_normalized * 100)}%` }}
                            />
                          </div>
                          <div className="mt-1 font-mono text-[9px] text-mist/70">
                            value {formatNumber(item.value, 3)} {item.unit}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-3 text-[11px] leading-relaxed text-mist/70">{explanation.note}</p>
                </div>
              </div>
            ) : prediction?.demo === false ? (
              <p className="text-[13px] leading-relaxed text-mist">
                The latest live prediction did not request an explanation. Upload a CSV or run the sample again to compute Integrated Gradients and saliency.
              </p>
            ) : (
              <div className="flex items-start gap-3 border border-amber-300/25 bg-amber-300/[0.045] px-4 py-3.5 text-[13px] leading-relaxed text-amber-50/85">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-200" aria-hidden="true" />
                <p>
                  DEMO MODE: no trained model is loaded, so there is no model decision to attribute. Saliency maps and Integrated Gradients appear here only for live predictions from a trained artifact.
                </p>
              </div>
            )}
          </Panel>

          {/* Mathematics section */}
          <Panel
            kicker="Research notes // transparent methods"
            title="THE MATHEMATICS BEHIND THE DISCOVERY"
            accent="violet"
          >
            <p className="mb-5 max-w-4xl text-[13px] leading-relaxed text-mist">
              Each stage is a mathematical operation with a defined meaning. A high detection statistic is not a planet. The model estimates how closely a signal resembles labelled planets compared with labelled false positives.
            </p>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <MathCard index="01 / Signal" title="Phase folding &amp; convolution" formula={"phase(t) = ((t − t₀) mod P) − P/2\nC[j] = ReLU( Σₖ W[k] · x[j + k] + b )\nBN:  ŷ = γ · (y − μ_B) / √(σ_B² + ε) + β"}>
                The light curve is folded at the detected period P and binned into 512 phase bins. A 1D convolution slides a learned kernel over those bins. Each filter responds to local shapes such as a V-shaped dip, a flat-bottom transit or a secondary eclipse.
              </MathCard>
              <MathCard index="02 / BLS" title="Box Least Squares" formula={"δ, t₀ = argmax  S(P, d, t₀)\nS = δ̂ / σ̂_δ\nδ(p) = mean(f_out) − mean(f_in)"}>
                For every trial period P and duration d, a box model measures the mean flux drop δ̂ and its uncertainty σ̂_δ. BLS returns the strongest dip and its S/N. It does not know whether the cause is a planet, a binary star or noise.
              </MathCard>
              <MathCard index="03 / Physics" title="Transit depth and radius" formula={"δ ≈ (R_p / R_star)²\nT_dur ≈ P · R_star / (π · a)"}>
                If an opaque planet crosses a uniform stellar disc, the fractional drop is the area ratio of the planet to the star. The duration depends on the orbital geometry. Limb darkening, grazing orbits and blended stars make the inversion non-unique, which is one reason a model score cannot confirm a planet.
              </MathCard>
              <MathCard index="04 / Learning" title="Weighted cross-entropy" formula={"L = −(1/N) Σᵢ w_{yᵢ} [ yᵢ log p̂ᵢ + (1−yᵢ) log(1−p̂ᵢ) ]\nw_c = N / (2 · N_c)\np = σ(z)"}>
                The network outputs a logit z mapped by the sigmoid σ to a planet-candidate probability. Inverse class-frequency weights stop the larger class from dominating the loss. The gradient of L with respect to the weights is computed by backpropagation.
              </MathCard>
              <MathCard index="05 / Calibration" title="Threshold &amp; temperature" formula={"p_T = σ(z / T)\nT fitted by minimising validation log-loss\nt* = argmax_t F1_val(t)"}>
                A raw sigmoid output is optimised for ranking, not for honest probabilities. One temperature parameter T scales the logits. The decision threshold t* is chosen on the validation split only and is then applied unchanged to the held-out test split.
              </MathCard>
              <MathCard index="06 / Attribution" title="Integrated Gradients &amp; graphs" formula={"IG_k(x) = (x_k − x′_k) ∫₀¹ ∂F(x′ + α(x − x′)) / ∂x_k dα\nw_ij = (1 + cos(f̃_i, f̃_j)) / 2\nQ = Σ_c [ W_c / m − (d_c / 2m)² ]"}>
                Integrated Gradients averages the model gradient along a path from a neutral zero baseline to the input, giving credit to each light-curve bin and feature. The research graph links stars with similar engineered features; modularity Q measures community structure. Neither method establishes physical association or confirms a planet.
              </MathCard>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-mist/75">
              <span className="flex items-center gap-2"><Binary className="h-3.5 w-3.5 text-cyan" aria-hidden="true" /> Class weights for imbalance</span>
              <span className="flex items-center gap-2"><Sigma className="h-3.5 w-3.5 text-violet-soft" aria-hidden="true" /> Target-grouped splits</span>
              <span className="flex items-center gap-2"><Activity className="h-3.5 w-3.5 text-cyan" aria-hidden="true" /> Calibration and threshold analysis</span>
              <span className="flex items-center gap-2"><Database className="h-3.5 w-3.5 text-violet-soft" aria-hidden="true" /> Real Kepler data</span>
              <span className="flex items-center gap-2"><GitBranch className="h-3.5 w-3.5 text-mist" aria-hidden="true" /> Grouped by KIC star</span>
              <span className="flex items-center gap-2"><BrainCircuit className="h-3.5 w-3.5 text-cyan" aria-hidden="true" /> CNN + feature fusion</span>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
