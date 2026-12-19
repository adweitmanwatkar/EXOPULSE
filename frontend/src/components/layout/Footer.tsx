import { Link } from 'react-router-dom';
import BrandMark from '../space/BrandMark';

const LINKS = [
  { to: '/observatory', label: 'Observatory' },
  { to: '/light-curve', label: 'Light Curve Lab' },
  { to: '/detection', label: 'AI Engine' },
  { to: '/discovery', label: 'Discovery Center' },
  { to: '/mission-control', label: 'Mission Control' },
];

export default function Footer() {
  return (
    <footer className="relative border-t border-line bg-[#04060f]/80">
      <div className="mx-auto grid w-full max-w-[1440px] gap-10 px-5 py-12 sm:px-8 lg:grid-cols-[1.4fr_1fr_1fr] lg:px-12">
        <div>
          <Link to="/" className="inline-flex items-center gap-3">
            <BrandMark className="h-8 w-8" />
            <span className="font-display text-lg font-semibold tracking-[0.16em] text-frost">EXOPULSE</span>
          </Link>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-mist">
            The Universe Is Bigger Than We Know. Let&apos;s Find What&apos;s Beyond.
          </p>
          <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.2em] text-cyan-soft/70">
            The search beyond stars.
          </p>
        </div>
        <div>
          <div className="hud-label mb-4">Modules</div>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm text-mist">
            {LINKS.map((link) => (
              <li key={link.to}>
                <Link to={link.to} className="transition-colors hover:text-cyan">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <div className="hud-label mb-4">Scientific notice</div>
          <p className="text-[13px] leading-relaxed text-mist">
            Archive data comes from the NASA Exoplanet Archive and MAST. Algorithmic signals are
            candidates only, not confirmed discoveries. Demo values are always labelled.
          </p>
          <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.18em] text-mist/60">
            © {new Date().getFullYear()} EXOPULSE // Research interface
          </p>
        </div>
      </div>
    </footer>
  );
}
