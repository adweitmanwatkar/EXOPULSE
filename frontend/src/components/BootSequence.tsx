import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import BrandMark from './space/BrandMark';

interface BootSequenceProps {
  onDone: () => void;
}

const LINES = [
  { at: 250, text: 'EXOPULSE OBSERVATORY INITIALIZING...' },
  { at: 1150, text: 'CONNECTING TO ASTRONOMICAL DATA...' },
  { at: 2050, text: 'AI DETECTION ENGINE READY.' },
];

export default function BootSequence({ onDone }: BootSequenceProps) {
  const reduceMotion = useReducedMotion();
  const [visible, setVisible] = useState(true);
  const [revealed, setRevealed] = useState(0);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (reduceMotion) {
      const timer = window.setTimeout(() => {
        setVisible(false);
        onDone();
      }, 150);
      return () => window.clearTimeout(timer);
    }

    const timers: number[] = [];
    LINES.forEach((line, index) => {
      timers.push(
        window.setTimeout(() => {
          setRevealed((count) => Math.max(count, index + 1));
        }, line.at),
      );
    });
    timers.push(
      window.setTimeout(() => {
        setProgress(100);
      }, 2600),
    );
    timers.push(
      window.setTimeout(() => {
        setVisible(false);
      }, 3200),
    );
    timers.push(
      window.setTimeout(() => {
        onDone();
      }, 3800),
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [onDone, reduceMotion]);

  const skip = () => {
    setVisible(false);
    onDone();
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[#050711] px-5"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.55, ease: 'easeInOut' } }}
          role="status"
          aria-live="polite"
        >
          <div className="grid-backdrop pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
          <div
            className="pointer-events-none absolute left-1/2 top-1/2 h-[520px] w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-40 blur-3xl"
            style={{ background: 'radial-gradient(circle, rgba(121,91,255,0.35), transparent 65%)' }}
            aria-hidden="true"
          />
          <div className="relative w-full max-w-xl">
            <div className="mb-8 flex items-center gap-4">
              <BrandMark className="h-11 w-11" />
              <div>
                <div className="font-display text-2xl font-semibold tracking-[0.2em] text-frost">EXOPULSE</div>
                <div className="mt-1 font-mono text-[9px] uppercase tracking-[0.28em] text-mist">
                  Deep space observatory // boot sequence
                </div>
              </div>
            </div>

            <div className="border border-line bg-[#070b18]/70 p-5 font-mono text-[11px] leading-relaxed sm:p-6 sm:text-xs">
              {LINES.map((line, index) => (
                <div
                  key={line.text}
                  className={`flex items-start gap-3 transition-all duration-500 ${
                    index < revealed ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'
                  }`}
                >
                  <span className="text-mist/50">0{index + 1}</span>
                  <span className={index === LINES.length - 1 ? 'text-cyan' : 'text-frost/90'}>
                    {line.text}
                  </span>
                  {index < revealed && <span className="ml-auto text-cyan/70">OK</span>}
                </div>
              ))}
            </div>

            <div className="mt-5 h-px w-full overflow-hidden bg-white/[0.07]">
              <motion.div
                className="h-full bg-gradient-to-r from-violet via-cyan to-cyan-soft"
                initial={{ width: '4%' }}
                animate={{ width: `${progress === 100 ? 100 : 68}%` }}
                transition={{ duration: 2.5, ease: 'easeInOut' }}
              />
            </div>
            <div className="mt-3 flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.2em] text-mist">
              <span>{progress === 100 ? 'Systems nominal' : 'Calibrating optics'}</span>
              <button type="button" onClick={skip} className="text-mist transition-colors hover:text-cyan">
                Skip intro
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
