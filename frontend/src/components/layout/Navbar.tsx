import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import BrandMark from '../space/BrandMark';
import Badge from '../ui/Badge';
import { useModelStatus } from '../../hooks/useModelStatus';

const NAV_ITEMS = [
  { to: '/observatory', label: 'Observatory', code: 'A' },
  { to: '/light-curve', label: 'Light Curve Lab', code: 'B' },
  { to: '/detection', label: 'AI Engine', code: 'C' },
  { to: '/discovery', label: 'Discovery Center', code: 'D' },
  { to: '/mission-control', label: 'Mission Control', code: 'E' },
];

export default function Navbar() {
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { status, error } = useModelStatus();
  const isLanding = location.pathname === '/';

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 28);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  const solid = !isLanding || scrolled;

  return (
    <>
      <header
        className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
          solid
            ? 'border-b border-line bg-[#050711]/85 backdrop-blur-xl'
            : 'border-b border-transparent bg-gradient-to-b from-[#050711]/80 to-transparent'
        }`}
      >
        <div className="mx-auto flex h-[68px] w-full max-w-[1440px] items-center justify-between gap-4 px-5 sm:px-8 lg:px-12">
          <NavLink to="/" className="group flex shrink-0 items-center gap-3" aria-label="EXOPULSE home">
            <BrandMark className="h-8 w-8 transition-transform duration-500 group-hover:rotate-90" />
            <span className="flex flex-col leading-none">
              <span className="font-display text-[17px] font-semibold tracking-[0.16em] text-frost">
                EXOPULSE
              </span>
              <span className="mt-1 hidden font-mono text-[8px] uppercase tracking-[0.26em] text-mist sm:block">
                The search beyond stars
              </span>
            </span>
          </NavLink>

          <nav className="hidden items-center gap-1 xl:flex" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `group relative px-3.5 py-2 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors duration-200 ${
                    isActive ? 'text-frost' : 'text-mist hover:text-frost'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className={`mr-1.5 text-[9px] ${isActive ? 'text-cyan' : 'text-mist/50'}`}>
                      {item.code}
                    </span>
                    {item.label}
                    <span
                      className={`absolute inset-x-3.5 -bottom-[1px] h-px transition-opacity duration-200 ${
                        isActive ? 'bg-cyan opacity-100' : 'bg-cyan opacity-0 group-hover:opacity-50'
                      }`}
                      aria-hidden="true"
                    />
                  </>
                )}
              </NavLink>
            ))}
          </nav>

          <div className="hidden items-center gap-4 lg:flex">
            {status ? (
              <Badge tone={status.trained ? 'cyan' : 'amber'} dot pulse={status.trained}>
                {status.trained ? 'CNN Live' : 'Demo Mode'}
              </Badge>
            ) : error ? (
              <Badge tone="muted" dot>
                API Offline
              </Badge>
            ) : (
              <span className="h-2 w-2 animate-pulse rounded-full bg-mist/50" aria-label="Checking API status" />
            )}
            <span className="hidden h-4 w-px bg-line xl:block" aria-hidden="true" />
            <span className="hidden font-mono text-[9px] uppercase tracking-[0.2em] text-mist/70 xl:block">
              EST. ORBIT // 01
            </span>
          </div>

          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center border border-line text-frost transition-colors hover:border-cyan/50 xl:hidden"
            onClick={() => setOpen((value) => !value)}
            aria-label={open ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={open}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </header>

      {open && (
        <div className="fixed inset-0 z-40 bg-[#050711]/95 pt-[68px] backdrop-blur-xl xl:hidden">
          <nav className="flex h-full flex-col px-5 py-8 sm:px-8" aria-label="Mobile navigation">
            <div className="hud-label mb-5">Navigation // Select module</div>
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center justify-between border-b border-line py-4 font-display text-2xl tracking-tight transition-colors ${
                    isActive ? 'text-cyan' : 'text-frost hover:text-cyan-soft'
                  }`
                }
              >
                <span>
                  <span className="mr-3 font-mono text-xs text-mist">{item.code}</span>
                  {item.label}
                </span>
                <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-mist">Open</span>
              </NavLink>
            ))}
            <div className="mt-auto flex items-center justify-between pt-8">
              <Badge tone={status?.trained ? 'cyan' : 'amber'} dot>
                {status?.trained ? 'CNN Live' : 'Demo Mode'}
              </Badge>
              <span className="hud-label">EXOPULSE / 1.0</span>
            </div>
          </nav>
        </div>
      )}
    </>
  );
}
