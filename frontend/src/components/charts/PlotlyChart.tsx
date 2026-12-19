import { useEffect, useRef } from 'react';
import Plotly from 'plotly.js-dist-min';

export interface PlotlyPoint {
  x: number | string;
  y: number | string;
  curveNumber?: number;
  pointNumber?: number;
  pointIndex?: number;
}

export interface PlotlyClickEvent {
  points: PlotlyPoint[];
}

interface PlotlyChartProps {
  data: Record<string, unknown>[];
  layout: Record<string, unknown>;
  config?: Record<string, unknown>;
  onClick?: (event: PlotlyClickEvent) => void;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
}

const DEFAULT_CONFIG: Record<string, unknown> = {
  responsive: true,
  displaylogo: false,
  scrollZoom: true,
  doubleClick: 'reset',
  modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d', 'toggleSpikelines'],
  toImageButtonOptions: { format: 'png', filename: 'exopulse-lightcurve', scale: 2 },
};

export default function PlotlyChart({
  data,
  layout,
  config,
  onClick,
  className = '',
  style,
  ariaLabel = 'Interactive scientific chart',
}: PlotlyChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const clickRef = useRef(onClick);
  clickRef.current = onClick;

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    let cancelled = false;
    Plotly.react(element, data, layout, { ...DEFAULT_CONFIG, ...config }).catch(() => {
      // An aborted render can happen during rapid data changes; the next effect re-renders.
    });

    const handleClick = (payload: unknown) => {
      if (cancelled) return;
      const event = payload as PlotlyClickEvent;
      if (clickRef.current && event && Array.isArray(event.points) && event.points.length > 0) {
        clickRef.current(event);
      }
    };

    try {
      Plotly.on(element, 'plotly_click', handleClick);
    } catch {
      // Event binding is best-effort; charts remain interactive for zoom and pan.
    }

    const observer = new ResizeObserver(() => {
      if (!cancelled && element.isConnected) {
        try {
          Plotly.Plots.resize(element);
        } catch {
          // Ignore resize before the first plot is mounted.
        }
      }
    });
    observer.observe(element);

    return () => {
      cancelled = true;
      observer.disconnect();
      try {
        Plotly.removeAllListeners?.(element, 'plotly_click');
      } catch {
        // Ignore listener cleanup errors on unmount.
      }
    };
  }, [data, layout, config]);

  useEffect(() => {
    return () => {
      const element = containerRef.current;
      if (element) {
        try {
          Plotly.purge(element);
        } catch {
          // Ignore purge errors during unmount.
        }
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`plot-container w-full ${className}`}
      style={style}
      role="img"
      aria-label={ariaLabel}
    />
  );
}
