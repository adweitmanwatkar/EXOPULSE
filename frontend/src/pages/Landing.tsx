import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import gsap from 'gsap';
import {
  ArrowRight,
  ArrowUpRight,
  BrainCircuit,
  ChevronDown,
  Database,
  Globe2,
  LayoutDashboard,
  LineChart,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import HeroScene from '../components/space/HeroScene';
import Badge from '../components/ui/Badge';

const MODULES = [
  {
    code: 'A',
    title: 'Exoplanet Observatory',
    description:
      'Inspect interactive 3D worlds, compare radii and orbital periods, and explore the planets that share a host star.',
    to: '/observatory',
    icon: Globe2,
    tag: '3D exploration',
  },
  {
    code: 'B',
    title: 'Light Curve Analysis Lab',
    description:
      'Upload an astronomical CSV, remove slow stellar drift, zoom through observations and inspect transit-like dips.',
    to: '/light-curve',
    icon: LineChart,
    tag: 'Core science',
  },
  {
    code: 'C',
    title: 'AI Planet Detection Engine',
    description:
      'A transparent 1D CNN pipeline for planet candidates against false positives, with explicit demo labels until a model is trained.',
    to: '/detection',
    icon: BrainCircuit,
    tag: '1D CNN',
  },
  {
    code: 'D',
    title: 'Discovery Center',
    description:
      'Search confirmed exoplanets from the NASA Exoplanet Archive by name, host star, discovery method and more.',
    to: '/discovery',
    icon: Database,
    tag: 'Live archive',
  },
  {
    code: 'E',
    title: 'Mission Control',
    description:
      'Follow analysed observations, detected candidate signals, archive totals and the real model status in one room.',
    to: '/mission-control',
    icon: LayoutDashboard,
    tag: 'Operations',
  },
];

const PIPELINE = [
  {
    step: '01',
    title: 'Ingest',
    text: 'CSV upload, synthetic sample or a real Kepler/TESS light curve from MAST.',
  },
  {
    step: '02',
    title: 'Prepare',
    text: 'Clean, normalise, detrend with a rolling median and resample to a fixed length.',
  },
  {
    step: '03',
    title: 'Classify',
    text: 'A 1D CNN scores planet candidate against false positive, only when a trained artifact exists.',
  },
  {
    step: '04',
    title: 'Verify',
    text: 'Every signal stays a candidate. Follow-up observation is the only route to a discovery.',
  },
];

const HERO_WORDS_LINE_1 = ['DISCOVER', 'WORLDS'];
const HERO_WORDS_LINE_2 = ['BEYOND', 'OUR', 'OWN.'];

export default function Landing() {
  const rootRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const context = gsap.context(() => {
      gsap.set('.hero-word', { yPercent: 118, opacity: 0 });
      gsap.set('.hero-fade', { y: 18, opacity: 0 });
      const timeline = gsap.timeline({ delay: 2.7, defaults: { ease: 'power4.out' } });
      timeline
        .to('.hero-word', { yPercent: 0, opacity: 1, duration: 1.25, stagger: 0.085 })
        .to('.hero-fade', { y: 0, opacity: 1, duration: 0.85, stagger: 0.11 }, '-=0.75');
    }, rootRef);
    return () => context.revert();
  }, []);

  useEffect(() => {
    if (window.matchMedia('(pointer: coarse)').matches) return;
    let frame = 0;
    let targetX = window.innerWidth / 2;
    let targetY = window.innerHeight / 2;
    let ringX = targetX;
    let ringY = targetY;

    const onMove = (event: PointerEvent) => {
      targetX = event.clientX;
      targetY = event.clientY;
      if (dotRef.current) {
        dotRef.current.style.transform = `translate3d(${targetX - 3}px, ${targetY - 3}px, 0)`;
      }
      if (ringRef.current) ringRef.current.style.opacity = '1';
      if (dotRef.current) dotRef.current.style.opacity = '1';
    };
    const onLeave = () => {
      if (ringRef.current) ringRef.current.style.opacity = '0';
      if (dotRef.current) dotRef.current.style.opacity = '0';
    };
    const animate = () => {
      ringX += (targetX - ringX) * 0.16;
      ringY += (targetY - ringY) * 0.16;
      if (ringRef.current) {
        ringRef.current.style.transform = `translate3d(${ringX - 18}px, ${ringY - 18}px, 0)`;
      }
      frame = window.requestAnimationFrame(animate);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    frame = window.requestAnimationFrame(animate);
    return () => {
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={rootRef} className="relative">
      {/* Subtle custom cursor, only for fine pointers and only on the landing page. */}
      <div className="pointer-events-none fixed inset-0 z-[45] hidden [@media(pointer:fine)]:block" aria-hidden="true">
        <div
          ref={ringRef}
          className="fixed left-0 top-0 h-9 w-9 rounded-full border border-cyan/45 opacity-0 mix-blend-screen transition-opacity duration-300 will-change-transform"
        />
        <div
          ref={dotRef}
          className="fixed left-0 top-0 h-1.5 w-1.5 rounded-full bg-cyan opacity-0 shadow-[0_0_12px_rgba(53,223,255,0.9)] will-change-transform"
        />
      </div>

      {/* Hero */}
      <section className="relative flex min-h-[100svh] flex-col overflow-hidden">
        <HeroScene />

        <div className="relative z-10 mx-auto flex w-full max-w-[1440px] flex-1 flex-col justify-center px-5 pb-28 pt-28 sm:px-8 lg:px-12 lg:pb-32 lg:pt-24">
          <div className="max-w-[780px]">
            <div className="hero-fade mb-7 flex items-center gap-3">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan opacity-50" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan" />
              </span>
              <span className="hud-label text-cyan-soft/90">Deep space observatory // online</span>
              <span className="hidden h-px w-16 bg-gradient-to-r from-cyan/50 to-transparent sm:block" aria-hidden="true" />
            </div>

            <h1 className="font-display text-[clamp(2.85rem,8.6vw,7.2rem)] font-medium uppercase leading-[0.9] tracking-[-0.045em] text-frost">
              <span className="block overflow-hidden pb-1">
                {HERO_WORDS_LINE_1.map((word) => (
                  <span key={word} className="hero-word mr-[0.22em] inline-block will-change-transform">
                    {word}
                  </span>
                ))}
              </span>
              <span className="block overflow-hidden pb-2">
                {HERO_WORDS_LINE_2.map((word, index) => (
                  <span
                    key={word}
                    className={`hero-word mr-[0.22em] inline-block will-change-transform ${
                      index === 0
                        ? 'bg-gradient-to-r from-cyan-soft via-stellar to-violet-soft bg-clip-text text-transparent'
                        : ''
                    }`}
                  >
                    {word}
                  </span>
                ))}
              </span>
            </h1>

            <p className="hero-fade mt-7 max-w-xl text-[15px] leading-relaxed text-[#B8C5DF] sm:text-base lg:text-[17px]">
              An intelligent observatory powered by deep learning, astronomical datasets and the
              science of planetary discovery.
            </p>

            <div className="hero-fade mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link to="/discovery" className="btn-primary group sm:min-w-[220px]">
                Explore the Universe
                <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </Link>
              <Link to="/observatory" className="btn-secondary group sm:min-w-[220px]">
                Launch Observatory
                <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
              </Link>
            </div>

            <div className="hero-fade mt-10 flex flex-wrap items-center gap-x-6 gap-y-3 font-mono text-[9px] uppercase tracking-[0.2em] text-mist/80">
              <span className="flex items-center gap-2">
                <span className="h-1 w-1 rounded-full bg-cyan" /> NASA archive link
              </span>
              <span className="flex items-center gap-2">
                <span className="h-1 w-1 rounded-full bg-violet-soft" /> Plotly light-curve lab
              </span>
              <span className="flex items-center gap-2">
                <span className="h-1 w-1 rounded-full bg-stellar" /> 1D CNN pipeline
              </span>
            </div>
          </div>
        </div>

        {/* Floating render-feed label */}
        <div className="pointer-events-none absolute right-12 top-32 z-10 hidden border-l border-cyan/35 pl-4 xl:block">
          <div className="hud-label text-cyan-soft/80">Render feed // 01</div>
          <div className="mt-2 font-mono text-[10px] uppercase leading-relaxed tracking-[0.18em] text-mist">
            Procedural world
            <br />
            Not to scale
          </div>
          <div className="mt-4 flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.2em] text-mist/60">
            <Sparkles className="h-3 w-3 text-cyan/70" aria-hidden="true" />
            Real-time shader
          </div>
        </div>

        {/* Bottom telemetry rail */}
        <div className="absolute inset-x-0 bottom-0 z-10 border-t border-line/70 bg-[#050711]/45 backdrop-blur-md">
          <div className="mx-auto grid w-full max-w-[1440px] grid-cols-2 items-center gap-4 px-5 py-4 font-mono text-[9px] uppercase tracking-[0.2em] text-mist sm:px-8 lg:grid-cols-4 lg:px-12">
            <div className="flex items-center gap-2.5">
              <span className="h-1.5 w-1.5 animate-pulse-soft rounded-full bg-cyan" />
              Data // NASA Exoplanet Archive
            </div>
            <div className="hidden lg:block">Missions // Kepler · TESS</div>
            <div className="hidden lg:block">Field // RA 19h 16m · DEC +44° 52′</div>
            <a
              href="#modules"
              className="flex items-center justify-end gap-2 text-frost/80 transition-colors hover:text-cyan"
            >
              Scroll to explore
              <ChevronDown className="h-3.5 w-3.5 animate-bounce" aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>

      {/* Modules */}
      <section id="modules" className="relative border-t border-line">
        <div className="grid-backdrop pointer-events-none absolute inset-0 opacity-50" aria-hidden="true" />
        <div className="relative mx-auto w-full max-w-[1440px] px-5 py-20 sm:px-8 lg:px-12 lg:py-28">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.6, ease: 'easeOut' }}
            className="mb-12 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between"
          >
            <div className="max-w-2xl">
              <div className="mb-3 flex items-center gap-3">
                <span className="h-px w-8 bg-gradient-to-r from-cyan to-transparent" aria-hidden="true" />
                <span className="hud-label text-cyan-soft/80">Observatory modules</span>
              </div>
              <h2 className="font-display text-3xl font-medium leading-[1.05] tracking-[-0.03em] text-frost sm:text-5xl">
                One platform. From raw light to candidate world.
              </h2>
            </div>
            <p className="max-w-md text-sm leading-relaxed text-mist">
              Five connected workspaces cover the full path of a transit search: explore known
              worlds, analyse observations, check an AI signal and watch the mission status.
            </p>
          </motion.div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
            {MODULES.map((module, index) => {
              const Icon = module.icon;
              const span = index === 0 || index === 1 ? 'xl:col-span-3' : 'xl:col-span-2';
              return (
                <motion.div
                  key={module.code}
                  initial={{ opacity: 0, y: 22 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.5, delay: index * 0.06, ease: 'easeOut' }}
                  className={span}
                >
                  <Link
                    to={module.to}
                    className="panel group flex h-full flex-col p-6 transition-all duration-300 hover:border-cyan/35 hover:shadow-[0_0_46px_-22px_rgba(53,223,255,0.5)] sm:p-7"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <span className="flex h-11 w-11 items-center justify-center border border-cyan/25 bg-cyan/[0.055] text-cyan transition-colors group-hover:border-cyan/55">
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <span className="font-mono text-[11px] tracking-[0.24em] text-mist">
                          MODULE {module.code}
                        </span>
                      </div>
                      <ArrowUpRight className="h-4 w-4 text-mist/50 transition-all duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-cyan" aria-hidden="true" />
                    </div>
                    <h3 className="mt-7 font-display text-2xl font-medium tracking-tight text-frost transition-colors group-hover:text-cyan-soft">
                      {module.title}
                    </h3>
                    <p className="mt-3 max-w-lg text-sm leading-relaxed text-mist">{module.description}</p>
                    <div className="mt-auto flex items-center justify-between pt-7">
                      <Badge tone={index === 1 ? 'violet' : index === 2 ? 'amber' : 'muted'}>{module.tag}</Badge>
                      <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-mist transition-colors group-hover:text-cyan">
                        Open module →
                      </span>
                    </div>
                  </Link>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Pipeline */}
      <section className="relative border-t border-line bg-[#04060f]/70">
        <div className="mx-auto w-full max-w-[1440px] px-5 py-20 sm:px-8 lg:px-12 lg:py-28">
          <div className="grid gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.3 }}
              transition={{ duration: 0.6, ease: 'easeOut' }}
            >
              <div className="mb-3 flex items-center gap-3">
                <span className="h-px w-8 bg-gradient-to-r from-violet-soft to-transparent" aria-hidden="true" />
                <span className="hud-label text-violet-soft/90">Scientific method</span>
              </div>
              <h2 className="font-display text-3xl font-medium leading-[1.05] tracking-[-0.03em] text-frost sm:text-5xl">
                Evidence first.
                <br />
                Predictions stay candidates.
              </h2>
              <p className="mt-6 max-w-md text-sm leading-relaxed text-mist">
                EXOPULSE separates classical signal detection, archive data and neural
                classification. Each output shows its source. If no trained model is present, the
                AI screen says DEMO MODE and never pretends otherwise.
              </p>
              <div className="mt-8 flex items-start gap-3 border border-cyan/20 bg-cyan/[0.035] p-4">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-cyan" aria-hidden="true" />
                <p className="text-[13px] leading-relaxed text-[#B8C5DF]">
                  A model score is a statistical signal, not a discovery. Confirmation requires
                  independent follow-up observation.
                </p>
              </div>
            </motion.div>

            <div className="grid gap-3 sm:grid-cols-2">
              {PIPELINE.map((item, index) => (
                <motion.div
                  key={item.step}
                  initial={{ opacity: 0, y: 18 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.3 }}
                  transition={{ duration: 0.45, delay: index * 0.07 }}
                  className="panel-quiet relative p-5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] tracking-[0.22em] text-violet-soft">STEP {item.step}</span>
                    <span className="h-1.5 w-1.5 rounded-full bg-violet/70" aria-hidden="true" />
                  </div>
                  <h3 className="mt-5 font-display text-xl font-medium text-frost">{item.title}</h3>
                  <p className="mt-2 text-[13px] leading-relaxed text-mist">{item.text}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Closing CTA */}
      <section className="relative overflow-hidden border-t border-line">
        <div
          className="pointer-events-none absolute inset-0 opacity-80"
          style={{
            background:
              'radial-gradient(700px 360px at 78% 50%, rgba(121,91,255,0.22), transparent 65%), radial-gradient(620px 320px at 18% 40%, rgba(53,223,255,0.12), transparent 65%)',
          }}
          aria-hidden="true"
        />
        <div className="relative mx-auto flex w-full max-w-[1440px] flex-col items-start gap-8 px-5 py-20 sm:px-8 lg:flex-row lg:items-end lg:justify-between lg:px-12 lg:py-28">
          <div className="max-w-2xl">
            <div className="hud-label mb-4 text-cyan-soft/80">The search beyond stars</div>
            <h2 className="font-display text-3xl font-medium leading-[1.02] tracking-[-0.03em] text-frost sm:text-5xl lg:text-6xl">
              Ready to look deeper?
            </h2>
            <p className="mt-5 max-w-xl text-sm leading-relaxed text-mist sm:text-base">
              Open the light curve lab, load the synthetic sample and follow a transit signal from
              raw brightness to a candidate summary.
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Link to="/light-curve" className="btn-primary">
              Open Light Curve Lab
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link to="/mission-control" className="btn-secondary">
              Enter Mission Control
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
