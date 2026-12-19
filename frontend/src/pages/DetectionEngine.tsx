import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  BrainCircuit,
  CheckCircle2,
  FileUp,
  GitBranch,
  Layers,
  RefreshCw,
  ShieldAlert,
  Terminal,
  XCircle,
} from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import ResearchDashboard from '../components/research/ResearchDashboard';
import Panel from '../components/ui/Panel';
import Badge from '../components/ui/Badge';
import LoadingState from '../components/ui/LoadingState';
import ErrorState from '../components/ui/ErrorState';
import { api, getErrorMessage } from '../lib/api';
import {
  formatDateTime,
  formatInteger,
  formatNumber,
  formatPercent,
} from '../lib/format';
import type { AnalysisResult, ModelStatus, PredictionResult } from '../types';

function MetricCard({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="border border-line bg-[#060a16]/65 px-4 py-3.5">
      <div className="hud-label mb-1.5">{label}</div>
      <div className={`font-display text-2xl font-medium tracking-tight ${accent ? 'text-cyan' : 'text-frost'}`}>
        {value}
      </div>
    </div>
  );
}

function ConfusionMatrix({ matrix }: { matrix: number[][] }) {
  const safe = [
    [matrix[0]?.[0] ?? 0, matrix[0]?.[1] ?? 0],
    [matrix[1]?.[0] ?? 0, matrix[1]?.[1] ?? 0],
  ];
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="hud-label">Confusion matrix</span>
        <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-mist/70">Predicted →</span>
      </div>
      <div className="grid grid-cols-[auto_1fr_1fr] gap-1.5 text-center">
        <div />
        <div className="px-1 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-mist">False pos.</div>
        <div className="px-1 py-1 font-mono text-[9px] uppercase tracking-[0.08em] text-mist">Candidate</div>

        <div className="flex items-center pr-2 text-left font-mono text-[9px] uppercase tracking-[0.08em] text-mist">
          Actual false pos.
        </div>
        <div className="border border-violet/25 bg-violet/[0.07] px-2 py-3">
          <div className="font-mono text-lg text-frost">{formatInteger(safe[0][0])}</div>
          <div className="mt-0.5 font-mono text-[8px] uppercase tracking-[0.12em] text-mist">TN</div>
        </div>
        <div className="border border-line bg-white/[0.02] px-2 py-3">
          <div className="font-mono text-lg text-frost">{formatInteger(safe[0][1])}</div>
          <div className="mt-0.5 font-mono text-[8px] uppercase tracking-[0.12em] text-mist">FP</div>
        </div>

        <div className="flex items-center pr-2 text-left font-mono text-[9px] uppercase tracking-[0.08em] text-mist">
          Actual candidate
        </div>
        <div className="border border-line bg-white/[0.02] px-2 py-3">
          <div className="font-mono text-lg text-frost">{formatInteger(safe[1][0])}</div>
          <div className="mt-0.5 font-mono text-[8px] uppercase tracking-[0.12em] text-mist">FN</div>
        </div>
        <div className="border border-cyan/30 bg-cyan/[0.065] px-2 py-3">
          <div className="font-mono text-lg text-frost">{formatInteger(safe[1][1])}</div>
          <div className="mt-0.5 font-mono text-[8px] uppercase tracking-[0.12em] text-mist">TP</div>
        </div>
      </div>
    </div>
  );
}

