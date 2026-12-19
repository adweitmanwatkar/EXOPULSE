import { Crosshair } from 'lucide-react';
import type { AnalysisResult, Candidate } from '../../types';
import { formatNumber, formatPpm } from '../../lib/format';

interface ObservationInspectorProps {
  analysis: AnalysisResult;
  selectedIndex: number | null;
  candidates: Candidate[];
}

export default function ObservationInspector({
  analysis,
  selectedIndex,
  candidates,
}: ObservationInspectorProps) {
  if (selectedIndex === null || selectedIndex < 0 || selectedIndex >= analysis.time.length) {
    return (
      <div className="flex items-start gap-3 px-1 py-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center border border-line bg-white/[0.025] text-mist">
          <Crosshair className="h-4 w-4" aria-hidden="true" />
        </span>
        <div>
          <div className="font-display text-sm font-medium text-frost">Observation inspector</div>
          <p className="mt-1 text-xs leading-relaxed text-mist">
            Click any point on the chart, or select a dip, to inspect that single observation.
          </p>
        </div>
      </div>
    );
  }

  const t = analysis.time[selectedIndex];
  const raw = analysis.original[selectedIndex];
  const proc = analysis.processed[selectedIndex];
  const deltaPpm = (proc - 1) * 1e6;
  const containing = candidates.find(
    (candidate) => selectedIndex >= candidate.start_index && selectedIndex <= candidate.end_index,
  );

  // Local sparkline of the processed signal around the selected observation.
  const windowStart = Math.max(0, selectedIndex - 34);
  const windowEnd = Math.min(analysis.processed.length, selectedIndex + 35);
  const windowValues = analysis.processed.slice(windowStart, windowEnd);
  const minValue = Math.min(...windowValues);
  const maxValue = Math.max(...windowValues);
  const span = Math.max(maxValue - minValue, 1e-6);
  const points = windowValues
    .map((value, i) => {
      const x = (i / Math.max(1, windowValues.length - 1)) * 260;
      const y = 42 - ((value - minValue) / span) * 36;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const selectedX = ((selectedIndex - windowStart) / Math.max(1, windowValues.length - 1)) * 260;
  const selectedY = 42 - ((proc - minValue) / span) * 36;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="hud-label">Observation inspector</span>
        {containing ? (
          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-cyan">
            In dip C-{String(containing.id + 1).padStart(2, '0')}
          </span>
        ) : (
          <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-mist">Baseline region</span>
        )}
      </div>

      <div className="mb-4 border border-line bg-[#060a16]/70 px-3 py-2">
        <svg viewBox="0 0 260 48" className="h-12 w-full" preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" y1="24" x2="260" y2="24" stroke="rgba(128,158,214,0.14)" strokeWidth="0.6" strokeDasharray="3 4" />
          <polyline points={points} fill="none" stroke="#35DFFF" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
          <circle cx={selectedX} cy={selectedY} r="3.2" fill="#EAFAFF" stroke="#35DFFF" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="mt-1 flex justify-between font-mono text-[8px] uppercase tracking-[0.14em] text-mist/60">
          <span>Local signal</span>
          <span>±34 samples</span>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        <div className="col-span-2">
          <dt className="hud-label mb-1">Timestamp</dt>
          <dd className="font-mono text-sm text-frost">
            {formatNumber(t, 5)} <span className="text-[10px] text-mist">{analysis.time_unit}</span>
          </dd>
        </div>
        <div>
          <dt className="hud-label mb-1">Original flux</dt>
          <dd className="font-mono text-sm text-frost">{formatNumber(raw, 6)}</dd>
        </div>
        <div>
          <dt className="hud-label mb-1">Processed flux</dt>
          <dd className="font-mono text-sm text-cyan">{formatNumber(proc, 6)}</dd>
        </div>
        <div>
          <dt className="hud-label mb-1">Delta from baseline</dt>
          <dd className={`font-mono text-sm ${deltaPpm < 0 ? 'text-violet-soft' : 'text-frost'}`}>
            {formatPpm(deltaPpm)}
          </dd>
        </div>
        <div>
          <dt className="hud-label mb-1">Sample index</dt>
          <dd className="font-mono text-sm text-frost">#{selectedIndex}</dd>
        </div>
      </dl>
    </div>
  );
}
