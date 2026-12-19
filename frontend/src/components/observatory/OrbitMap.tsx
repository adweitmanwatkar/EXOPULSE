import type { Planet } from '../../types';
import { formatNumber } from '../../lib/format';

interface OrbitMapProps {
  systemPlanets: Planet[];
  selected: Planet | null;
  systemName: string;
  onSelect: (planet: Planet) => void;
}

const DOT_COLORS = ['#35DFFF', '#9D88FF', '#6EA8FF', '#8AF0D0', '#FFC27A', '#FF8F8F', '#C4B5FF', '#76D7FF'];

function orbitDuration(period: number | null | undefined, index: number): number {
  if (!period || period <= 0) return 22 + index * 5;
  const scaled = 7.5 + Math.sqrt(period) * 4.2;
  return Math.min(50, Math.max(12, scaled));
}

export default function OrbitMap({ systemPlanets, selected, systemName, onSelect }: OrbitMapProps) {
  const planets = [...systemPlanets].sort((a, b) => {
    const pa = a.period_days ?? Number.POSITIVE_INFINITY;
    const pb = b.period_days ?? Number.POSITIVE_INFINITY;
    return pa - pb;
  });
  const count = planets.length;
  const cx = 300;
  const cy = 162;

  const orbits = planets.map((planet, index) => {
    const radius = count <= 1 ? 142 : 48 + (index / (count - 1)) * 206;
    const selectedIndex = selected ? planets.findIndex((p) => p.id === selected.id) : -1;
    return {
      planet,
      index,
      radius,
      isSelected: planet.id === selected?.id,
      color: selectedIndex >= 0 ? DOT_COLORS[(index + selectedIndex) % DOT_COLORS.length] : DOT_COLORS[index % DOT_COLORS.length],
    };
  });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="hud-label mb-1">Host system</div>
          <div className="font-display text-lg font-medium text-frost">{systemName || 'Unknown host star'}</div>
        </div>
        <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-mist">
          {count} {count === 1 ? 'world' : 'worlds'} in view
        </span>
      </div>

      <div className="relative overflow-hidden border border-line bg-[#050915]/80">
        <div
          className="pointer-events-none absolute inset-0 opacity-50"
          style={{
            backgroundImage:
              'linear-gradient(rgba(126,156,212,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(126,156,212,0.06) 1px, transparent 1px)',
            backgroundSize: '36px 36px',
          }}
          aria-hidden="true"
        />
        <svg
          viewBox="0 0 600 324"
          className="relative h-auto w-full"
          role="img"
          aria-label={`Orbital map of the ${systemName} system. Planet spacing is illustrative and not to physical scale.`}
        >
          <defs>
            <radialGradient id="host-star-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FFE9B8" stopOpacity="0.95" />
              <stop offset="22%" stopColor="#FFC777" stopOpacity="0.55" />
              <stop offset="60%" stopColor="#FF9D5C" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#FF9D5C" stopOpacity="0" />
            </radialGradient>
            <filter id="orbit-glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="2.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <g transform="rotate(-10 300 162)">
            {orbits.map(({ planet, index, radius, isSelected }) => (
              <g key={`orbit-${planet.id}`}>
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={radius}
                  ry={radius * 0.43}
                  fill="none"
                  stroke={isSelected ? 'rgba(53,223,255,0.62)' : 'rgba(128,158,214,0.17)'}
                  strokeWidth={isSelected ? 1.25 : 0.8}
                  strokeDasharray={isSelected ? undefined : '3 5'}
                />
                <g>
                  <animateTransform
                    attributeName="transform"
                    type="rotate"
                    from={`0 ${cx} ${cy}`}
                    to={`360 ${cx} ${cy}`}
                    dur={`${orbitDuration(planet.period_days, index)}s`}
                    repeatCount="indefinite"
                  />
                  <circle
                    cx={cx + radius}
                    cy={cy}
                    r={isSelected ? 6 : 4.2}
                    fill={isSelected ? '#EAFAFF' : orbits[index].color}
                    stroke={isSelected ? '#35DFFF' : 'rgba(5,7,17,0.9)'}
                    strokeWidth={isSelected ? 2.5 : 1.5}
                    filter={isSelected ? 'url(#orbit-glow)' : undefined}
                  />
                  {isSelected && (
                    <text
                      x={cx + radius}
                      y={cy - 13}
                      textAnchor="middle"
                      fill="#8AEBFF"
                      fontSize="9"
                      fontFamily="'JetBrains Mono Variable', monospace"
                      letterSpacing="0.12em"
                    >
                      {planet.name.toUpperCase()}
                    </text>
                  )}
                </g>
              </g>
            ))}
          </g>

          <circle cx={cx} cy={cy} r="42" fill="url(#host-star-glow)" />
          <circle cx={cx} cy={cy} r="6.5" fill="#FFF3D6" />
          <circle cx={cx} cy={cy} r="11" fill="none" stroke="rgba(255,215,150,0.3)" strokeWidth="1" strokeDasharray="2 3" />
          <text
            x={14}
            y={20}
            fill="rgba(141,157,190,0.75)"
            fontSize="8.5"
            fontFamily="'JetBrains Mono Variable', monospace"
            letterSpacing="0.16em"
          >
            ORBITAL SCHEMATIC // NOT TO SCALE
          </text>
        </svg>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Planets in this system">
        {planets.map((planet, index) => {
          const active = planet.id === selected?.id;
          return (
            <button
              key={planet.id}
              type="button"
              onClick={() => onSelect(planet)}
              aria-pressed={active}
              className={`inline-flex items-center gap-2 border px-2.5 py-1.5 text-left font-mono text-[10px] transition-colors ${
                active
                  ? 'border-cyan/55 bg-cyan/[0.08] text-frost'
                  : 'border-line bg-white/[0.02] text-mist hover:border-violet/45 hover:text-frost'
              }`}
            >
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: DOT_COLORS[index % DOT_COLORS.length] }}
                aria-hidden="true"
              />
              {planet.name}
              <span className="text-mist/70">{formatNumber(planet.period_days, 2)} d</span>
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed text-mist/75">
        Orbits are drawn as an ordered schematic so every planet stays visible. Distances and
        animation speeds are not to physical scale.
      </p>
    </div>
  );
}
