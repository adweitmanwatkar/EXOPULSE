import { Radar } from 'lucide-react';
import type { Candidate } from '../../types';
import { formatNumber, formatPpm } from '../../lib/format';

interface CandidateListProps {
  candidates: Candidate[];
  selectedId: number | null;
  onSelect: (candidate: Candidate) => void;
  timeUnit: string;
}

function formatDuration(days: number): string {
  if (days < 1) {
    const hours = days * 24;
    return `${hours.toFixed(hours < 10 ? 2 : 1)} h`;
  }
  return `${days.toFixed(2)} d`;
}

export default function CandidateList({
  candidates,
  selectedId,
  onSelect,
  timeUnit,
}: CandidateListProps) {
  if (candidates.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
        <span className="flex h-11 w-11 items-center justify-center border border-line bg-white/[0.025] text-mist">
          <Radar className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <div className="font-display text-sm font-medium text-frost">No transit-like dips found</div>
          <p className="mx-auto mt-1.5 max-w-xs text-xs leading-relaxed text-mist">
            No grouped samples crossed the detection threshold. Check the data columns, detrending
            window or noise level. This is a classical scan, not proof that no planet exists.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5">
      {candidates.map((candidate) => {
        const selected = candidate.id === selectedId;
        return (
          <button
            key={candidate.id}
            type="button"
            onClick={() => onSelect(candidate)}
            aria-pressed={selected}
            className={`group w-full border px-3.5 py-3 text-left transition-all duration-200 ${
              selected
                ? 'border-cyan/60 bg-cyan/[0.07] shadow-cyan-line'
                : 'border-line bg-white/[0.015] hover:border-violet/45 hover:bg-violet/[0.045]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`font-mono text-[10px] font-semibold uppercase tracking-[0.18em] ${
                  selected ? 'text-cyan' : 'text-violet-soft'
                }`}
              >
                Dip C-{String(candidate.id + 1).padStart(2, '0')}
              </span>
              <span className="font-mono text-[10px] text-mist">
                SNR {formatNumber(candidate.snr, 1)}
              </span>
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-3">
              <span className="font-display text-lg font-medium tracking-tight text-frost">
                {formatPpm(candidate.depth_ppm)}
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-mist">
                {formatDuration(candidate.duration_days)}
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-mist">
              <span className="truncate">Mid: {formatNumber(candidate.mid_time, 4)} {timeUnit}</span>
              <span>{candidate.n_points} pts</span>
            </div>
          </button>
        );
      })}
      <p className="pt-1 text-[11px] leading-relaxed text-mist/80">
        Dips are grouped contiguous samples below a robust noise threshold. They are candidates for
        inspection, not confirmed planets or AI predictions.
      </p>
    </div>
  );
}