export default function DetectionEngine() {
  const [model, setModel] = useState<ModelStatus | null>(null);
  const [sample, setSample] = useState<AnalysisResult | null>(null);
  const [prediction, setPrediction] = useState<PredictionResult | null>(null);
  const [inputLabel, setInputLabel] = useState('Illustrative synthetic light curve');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const initialised = useRef(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setActionError(null);
    try {
      const [status, sampleResult] = await Promise.all([api.getModelStatus(), api.getSampleAnalysis()]);
      setModel(status);
      setSample(sampleResult);
      const result = await api.predict({
        time: sampleResult.time,
        flux: sampleResult.original,
        label: sampleResult.name,
        explain: true,
      });
      setPrediction(result);
      setInputLabel(
        result.demo
          ? 'Illustrative synthetic light curve (demo sample)'
          : sampleResult.name,
      );
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialised.current) return;
    initialised.current = true;
    void loadAll();
  }, [loadAll]);

  const runAgain = async () => {
    if (!sample) return;
    setRunning(true);
    setActionError(null);
    try {
      const [status, result] = await Promise.all([
        api.getModelStatus(),
        api.predict({ time: sample.time, flux: sample.original, label: sample.name, explain: true }),
      ]);
      setModel(status);
      setPrediction(result);
      setInputLabel(
        result.demo ? 'Illustrative synthetic light curve (demo sample)' : sample.name,
      );
    } catch (err) {
      setActionError(getErrorMessage(err));
    } finally {
      setRunning(false);
    }
  };

  const handleFile = async (file: File) => {
    if (!/\.(csv|txt|tsv)$/i.test(file.name)) {
      setActionError('Choose a .csv file with time and flux columns.');
      return;
    }
    if (file.size > 40 * 1024 * 1024) {
      setActionError('That file is larger than 40 MB.');
      return;
    }
    setUploading(true);
    setActionError(null);
    try {
      const [status, result] = await Promise.all([api.getModelStatus(), api.predictFile(file)]);
      setModel(status);
      setPrediction(result);
      setInputLabel(file.name);
    } catch (err) {
      setActionError(getErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  const metrics = prediction?.metrics ?? null;
  const metricsIllustrative = prediction?.metrics_source === 'illustrative';
  const probability = prediction?.probability_candidate ?? 0;
  const circumference = 2 * Math.PI * 70;
  const dashOffset = circumference * (1 - Math.max(0, Math.min(1, probability)));
  const gaugeColor = prediction?.demo ? '#F5C26B' : prediction?.is_planet_candidate ? '#35DFFF' : '#9D88FF';
  const isDemo = model ? !model.trained : false;

  return (
    <div className="page-wrap">
      <PageHeader
        module="Module C // AI detection"
        title="AI Planet Detection Engine"
        description="A transparent 1D convolutional neural network pipeline for separating planet candidates from false positives such as eclipsing binaries. The engine only makes live predictions when a trained model artifact is loaded."
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={model?.trained ? 'cyan' : 'amber'} dot pulse={loading}>
              {model ? (model.trained ? 'Live model loaded' : 'Demo mode') : 'Checking model'}
            </Badge>
            <Badge tone="muted">Hybrid CNN · Keras</Badge>
          </div>
        }
      />

      {loading && !model ? (
        <Panel>
          <LoadingState label="Checking model artifact and running sample preprocessing" rows={6} />
        </Panel>
      ) : error && !model ? (
        <Panel>
          <ErrorState title="Detection engine offline" message={error} onRetry={() => void loadAll()} />
        </Panel>
      ) : model ? (
        <>
          {/* Mode banner */}
          {isDemo ? (
            <div className="mb-6 flex flex-col gap-3 border border-amber-300/30 bg-amber-300/[0.055] px-5 py-4 sm:flex-row sm:items-start">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-200" aria-hidden="true" />
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-amber-200">
                  Demo mode · no trained model artifact is loaded
                </div>
                <p className="mt-1.5 text-[13px] leading-relaxed text-amber-50/80">
                  The score on this page is a fixed illustrative sample (87% candidate, 13% false
                  positive). It is not computed from your light curve by a model. Input preprocessing,
                  BLS period search, feature extraction and the input summary are real. Train the
                  hybrid CNN on labelled Kepler data to switch this page to live predictions.
                </p>
              </div>
            </div>
          ) : (
            <div className="mb-6 flex flex-col gap-3 border border-cyan/25 bg-cyan/[0.045] px-5 py-4 sm:flex-row sm:items-start">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-cyan" aria-hidden="true" />
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-cyan">
                  Live model · {model.name} v{model.model_version ?? '2.0.0'} loaded
                </div>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[#BFD0EA]">
                  Predictions below come from the trained hybrid CNN (curve branch + feature branch).
                  Features are standardised with the training scaler, the probability is calibrated by
                  temperature scaling and the threshold was chosen on validation. Evaluation metrics
                  come from the held-out test split, grouped by target star to prevent leakage.
                </p>
              </div>
            </div>
          )}

          <div className="grid gap-5 xl:grid-cols-12">
            {/* Model status + architecture */}
            <div className="space-y-5 xl:col-span-5">
              <Panel
                kicker="Model status // engine"
                title="Classifier state"
                accent="violet"
                actions={<Badge tone={model.trained ? 'cyan' : 'amber'} dot pulse={model.trained}>{model.trained ? 'Live' : 'Demo'}</Badge>}
              >
                <div
                  className={`border px-4 py-4 ${
                    model.trained
                      ? 'border-cyan/25 bg-cyan/[0.045]'
                      : 'border-amber-300/25 bg-amber-300/[0.04]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <BrainCircuit className={`h-5 w-5 ${model.trained ? 'text-cyan' : 'text-amber-200'}`} aria-hidden="true" />
                    <span className="font-display text-lg font-medium text-frost">{model.name}</span>
                  </div>
                  <p className="mt-2 text-[12.5px] leading-relaxed text-mist">{model.notice}</p>
                </div>

                <dl className="mt-5 space-y-3">
                  <div className="flex items-start justify-between gap-4 border-b border-line/60 pb-3">
                    <dt className="hud-label pt-0.5">Artifact</dt>
                    <dd className="max-w-[70%] break-all text-right font-mono text-[10px] leading-relaxed text-mist">
                      {model.artifact}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 border-b border-line/60 pb-3">
                    <dt className="hud-label">Artifact exists</dt>
                    <dd className="font-mono text-[11px] text-frost">{model.artifact_exists ? 'Yes' : 'No'}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 border-b border-line/60 pb-3">
                    <dt className="hud-label">Input tensor</dt>
                    <dd className="font-mono text-[11px] text-frost">
                      {model.input_shape.join(' × ')}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-4 border-b border-line/60 pb-3">
                    <dt className="hud-label">Decision threshold</dt>
                    <dd className="font-mono text-[11px] text-frost">{model.threshold.toFixed(2)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <dt className="hud-label">Classes</dt>
                    <dd className="font-mono text-[11px] text-frost">Candidate / False positive</dd>
                  </div>
                </dl>

                {!model.trained && (
                  <div className="mt-5 border border-line bg-[#060a16]/70 p-4">
                    <div className="mb-2.5 flex items-center gap-2">
                      <Terminal className="h-3.5 w-3.5 text-cyan" aria-hidden="true" />
                      <span className="hud-label">Connect a training set</span>
                    </div>
                    <ol className="list-decimal space-y-2 pl-4 text-[12px] leading-relaxed text-mist">
                      {model.training_requirements.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ol>
                    <pre className="mt-3 overflow-x-auto border border-line bg-[#04070f] px-3 py-2.5 font-mono text-[10px] leading-relaxed text-cyan-soft/90">
{`cd backend
python -m app.ml.dataset --per-class 35 --quarters 3
python -m app.ml.train --data data/processed/dataset.npz --epochs 30`}
                    </pre>
                  </div>
                )}
              </Panel>

              <Panel
                kicker="Network topology"
                title="Hybrid CNN architecture"
                actions={<Badge tone="muted">{model.architecture.length} layers</Badge>}
              >
                <ol className="relative space-y-0">
                  {model.architecture.map((layer, index) => (
                    <li key={`${layer.layer}-${index}`} className="relative flex gap-4 pb-4 last:pb-0">
                      {index < model.architecture.length - 1 && (
                        <span className="absolute left-[13px] top-7 h-[calc(100%-1.25rem)] w-px bg-gradient-to-b from-violet/45 to-line" aria-hidden="true" />
                      )}
                      <span className="relative z-10 flex h-7 w-7 shrink-0 items-center justify-center border border-violet/35 bg-[#0a0d1f] font-mono text-[9px] text-violet-soft">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0 pt-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] font-medium text-frost">{layer.layer}</span>
                          {layer.branch && (
                            <span className="font-mono text-[8px] uppercase tracking-[0.14em] text-mist/60">
                              {layer.branch === 'cnn' ? 'curve branch' : layer.branch === 'features' ? 'feature branch' : 'fusion'}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[12px] leading-relaxed text-mist">{layer.detail}</div>
                      </div>
                    </li>
                  ))}
                </ol>
                <div className="mt-4 flex items-start gap-2 border-t border-line pt-4 text-[11px] leading-relaxed text-mist/80">
                  <Layers className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-soft" aria-hidden="true" />
                  Training, validation and test sets are split by target star, so the same star never
                  appears in more than one split.
                </div>
              </Panel>
            </div>

            {/* Result + metrics */}
            <div className="space-y-5 xl:col-span-7">
              <Panel
                kicker="Classification output"
                title="Detection result"
                accent={prediction?.demo ? 'violet' : 'cyan'}
                actions={
                  prediction && (
                    <Badge tone={prediction.demo ? 'amber' : 'cyan'} dot pulse={!prediction.demo}>
                      {prediction.demo ? 'Illustrative · demo' : 'Live inference'}
                    </Badge>
                  )
                }
              >
                {actionError && (
                  <div className="mb-5">
                    <ErrorState title="Prediction request failed" message={actionError} compact />
                  </div>
                )}

                {prediction ? (
                  <>
                    <div className="flex flex-col items-center gap-7 lg:flex-row lg:items-center">
                      {/* Gauge */}
                      <div className="relative h-[190px] w-[190px] shrink-0">
                        <svg viewBox="0 0 180 180" className="h-full w-full -rotate-90" role="img" aria-label={`Candidate probability ${formatPercent(probability, 0)}`}>
                          <circle cx="90" cy="90" r="70" fill="none" stroke="rgba(128,158,214,0.14)" strokeWidth="8" />
                          <circle
                            cx="90"
                            cy="90"
                            r="70"
                            fill="none"
                            stroke={gaugeColor}
                            strokeWidth="8"
                            strokeLinecap="round"
                            strokeDasharray={circumference}
                            strokeDashoffset={dashOffset}
                            style={{ transition: 'stroke-dashoffset 700ms ease, stroke 300ms ease' }}
                          />
                          <circle cx="90" cy="90" r="57" fill="none" stroke="rgba(128,158,214,0.12)" strokeWidth="0.8" strokeDasharray="2 5" />
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span className="font-display text-[2.55rem] font-medium leading-none tracking-tight text-frost">
                            {formatPercent(probability, 0)}
                          </span>
                          <span className="mt-1.5 font-mono text-[8px] uppercase tracking-[0.2em] text-mist">
                            Candidate probability
                          </span>
                          {prediction.demo && (
                            <span className="mt-1.5 font-mono text-[8px] uppercase tracking-[0.18em] text-amber-200">
                              Illustrative
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Result text + probability bars */}
                      <div className="min-w-0 flex-1">
                        <div className="hud-label mb-2">Detection outcome</div>
                        <div className="flex items-start gap-3">
                          {prediction.is_planet_candidate ? (
                            <CheckCircle2 className="mt-1 h-5 w-5 shrink-0 text-cyan" aria-hidden="true" />
                          ) : (
                            <XCircle className="mt-1 h-5 w-5 shrink-0 text-violet-soft" aria-hidden="true" />
                          )}
                          <div>
                            <h3 className="font-display text-2xl font-medium leading-tight tracking-tight text-frost sm:text-[1.7rem]">
                              {prediction.demo
                                ? prediction.is_planet_candidate
                                  ? 'Planet candidate'
                                  : 'False positive'
                                : prediction.label}
                            </h3>
                            <p className="mt-1.5 text-[13px] leading-relaxed text-mist">
                              {prediction.demo
                                ? 'Illustrative sample outcome. No model was used.'
                                : `Prediction confidence ${formatPercent(prediction.confidence, 1)} from the trained model.`}
                            </p>
                          </div>
                        </div>

                        <div className="mt-6 space-y-4">
                          <div>
                            <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.14em]">
                              <span className="text-cyan-soft">Planet candidate</span>
                              <span className="text-frost">{formatPercent(prediction.probability_candidate, 1)}</span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden bg-white/[0.06]">
                              <div
                                className="h-full bg-gradient-to-r from-cyan-dim via-cyan to-cyan-soft transition-[width] duration-700"
                                style={{ width: `${prediction.probability_candidate * 100}%` }}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.14em]">
                              <span className="text-violet-soft">False positive</span>
                              <span className="text-frost">{formatPercent(prediction.probability_false_positive, 1)}</span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden bg-white/[0.06]">
                              <div
                                className="h-full bg-gradient-to-r from-violet-dim via-violet to-violet-soft transition-[width] duration-700"
                                style={{ width: `${prediction.probability_false_positive * 100}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Source note */}
                    <div
                      className={`mt-6 flex items-start gap-3 border px-4 py-3.5 text-[12.5px] leading-relaxed ${
                        prediction.demo
                          ? 'border-amber-300/25 bg-amber-300/[0.045] text-amber-50/85'
                          : 'border-cyan/20 bg-cyan/[0.035] text-[#BFD0EA]'
                      }`}
                    >
                      <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${prediction.demo ? 'text-amber-200' : 'text-cyan'}`} aria-hidden="true" />
                      <p>{prediction.source_note}</p>
                    </div>

                    {/* Input summary */}
                    <div className="mt-6">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <span className="hud-label">Input summary // {inputLabel}</span>
                        <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-mist/70">
                          Preprocessing ran on the supplied curve
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div className="border border-line bg-[#060a16]/60 px-3.5 py-3">
                          <div className="hud-label mb-1">Points</div>
                          <div className="font-mono text-sm text-frost">{formatInteger(prediction.input_summary.n_points)}</div>
                        </div>
                        <div className="border border-line bg-[#060a16]/60 px-3.5 py-3">
                          <div className="hud-label mb-1">Cadence</div>
                          <div className="font-mono text-sm text-frost">
                            {prediction.input_summary.cadence_days !== null
                              ? prediction.input_summary.cadence_days < 1
                                ? `${formatNumber(prediction.input_summary.cadence_days * 24 * 60, 1)} min`
                                : `${formatNumber(prediction.input_summary.cadence_days, 3)} d`
                              : '—'}
                          </div>
                        </div>
                        <div className="border border-line bg-[#060a16]/60 px-3.5 py-3">
                          <div className="hud-label mb-1">Time span</div>
                          <div className="font-mono text-sm text-frost">
                            {prediction.input_summary.time_span_days !== null
                              ? `${formatNumber(prediction.input_summary.time_span_days, 2)} d`
                              : '—'}
                          </div>
                        </div>
                        <div className="border border-line bg-[#060a16]/60 px-3.5 py-3">
                          <div className="hud-label mb-1">Noise sigma</div>
                          <div className="font-mono text-sm text-frost">
                            {prediction.input_summary.noise_ppm !== null
                              ? `${formatNumber(prediction.input_summary.noise_ppm, 0)} ppm`
                              : '—'}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-6 flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => void runAgain()}
                          disabled={running || uploading}
                          className="btn-secondary px-4 py-2.5 text-[10px]"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${running ? 'animate-spin' : ''}`} aria-hidden="true" />
                          {running ? 'Running…' : 'Run on sample again'}
                        </button>
                        <button
                          type="button"
                          onClick={() => fileRef.current?.click()}
                          disabled={running || uploading}
                          className="btn-secondary px-4 py-2.5 text-[10px]"
                        >
                          <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                          {uploading ? 'Analysing CSV…' : 'Analyse CSV'}
                        </button>
                        <input
                          ref={fileRef}
                          type="file"
                          accept=".csv,.txt,.tsv,text/csv"
                          className="sr-only"
                          aria-label="Upload a light curve CSV for AI classification"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void handleFile(file);
                            event.target.value = '';
                          }}
                        />
                      </div>
                      <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-mist/65">
                        {prediction.demo ? 'Demo score is fixed · upload exercises preprocessing' : `Scored ${formatDateTime(prediction.created_at)} UTC`}
                      </span>
                    </div>

                    <p className="mt-4 flex items-start gap-2 text-[11px] leading-relaxed text-mist/75">
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-soft" aria-hidden="true" />
                      {prediction.disclaimer}
                    </p>
                  </>
                ) : (
                  <LoadingState label="Running preprocessing" rows={4} />
                )}
              </Panel>

              {/* Metrics */}
              <Panel
                kicker="Held-out evaluation // target-grouped split"
                title="Model evaluation metrics"
                accent="violet"
                actions={
                  metrics && (
                    <Badge tone={metricsIllustrative ? 'amber' : 'cyan'} dot>
                      {metricsIllustrative ? 'Illustrative only' : 'Held-out test set'}
                    </Badge>
                  )
                }
              >
                {metrics ? (
                  <>
                    {metricsIllustrative && (
                      <div className="mb-5 flex items-start gap-3 border border-amber-300/25 bg-amber-300/[0.045] px-4 py-3.5 text-[12.5px] leading-relaxed text-amber-50/85">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-200" aria-hidden="true" />
                        <p>
                          ILLUSTRATIVE METRICS — DEMO ONLY. These values are sample placeholders for
                          layout. They do not describe a trained model and are not evidence of accuracy.
                        </p>
                      </div>
                    )}

                    {!metricsIllustrative && model.metrics && (
                      <div className="mb-5 flex flex-wrap gap-x-6 gap-y-2 border border-line bg-[#060a16]/60 px-4 py-3 font-mono text-[10px] uppercase tracking-[0.12em] text-mist">
                        <span>
                          Test samples: <span className="text-frost">{formatInteger(model.metrics.n_test)}</span>
                        </span>
                        <span>
                          Train: <span className="text-frost">{formatInteger(model.metrics.n_train)}</span>
                        </span>
                        <span>
                          Targets: <span className="text-frost">{formatInteger(model.metrics.n_targets)}</span>
                        </span>
                        {model.metrics.trained_at && (
                          <span>
                            Trained: <span className="text-frost">{formatDateTime(model.metrics.trained_at)} UTC</span>
                          </span>
                        )}
                      </div>
                    )}

                    <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2">
                        <MetricCard label="Accuracy" value={formatPercent(metrics.accuracy, 1)} accent />
                        <MetricCard label="ROC-AUC" value={metrics.roc_auc !== null && metrics.roc_auc !== undefined ? formatNumber(metrics.roc_auc, 3) : '—'} />
                        <MetricCard label="Precision" value={formatPercent(metrics.precision, 1)} />
                        <MetricCard label="Recall" value={formatPercent(metrics.recall, 1)} />
                        <MetricCard label="F1-score" value={formatPercent(metrics.f1, 1)} />
                        <div className="flex flex-col justify-center border border-line bg-[#060a16]/65 px-4 py-3.5">
                          <div className="hud-label mb-1.5">Decision rule</div>
                          <div className="font-mono text-[11px] leading-relaxed text-mist">
                            P(candidate) ≥ {formatNumber(model.threshold, 2)} → candidate
                          </div>
                        </div>
                      </div>
                      <div className="border border-line bg-[#060a16]/45 p-4">
                        <ConfusionMatrix matrix={metrics.confusion_matrix} />
                      </div>
                    </div>

                    <p className="mt-4 text-[11px] leading-relaxed text-mist/70">
                      {metricsIllustrative
                        ? 'When a trained artifact is present, these cards show the held-out test metrics saved next to the model.'
                        : 'Precision, recall, F1, confusion matrix and ROC-AUC are computed on the held-out test split, grouped by target star. Review the validation split and calibration before operational use.'}
                    </p>
                  </>
                ) : (
                  <div className="flex items-start gap-3 border border-line bg-[#060a16]/50 px-4 py-4 text-[13px] leading-relaxed text-mist">
                    <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-mist" aria-hidden="true" />
                    <p>
                      No evaluation metrics are available. Train the model on labelled light curves
                      with a target-grouped split to generate precision, recall, F1, confusion matrix
                      and ROC-AUC values.
                    </p>
                  </div>
                )}
              </Panel>

              <div className="flex flex-wrap items-center justify-between gap-3 text-[12px] text-mist">
                <span>Want to inspect the preprocessing on a real upload first?</span>
                <Link to="/light-curve" className="btn-ghost">
                  Open Light Curve Lab <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>

          <ResearchDashboard prediction={prediction} model={model} />
        </>
      ) : null}
    </div>
  );
}
