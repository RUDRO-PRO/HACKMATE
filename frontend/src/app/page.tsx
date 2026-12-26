'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ClipboardCheck, LayoutDashboard, Trophy, QrCode, SlidersHorizontal, LockKeyhole, ChevronDown, Plus, ArrowUpRight } from 'lucide-react';

interface SpecMetric {
  glyph: string;
  target: number;
  suffix: string;
  decimals: number;
  label: string;
  delay: string;
}

const SPEC_METRICS: SpecMetric[] = [
  { glyph: '<', target: 5, suffix: ' Rounds', decimals: 0, label: 'Weighted Multi-Round', delay: '0.5s' },
  { glyph: '+', target: 500, suffix: ' Teams', decimals: 0, label: 'Per CSV import', delay: '0.58s' },
  { glyph: '*', target: 30, suffix: 's', decimals: 0, label: 'Max Browser Voice Note', delay: '0.66s' },
  { glyph: '#', target: 6, suffix: '-Char', decimals: 0, label: 'Team PIN', delay: '0.74s' },
];

const NAV_LINKS = [
  { href: '#features', label: 'Features' },
  { href: '#workflow', label: 'How it works' },
  { href: '#portals', label: 'Portals' },
  { href: '#faq', label: 'FAQ' },
];

function HackMateMark() {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="h-[72%] w-[72%] object-contain"
    >
      <path
        d="M20 19V45M20 32H33"
        stroke="#000000"
        strokeWidth="5.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M31.5 36.5L37.5 44L46 20.5"
        stroke="#000000"
        strokeWidth="5.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ScorePreview() {
  const [final, setFinal] = useState(false);
  const scores = final ? [94, 88, 91] : [82, 76, 85];
  return (
    <div className="hm-score">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h3 className="font-medium">Sample scorecard</h3>
        <div className="hm-switch" role="group" aria-label="Preview round">
          {['Round 1', 'Final'].map((name, i) => (
            <button key={name} aria-pressed={final === Boolean(i)} onClick={() => setFinal(Boolean(i))}>{name}</button>
          ))}
        </div>
      </div>
      <div aria-live="polite" aria-atomic="true">
        {['Innovation', 'Execution', 'Presentation'].map((label, i) => (
          <div key={label} className="mt-6">
            <div className="mb-2 flex justify-between text-sm"><span>{label}</span><strong>{scores[i]}/100</strong></div>
            <div className="hm-track"><span style={{ width: scores[i] + '%' }} /></div>
          </div>
        ))}
        <p key={String(final)} className="mt-6 border-t border-white/10 pt-4 text-sm leading-6 text-secondary">
          {final ? '“The live demo made the impact clear. Next, test it with a larger group.”' : '“Strong concept. Show us the full user journey in your next demo.”'}
        </p>
      </div>
    </div>
  );
}

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [counts, setCounts] = useState<string[]>(() =>
    SPEC_METRICS.map((m) => `${m.target}${m.suffix}`),
  );
  const statsRef = useRef<HTMLDivElement>(null);
  const animatedRef = useRef(false);

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const video = document.querySelector<HTMLVideoElement>('.hm-bg-video');
    const syncVideo = () => {
      if (motion.matches) video?.pause();
      else video?.play().catch(() => {});
    };
    syncVideo();
    motion.addEventListener('change', syncVideo);
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('hm-visible');
        observer.unobserve(entry.target);
      }
    });
    document.querySelectorAll('.hm-story section, .hm-story article, .hm-story li, .hm-story footer').forEach(node => observer.observe(node));
    return () => {
      observer.disconnect();
      motion.removeEventListener('change', syncVideo);
    };
  }, []);

  // Mobile sheet listeners (Escape + resize > 720px)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    const onResize = (): void => {
      if (window.innerWidth > 720) setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // Count-up stat numbers once when visible
  useEffect(() => {
    const el = statsRef.current;
    if (!el || animatedRef.current) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const formatVal = (val: number, metric: SpecMetric): string =>
      `${val.toFixed(metric.decimals)}${metric.suffix}`;

    if (reducedMotion) {
      animatedRef.current = true;
      setCounts(SPEC_METRICS.map((m) => formatVal(m.target, m)));
      return;
    }

    let rafIds: number[] = [];
    let timers: ReturnType<typeof setTimeout>[] = [];

    const startCounting = (): void => {
      if (animatedRef.current) return;
      animatedRef.current = true;

      SPEC_METRICS.forEach((metric, i) => {
        if (metric.label === 'Team PIN') return;
        const delayMs = 480 + i * 90;
        const durationMs = 1500 + i * 80;
        const timer = setTimeout(() => {
          const startedAt = performance.now();
          const tick = (now: number): void => {
            const elapsed = Math.max(0, Math.min(1, (now - startedAt) / durationMs));
            const eased = 1 - Math.pow(1 - elapsed, 3);
            const currentVal = Math.max(1, Math.min(metric.target, metric.target * eased));
            setCounts((prev) => {
              const next = [...prev];
              next[i] = formatVal(currentVal, metric);
              return next;
            });
            if (elapsed < 1) {
              rafIds[i] = requestAnimationFrame(tick);
            } else {
              setCounts((prev) => {
                const next = [...prev];
                next[i] = formatVal(metric.target, metric);
                return next;
              });
            }
          };
          rafIds[i] = requestAnimationFrame(tick);
        }, delayMs);
        timers.push(timer);
      });
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          startCounting();
          observer.disconnect();
        }
      },
      { threshold: 0.25 },
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      timers.forEach(clearTimeout);
      rafIds.forEach((id) => cancelAnimationFrame(id));
    };
  }, []);

  return (
    <>
    <div className="hm-page">
      {/* Full-Bleed CloudFront Background Video */}
      <div className="hm-bg" aria-hidden="true">
        <video className="hm-bg-video" muted loop playsInline>
          <source
            src="https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260809_012548_ef22562c-c0ae-4816-ad9d-f8922af4e6a7.mp4"
            type="video/mp4"
          />
        </video>
        <div className="hm-bg-scrim" />
        <svg className="hm-wave" viewBox="0 0 1440 800" preserveAspectRatio="none" fill="none">
          <defs>
            <linearGradient id="spectrum">
              <stop stopColor="#fff" /><stop offset=".5" stopColor="#fff" stopOpacity=".12" /><stop offset="1" stopColor="#fff" />
            </linearGradient>
          </defs>
          <g stroke="url(#spectrum)">
            {Array.from({ length: 38 }, (_, i) => (
              <path key={i} d={`M-80 ${180+i*8} C310 ${850-i*10} 570 ${470+i*6} 840 ${550-i*2} S1270 ${120+i*12} 1520 ${360-i*6}`} />
            ))}
          </g>
        </svg>
      </div>

      {/* 1) Header (Desktop Centered Row / Mobile Logo + Burger) */}
      <header className="hm-header-anim relative z-20 w-full shrink-0">
        {/* Desktop Header */}
        <div className="mx-auto hidden w-full max-w-[720px] items-center justify-center gap-[clamp(18px,2.8vw,28px)] min-[721px]:flex">
          <Link
            href="/"
            aria-label="HackMate Home"
            className="grid h-[clamp(40px,4.4vw,46px)] w-[clamp(40px,4.4vw,46px)] shrink-0 place-items-center rounded-full bg-white shadow-nav transition-transform hover:scale-[1.04]"
          >
            <HackMateMark />
          </Link>

          <nav
            aria-label="Primary navigation"
            className="flex h-[clamp(44px,5.2vw,48px)] max-w-[430px] flex-1 items-center justify-around rounded-full bg-white px-2 shadow-nav"
          >
            {NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="hm-nav-link"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <Link
            href="/login"
            className="inline-flex h-[clamp(44px,5.2vw,48px)] shrink-0 items-center justify-center rounded-full bg-pill-dark px-5 text-[clamp(13px,1.4vw,14.5px)] font-medium text-[#c8c8c8] shadow-nav transition-all hover:-translate-y-px hover:bg-pill-hover hover:text-white"
          >
            Sign in
          </Link>
        </div>

        {/* Mobile Header (<= 720px) */}
        <div className="flex w-full items-center justify-between min-[721px]:hidden">
          <Link
            href="/"
            aria-label="HackMate Home"
            className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white shadow-nav"
          >
            <HackMateMark />
          </Link>

          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-sheet"
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMenuOpen((prev) => !prev)}
            className={`relative z-40 flex h-12 w-12 shrink-0 flex-col items-center justify-center gap-[5px] rounded-full shadow-nav transition-colors ${
              menuOpen ? 'bg-white' : 'bg-pill-dark'
            }`}
          >
            <span
              className={`block h-[1.5px] w-[18px] transition-all duration-200 ${
                menuOpen ? 'translate-y-[6.5px] rotate-45 bg-black' : 'bg-white'
              }`}
            />
            <span
              className={`block h-[1.5px] w-[18px] transition-opacity duration-200 ${
                menuOpen ? 'opacity-0 bg-black' : 'opacity-100 bg-white'
              }`}
            />
            <span
              className={`block h-[1.5px] w-[18px] transition-all duration-200 ${
                menuOpen ? '-translate-y-[6.5px] -rotate-45 bg-black' : 'bg-white'
              }`}
            />
          </button>
        </div>
      </header>

      {/* Mobile White Sheet Menu Overlay */}
      {menuOpen && (
        <div
          id="mobile-nav-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          onClick={() => setMenuOpen(false)}
          className="hm-overlay-in fixed inset-0 z-30 bg-black/62 px-3.5 pt-[76px] backdrop-blur-[6px] min-[721px]:hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="hm-menu-in mx-auto w-full max-w-[400px] rounded-[28px] bg-white px-[18px] pb-5 pt-[22px] shadow-[0_20px_60px_rgba(0,0,0,0.45)]"
          >
            <nav className="flex flex-col gap-1">
              {NAV_LINKS.map(item => <a key={item.href} href={item.href} onClick={() => setMenuOpen(false)} className="hm-sheet-link">{item.label}</a>)}
              <Link href="/" onClick={() => setMenuOpen(false)} className="hm-sheet-link is-active">
                Home
              </Link>
              <Link href="/login" onClick={() => setMenuOpen(false)} className="hm-sheet-link">
                Organizer Console
              </Link>
              <Link href="/judge/login" onClick={() => setMenuOpen(false)} className="hm-sheet-link">
                Judge &amp; Mentor Portal
              </Link>
              <Link href="/team/login" onClick={() => setMenuOpen(false)} className="hm-sheet-link">
                Team Scorecard
              </Link>
            </nav>

            <Link
              href="/login"
              onClick={() => setMenuOpen(false)}
              className="mt-4 flex h-12 w-full items-center justify-center rounded-full bg-pill-dark text-sm font-semibold text-white transition-colors hover:bg-pill-hover"
            >
              Sign in
            </Link>
          </div>
        </div>
      )}

      {/* 2) Hero (Centered Vertical Stack) */}
      <main className="hm-hero-tight relative z-10 flex w-full max-w-[900px] flex-1 flex-col items-center justify-center text-center">
        {/* Role Rings + Monochrome Pill (Honest HackMate Portals) */}
        <div
          className="hm-trust hm-anim mb-[clamp(16px,2.5vh,26px)] inline-flex items-center"
          style={{ '--d': '0.05s' } as React.CSSProperties}
        >
          <span className="hm-trust-ring hm-trust-ring-1 z-[1]">
            <span className="grid h-full w-full place-items-center rounded-full bg-white text-[#111]">
              <LayoutDashboard size={13} strokeWidth={2.2} />
            </span>
          </span>
          <span className="hm-trust-ring hm-trust-ring-overlap hm-trust-ring-2 z-[2]">
            <span className="grid h-full w-full place-items-center rounded-full bg-white text-[#111]">
              <ClipboardCheck size={13} strokeWidth={2.2} />
            </span>
          </span>
          <span className="hm-trust-ring hm-trust-ring-overlap hm-trust-ring-3 z-[4]">
            <span className="grid h-full w-full place-items-center rounded-full bg-white text-[#111]">
              <Trophy size={13} strokeWidth={2.2} />
            </span>
          </span>
          <span className="hm-trust-pill">Organizers · Judges · Mentors · Teams</span>
        </div>

        {/* Dot-Matrix Headline (Solid White) */}
        <h1 className="hm-headline">
          <span className="hm-headline-line hm-headline-line-1">Judging</span>
          <span className="hm-headline-line hm-headline-line-2">Designed To Flow</span>
        </h1>

        {/* Subhead */}
        <p
          className="hm-anim mt-[clamp(14px,2.2vh,22px)] max-w-[min(520px,92%)] text-[clamp(15px,calc(1.55vw+2pt),19px)] font-normal leading-[1.55] text-[#d0d0d0] opacity-80"
          style={{ '--d': '0.28s' } as React.CSSProperties}
        >
          Scan table QR codes, score projects across rounds and give every team a private scorecard and certificates.
        </p>

        {/* Primary White Glow CTA + Hardware Portal Links */}
        <div
          className="hm-cta-anim mt-[clamp(20px,3vh,30px)] flex flex-wrap items-center justify-center gap-3"
          style={{ '--d': '0.4s' } as React.CSSProperties}
        >
          <Link
            href="/login"
            className="inline-flex items-center justify-center rounded-full bg-white px-[clamp(22px,3vw,28px)] py-[clamp(11px,1.6vh,13px)] text-[clamp(13.5px,1.5vw,14.5px)] font-semibold text-black shadow-cta transition-all hover:-translate-y-0.5 hover:scale-[1.02] hover:shadow-cta-hover"
          >
            Create a hackathon
          </Link>
          <Link
            href="/judge/login"
            className="inline-flex items-center justify-center rounded-full border border-white/25 bg-pill-dark px-5 py-[clamp(10px,1.5vh,12px)] text-[clamp(13px,1.4vw,14px)] font-medium text-[#d0d0d0] shadow-nav transition-all hover:-translate-y-px hover:border-white/45 hover:bg-pill-hover hover:text-white"
          >
            Judge &amp; Mentor
          </Link>
          <Link
            href="/team/login"
            className="inline-flex items-center justify-center rounded-full border border-white/25 bg-pill-dark px-5 py-[clamp(10px,1.5vh,12px)] text-[clamp(13px,1.4vw,14px)] font-medium text-[#d0d0d0] shadow-nav transition-all hover:-translate-y-px hover:border-white/45 hover:bg-pill-hover hover:text-white"
          >
            Team Scorecard
          </Link>
        </div>
      </main>

      {/* 3) Stats Footer (4 Architecture Metrics) */}
      <div
        ref={statsRef}
        className="relative z-10 grid w-full max-w-[920px] shrink-0 grid-cols-2 gap-x-6 gap-y-4 min-[721px]:grid-cols-4"
      >
        {SPEC_METRICS.map((metric, idx) => (
          <div
            key={metric.label}
            className="hm-anim flex flex-col items-center text-center"
            style={{ '--d': metric.delay } as React.CSSProperties}
          >
            <span className="font-display text-[clamp(22px,3vw,33px)] leading-none text-white" aria-hidden="true">
              {metric.glyph}
            </span>
            <p data-metric={metric.label} className="tabular-num mt-1.5 font-sans text-[clamp(18px,2.2vw,26px)] font-medium tracking-[-0.025em] text-white">
              {counts[idx]}
            </p>
            <p className="mt-0.5 text-[clamp(11px,1.2vw,12.5px)] font-normal text-muted">
              {metric.label}
            </p>
          </div>
        ))}
      </div>
    </div>
    <div className="hm-story">
    <div className="mx-auto max-w-6xl px-6 text-white sm:px-12">
      <a href="#features" className="hm-explore">Explore HackMate <ChevronDown size={16} /></a>
      <section id="features" className="border-b border-outline py-20">
        <div className="grid items-center gap-10 md:grid-cols-2">
          <div>
            <span className="hm-kicker">Team feedback</span>
            <h2 className="text-4xl font-semibold tracking-tight sm:text-5xl">Every team deserves <span>more than a rank.</span></h2>
            <p className="mt-5 max-w-md text-lg leading-8 text-secondary">See scores by round, compare with the top three and take the judges’ feedback into your next build.</p>
          </div>
          <ScorePreview />
        </div>
        <div className="mt-12 grid gap-5 md:grid-cols-3">
          {[
            { Icon: QrCode, title: 'Table QR codes', copy: 'Scan a table card to open the right project. Save scores offline and sync when Wi-Fi returns.' },
            { Icon: SlidersHorizontal, title: 'Weighted rounds', copy: 'Set the judging criteria and round weights. Check for missing scores before you publish.' },
            { Icon: LockKeyhole, title: 'Private results', copy: 'Release private scorecards and individual certificates to every team in one step.' },
          ].map(({ Icon, title, copy }) => (
            <article key={title}>
              <Icon size={30} strokeWidth={1.6} />
              <h3 className="mt-6 text-xl font-medium">{title}</h3>
              <p className="mt-3 leading-7 text-muted">{copy}</p>
            </article>
          ))}
        </div>
      </section>
      <section id="workflow" className="grid gap-8 border-b border-outline py-16 md:grid-cols-2">
        <h2 className="text-3xl font-semibold"><span className="hm-kicker">From setup to results</span>How it works</h2>
        <ol className="hm-steps leading-7 text-secondary">
          <li>Import the roster, set the scoring criteria and print the QR cards.</li>
          <li>Judges score each project. Mentors record guidance separately.</li>
          <li>Check for missing evaluations and ask staff to sync before publishing.</li>
          <li>Each team signs in with its team ID and PIN to collect its results.</li>
        </ol>
      </section>
      <section id="portals" className="py-16">
        <h2 className="mb-6 text-3xl font-semibold"><span className="hm-kicker">Portals</span>Access your event</h2>
        {[
          ['/login', 'Organizer', 'Set up an event and publish results'],
          ['/judge/login', 'Judge or mentor', 'Score a project or record a check-in'],
          ['/team/login', 'Team', 'View your scorecard and certificates'],
        ].map(([href, title, copy]) => <Link key={href} href={href!} className="flex items-center justify-between gap-3 border-b border-outline py-5 hover:text-white">
          <div><h3 className="text-xl">{title}</h3><p className="mt-1 text-sm text-muted">{copy}</p></div><ArrowUpRight aria-hidden="true" />
        </Link>)}
      </section>
      <section id="faq" className="grid gap-8 pb-16 md:grid-cols-2">
        <h2 className="text-3xl font-semibold"><span className="hm-kicker">FAQ</span>Frequently asked questions</h2>
        <div>{[
          ['What if the venue loses internet?', 'Sign in and load the judging workspace while online. Keep the same browser and device, reconnect and confirm the queue is empty before the round closes.'],
          ['Can other teams see our feedback?', 'Each team uses its own credentials. The scorecard compares your work with an anonymous top-three average.'],
          ['How do I correct a certificate?', 'Ask your organizer to update your name in the saved roster. Refresh the team portal and download the corrected file.'],
          ['Does AI decide the rankings?', 'No. Rankings come from the recorded scores and event settings. AI can help summarize the feedback.'],
        ].map(([question, answer]) => <details key={question} className="border-b border-outline py-4">
          <summary className="cursor-pointer font-medium">{question}<Plus size={18} aria-hidden="true" /></summary><p className="py-3 leading-7 text-muted">{answer}</p>
        </details>)}</div>
      </section>
      <footer className="border-t border-outline py-10">
        <div className="flex flex-wrap items-center justify-between gap-6"><h2 className="text-2xl font-semibold">Ready to host?</h2><Link className="btn-primary" href="/login">Create a hackathon</Link></div>
        <nav aria-label="Footer" className="mt-10 flex flex-wrap gap-x-6 gap-y-3 text-sm text-secondary">
          <span>© HackMate</span><a href="#features">Features</a><a href="#portals">Portals</a>
          <a href="https://github.com/RUDRO-PRO/HACKMATE#readme">Documentation</a>
          <a href="https://github.com/RUDRO-PRO/HACKMATE">GitHub</a>
          <a href="https://github.com/RUDRO-PRO/HACKMATE/issues">Report an issue</a>
          <Link href="/privacy">Privacy</Link><Link href="/terms">Terms of use</Link>
        </nav>
      </footer>
    </div>
    </div>
    </>
  );
}
