import { Link } from 'react-router-dom';
import { Compass, Home } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="page-wrap flex min-h-[70vh] flex-col items-center justify-center text-center">
      <div className="hud-label mb-4 text-cyan-soft/80">Signal lost // 404</div>
      <h1 className="font-display text-5xl font-medium tracking-tight text-frost sm:text-7xl">
        Beyond the charted map.
      </h1>
      <p className="mt-5 max-w-lg text-sm leading-relaxed text-mist sm:text-base">
        This route does not exist in the observatory. Return to the landing page or jump straight
        into the Discovery Center.
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link to="/" className="btn-primary">
          <Home className="h-4 w-4" aria-hidden="true" /> Return home
        </Link>
        <Link to="/discovery" className="btn-secondary">
          <Compass className="h-4 w-4" aria-hidden="true" /> Discovery Center
        </Link>
      </div>
    </div>
  );
}
