export function formatNumber(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatInteger(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return Math.round(value).toLocaleString('en-US');
}

export function formatCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 });
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${(value * 100).toFixed(digits)}%`;
}

export function formatPpm(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (Math.abs(value) >= 10000) return `${(value / 10000).toFixed(2)}%`;
  return `${Math.round(value).toLocaleString('en-US')} ppm`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatUtcTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${date.toISOString().slice(0, 10)} ${date.toISOString().slice(11, 19)} UTC`;
}

export function sourceLabel(source: string): string {
  switch (source) {
    case 'nasa-exoplanet-archive':
      return 'NASA Exoplanet Archive';
    case 'curated-fallback':
      return 'Curated fallback';
    case 'synthetic-sample':
      return 'Synthetic sample';
    case 'csv-upload':
      return 'CSV upload';
    case 'mast-lightkurve':
      return 'MAST · Lightkurve';
    case 'kepler-mast':
      return 'MAST · Kepler';
    case 'tess-mast':
      return 'MAST · TESS';
    default:
      return source.replace(/[-_]/g, ' ');
  }
}

export function planetClass(radiusEarth: number | null): { label: string; note: string } {
  if (radiusEarth === null) return { label: 'Unclassified radius', note: 'Radius not reported in this record.' };
  if (radiusEarth < 1.5) return { label: 'Rocky / terrestrial', note: 'Radius below 1.5 Earth radii.' };
  if (radiusEarth < 2.5) return { label: 'Super-Earth / sub-Neptune', note: 'Radius between 1.5 and 2.5 Earth radii.' };
  if (radiusEarth < 4) return { label: 'Neptune-like', note: 'Radius between 2.5 and 4 Earth radii.' };
  if (radiusEarth < 8) return { label: 'Sub-Saturn / giant', note: 'Radius between 4 and 8 Earth radii.' };
  return { label: 'Gas giant', note: 'Radius of 8 Earth radii or more.' };
}

export function truncate(text: string, length: number): string {
  if (text.length <= length) return text;
  return `${text.slice(0, Math.max(0, length - 1))}…`;
}
