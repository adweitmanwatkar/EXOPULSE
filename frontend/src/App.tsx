import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import Navbar from './components/layout/Navbar';
import Footer from './components/layout/Footer';
import BootSequence from './components/BootSequence';
import Landing from './pages/Landing';
import NotFound from './pages/NotFound';

const Observatory = lazy(() => import('./pages/Observatory'));
const LightCurveLab = lazy(() => import('./pages/LightCurveLab'));
const DetectionEngine = lazy(() => import('./pages/DetectionEngine'));
const DiscoveryCenter = lazy(() => import('./pages/DiscoveryCenter'));
const MissionControl = lazy(() => import('./pages/MissionControl'));

function RouteFallback() {
  return (
    <div className="page-wrap flex min-h-[62vh] items-center justify-center">
      <div className="flex flex-col items-center gap-3 text-center" role="status" aria-live="polite">
        <span className="h-7 w-7 animate-spin rounded-full border border-cyan/25 border-t-cyan" aria-hidden="true" />
        <span className="font-mono text-[10px] uppercase tracking-[0.22em] text-mist">
          Loading observatory module…
        </span>
      </div>
    </div>
  );
}

export default function App() {
  const location = useLocation();
  const [booted, setBooted] = useState(false);
  const handleBootDone = useCallback(() => setBooted(true), []);

  useEffect(() => {
    document.body.style.overflow = booted ? '' : 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, [booted]);

  useEffect(() => {
    if (!booted) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [location.pathname, booted]);

  return (
    <div className="app-shell flex min-h-screen flex-col">
      <BootSequence onDone={handleBootDone} />
      <Navbar />
      <main className="flex-1">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
          >
            <Suspense fallback={<RouteFallback />}>
              <Routes location={location}>
                <Route path="/" element={<Landing />} />
                <Route path="/observatory" element={<Observatory />} />
                <Route path="/light-curve" element={<LightCurveLab />} />
                <Route path="/detection" element={<DetectionEngine />} />
                <Route path="/discovery" element={<DiscoveryCenter />} />
                <Route path="/mission-control" element={<MissionControl />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </motion.div>
        </AnimatePresence>
      </main>
      <Footer />
    </div>
  );
}
