import { useMemo } from 'react';
import type { AnalysisResult } from '../../types';
import PlotlyChart, { type PlotlyClickEvent } from '../charts/PlotlyChart';

export type CurveView = 'processed' | 'original' | 'compare';

interface LightCurvePlotProps {
  analysis: AnalysisResult;
  view: CurveView;
  selectedIndex: number | null;
  selectedCandidateId: number | null;
  xRange: [number, number] | null;
  rangeRevision: number;
  onClickTime: (time: number) => void;
}

const CYAN = '#35DFFF';
const VIOLET = '#9D88FF';
const MUTED = '#8D9DBE';

function candidateLabel(index: number): string {
  return `C-${String(index + 1).padStart(2, '0')}`;
}

export default function LightCurvePlot({
  analysis,
  view,
  selectedIndex,
  selectedCandidateId,
  xRange,
  rangeRevision,
  onClickTime,
}: LightCurvePlotProps) {
  const { time, original, processed, candidates } = analysis;

  const data = useMemo(() => {
    const traces: Record<string, unknown>[] = [];
    if (view === 'compare') {
      traces.push({
        type: 'scatter',
        mode: 'lines',
        name: 'Original (normalised)',
        x: time,
        y: original,
        line: { color: 'rgba(141,157,190,0.5)', width: 1 },
        hovertemplate: 'Original<br>t = %{x:.4f} d<br>flux = %{y:.5f}<extra></extra>',
      });
      traces.push({
        type: 'scatter',
        mode: 'lines',
        name: 'Processed (detrended)',
        x: time,
        y: processed,
        line: { color: CYAN, width: 1.5 },
        hovertemplate: 'Processed<br>t = %{x:.4f} d<br>flux = %{y:.5f}<extra></extra>',
      });
    } else if (view === 'original') {
      traces.push({
        type: 'scatter',
        mode: 'lines',
        name: 'Original (normalised)',
        x: time,
        y: original,
        line: { color: '#9DB5E0', width: 1.3 },
        hovertemplate: 'Original<br>t = %{x:.4f} d<br>flux = %{y:.5f}<extra></extra>',
      });
    } else {
      traces.push({
        type: 'scatter',
        mode: 'lines',
        name: 'Processed (detrended)',
        x: time,
        y: processed,
        line: { color: CYAN, width: 1.4 },
        hovertemplate: 'Processed<br>t = %{x:.4f} d<br>flux = %{y:.5f}<extra></extra>',
      });
    }

    const markerBase = view === 'original' ? original : processed;

    if (candidates.length > 0) {
      const yBase = markerBase;
      traces.push({
        type: 'scatter',
        mode: 'markers',
        name: 'Detected dips',
        x: candidates.map((c) => c.mid_time),
        y: candidates.map((c) => yBase[c.mid_index]),
        customdata: candidates.map((c, index) => [
          candidateLabel(index),
          c.depth_ppm,
          c.duration_days,
          c.snr,
        ]),
        marker: {
          size: candidates.map((c) => (c.id === selectedCandidateId ? 11 : 7)),
          color: candidates.map((c) => (c.id === selectedCandidateId ? '#EAFAFF' : VIOLET)),
          line: {
            color: candidates.map((c) => (c.id === selectedCandidateId ? CYAN : 'rgba(234,250,255,0.75)')),
            width: candidates.map((c) => (c.id === selectedCandidateId ? 2.4 : 1)),
          },
          symbol: 'diamond',
        },
        hovertemplate:
          '%{customdata[0]} · dip at %{x:.4f} d<br>depth = %{customdata[1]:,.0f} ppm<br>duration = %{customdata[2]:.3f} d<br>SNR = %{customdata[3]:.1f}<extra></extra>',
      });
    }

    if (selectedIndex !== null && selectedIndex >= 0 && selectedIndex < time.length) {
      traces.push({
        type: 'scatter',
        mode: 'markers',
        name: 'Selected observation',
        x: [time[selectedIndex]],
        y: [markerBase[selectedIndex]],
        marker: {
          size: 13,
          color: 'rgba(234,250,255,0.95)',
          line: { color: CYAN, width: 2.5 },
          symbol: 'circle-open',
        },
        showlegend: false,
        hovertemplate: 'Selected<br>t = %{x:.4f} d<br>processed flux = %{y:.5f}<extra></extra>',
      });
    }
    return traces;
  }, [view, time, original, processed, candidates, selectedCandidateId, selectedIndex]);

  const layout = useMemo(() => {
    const shapes: Record<string, unknown>[] = candidates.map((candidate) => {
      const isSelected = candidate.id === selectedCandidateId;
      const x0 = Math.max(candidate.start_time, xRange ? xRange[0] : candidate.start_time);
      const x1 = Math.min(candidate.end_time, xRange ? xRange[1] : candidate.end_time);
      return {
        type: 'rect',
        xref: 'x',
        yref: 'paper',
        x0: candidate.start_time,
        x1: candidate.end_time,
        y0: 0,
        y1: 1,
        fillcolor: isSelected ? 'rgba(53,223,255,0.12)' : 'rgba(121,91,255,0.065)',
        line: { color: isSelected ? 'rgba(53,223,255,0.5)' : 'rgba(121,91,255,0.25)', width: isSelected ? 1 : 0.5 },
        layer: 'below',
        visible: x1 >= x0,
      };
    });

    return {
      autosize: true,
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(6,10,22,0.55)',
      font: { family: '"Inter Variable", Inter, sans-serif', color: '#A7B6D4', size: 11 },
      margin: { l: 58, r: 18, t: 34, b: 48 },
      showlegend: true,
      legend: {
        orientation: 'h',
        x: 0,
        y: 1.12,
        bgcolor: 'rgba(0,0,0,0)',
        font: { size: 10, color: '#9FB0CF' },
      },
      hovermode: 'closest',
      hoverlabel: {
        bgcolor: '#0A1020',
        bordercolor: 'rgba(53,223,255,0.4)',
        font: { family: '"JetBrains Mono Variable", monospace', size: 11, color: '#EAF2FF' },
      },
      dragmode: 'zoom',
      uirevision: `lc-${analysis.id}-${view}-${rangeRevision}`,
      xaxis: {
        title: { text: `Time (${analysis.time_unit})`, font: { size: 11, color: MUTED }, standoff: 12 },
        gridcolor: 'rgba(128,158,214,0.075)',
        zeroline: false,
        linecolor: 'rgba(128,158,214,0.22)',
        tickcolor: 'rgba(128,158,214,0.3)',
        tickfont: { size: 10, color: MUTED },
        rangeslider: { visible: false },
        range: xRange ?? undefined,
        autorange: xRange ? false : true,
        fixedrange: false,
      },
      yaxis: {
        title: { text: 'Relative flux', font: { size: 11, color: MUTED }, standoff: 12 },
        tickformat: '.3f',
        gridcolor: 'rgba(128,158,214,0.075)',
        zeroline: false,
        linecolor: 'rgba(128,158,214,0.22)',
        tickfont: { size: 10, color: MUTED },
        fixedrange: false,
      },
      shapes,
    };
  }, [analysis.id, analysis.time_unit, candidates, selectedCandidateId, xRange, rangeRevision, view]);

  const handleClick = (event: PlotlyClickEvent) => {
    const point = event.points[0];
    const x = typeof point.x === 'number' ? point.x : Number(point.x);
    if (Number.isFinite(x)) onClickTime(x);
  };

  return (
    <PlotlyChart
      data={data}
      layout={layout}
      onClick={handleClick}
      style={{ height: 460 }}
      ariaLabel={`Interactive Plotly light curve chart for ${analysis.name}`}
    />
  );
}
