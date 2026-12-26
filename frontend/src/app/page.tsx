'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  ClipboardCheck,
  KeyRound,
  LayoutDashboard,
  Plus,
  Scale,
  Trophy,
  WifiOff,
  Zap,
} from 'lucide-react';
import ScrollReveal from '@/components/ScrollReveal';
import HackMateLogo from '@/components/HackMateLogo';
import { HowItWorksShowcase } from '@/components/LandingInteractive';
import {
  BlueprintCrosshairs,
  HeroBenefitBar,
  HeroInteractiveCanvas,
} from '@/components/LandingTopSections';
import {
  BuiltForEveryRoleSection,
  HackMateShuffleWordmark,
} from '@/components/LandingRoleAndWordmark';

const NAV_LINKS = [
  { href: '#features', id: 'features', label: 'Features' },
  { href: '#workflow', id: 'workflow', label: 'How it works' },
  { href: '#portals', id: 'portals', label: 'Portals' },
  { href: '#faq', id: 'faq', label: 'FAQ' },
] as const;

const FAQ_ITEMS = [
  [
    'What if the venue loses internet?',
    'Sign in and load the judging workspace while online. Keep the same browser and device, reconnect and confirm the queue is empty before the round closes.',
  ],
  [
    'Can other teams see our feedback?',
    'Each team uses its own credentials. The scorecard compares your work with an anonymous top-three average.',
  ],
  [
    'How do I correct a certificate?',
    'Ask your organizer to update your name in the saved roster. Refresh the team portal and download the corrected file.',
  ],
  [
    'Does AI decide the rankings?',
    'No. Rankings come from the recorded scores and event settings. AI can help summarize the feedback.',
  ],
] as const;

type FooterTickerSeg = { text: string; highlight?: boolean };

const FOOTER_TICKER_ITEMS: ReadonlyArray<{ id: string; segments: ReadonlyArray<FooterTickerSeg> }> = [
  {
    id: 'offline',
    segments: [
      { text: 'ZERO DROPPED SCORES WITH ' },
      { text: 'OFFLINE-FIRST', highlight: true },
      { text: ' SYNC' },
    ],
  },
  {
    id: 'z-score',
    segments: [
      { text: 'FAIR RANKINGS VIA ' },
      { text: 'Z-SCORE', highlight: true },
      { text: ' NORMALIZATION' },
    ],
  },
  {
    id: 'voice',
    segments: [
      { text: 'CAPTURE ' },
      { text: '30s VOICE', highlight: true },
      { text: ' JUDGE NOTES IN-BROWSER' },
    ],
  },
  {
    id: 'live-floor',
    segments: [
      { text: 'REAL-TIME ' },
      { text: 'LIVE FLOOR', highlight: true },
      { text: ' COVERAGE ALERTS' },
    ],
  },
  {
    id: 'pins',
    segments: [{ text: 'ENCRYPTED 6-CHAR PINS & PRIVATE TEAM CERTIFICATES' }],
  },
];

function HackMateMark() {
  return <HackMateLogo size={32} />;
}

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [activeSection, setActiveSection] = useState<string>('');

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

  // Track active navbar section while scrolling
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const ids = NAV_LINKS.map((l) => l.id);
    const sections = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => el !== null);
    if (!sections.length) return;

    const visibleRatios = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          visibleRatios.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0);
        });
        let bestId = '';
        let bestRatio = 0;
        ids.forEach((id) => {
          const r = visibleRatios.get(id) ?? 0;
          if (r > bestRatio) {
            bestRatio = r;
            bestId = id;
          }
        });
        setActiveSection(bestRatio > 0 ? bestId : '');
      },
      { rootMargin: '-25% 0px -45% 0px', threshold: [0, 0.15, 0.4, 0.7] },
    );

    sections.forEach((sec) => observer.observe(sec));
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div className="hm-page">
        <HeroInteractiveCanvas />
        <BlueprintCrosshairs />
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
                  data-active={activeSection === item.id ? 'true' : undefined}
                  className="hm-nav-link"
                >
                  {item.label}
                </Link>
              ))}
            </nav>

            <Link
              href="/login"
              className="neo-signin inline-flex h-[clamp(44px,5.2vw,48px)] shrink-0 items-center justify-center rounded-full border-2 border-[#111111] bg-[#F15A14] px-5 text-[clamp(13px,1.4vw,14.5px)] font-semibold text-[#111111] shadow-nav transition-all hover:bg-[#111111] hover:text-[#FAF9F5]"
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
            className="hm-overlay-in overflow-y-auto pb-6 fixed inset-0 z-30 bg-black/60 px-3.5 pt-[76px] min-[721px]:hidden"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="hm-menu-in mx-auto w-full max-w-[400px] rounded-[28px] bg-white px-[18px] pb-5 pt-[22px] neo-card"
            >
              <nav className="flex flex-col gap-1">
                {NAV_LINKS.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={() => setMenuOpen(false)}
                    className="hm-sheet-link"
                  >
                    {item.label}
                  </a>
                ))}
                <Link href="/" onClick={() => setMenuOpen(false)} className="hm-sheet-link is-active">
                  Home
                </Link>
                <Link href="/login" onClick={() => setMenuOpen(false)} className="hm-sheet-link">
                  Organizer Console
                </Link>
                <Link
                  href="/judge/login"
                  onClick={() => setMenuOpen(false)}
                  className="hm-sheet-link"
                >
                  Judge &amp; Mentor Portal
                </Link>
                <Link
                  href="/team/login"
                  onClick={() => setMenuOpen(false)}
                  className="hm-sheet-link"
                >
                  Team Scorecard
                </Link>
              </nav>

              <Link
                href="/login"
                onClick={() => setMenuOpen(false)}
                className="mt-4 h-12 w-full btn-primary hover:bg-[#111111] hover:text-[#FAF9F5]"
              >
                Sign in
              </Link>
            </div>
          </div>
        )}

        {/* 2) Compact Single-Viewport Architectural Blueprint Hero */}
        <main className="hm-hero-tight relative z-10 flex w-full max-w-4xl flex-1 flex-col items-center justify-center py-10 text-center">
          {/* Eyebrow Pill */}
          <div
            className="hm-hero-enter mb-5 inline-flex items-center gap-2 rounded-full border-2 border-[#111111] bg-[#111111] px-4 py-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#FAF9F5] shadow-[2px_2px_0px_#111111] sm:text-xs"
            style={{ '--d': '0.04s' } as React.CSSProperties}
          >
            <span
              aria-hidden="true"
              className="size-2 rounded-full bg-[#F15A14] animate-pulse motion-reduce:animate-none"
            />
            <span>Zero-Chaos Hackathon OS</span>
          </div>

          {/* Headline */}
          <h1 className="hm-headline">
            <span
              className="hm-headline-line hm-headline-line-1 hm-hero-enter text-[#111111]"
              style={{ '--d': '0.1s' } as React.CSSProperties}
            >
              Judging
            </span>
            <span
              className="hm-headline-line hm-headline-line-2 hm-hero-enter"
              style={{ '--d': '0.18s' } as React.CSSProperties}
            >
              Designed To Flow.
            </span>
          </h1>

          {/* Subtitle */}
          <p
            className="hm-hero-enter mt-5 max-w-[700px] text-[15px] font-medium leading-[1.6] text-[#44403C] sm:text-[17px]"
            style={{ '--d': '0.26s' } as React.CSSProperties}
          >
            Offline-first judging, Z-score fairness, and instant certificates—built for live hackathon floors.
          </p>

          {/* Clean 2-CTA Pair */}
          <div
            className="hm-hero-enter mt-8 flex flex-wrap items-center justify-center gap-3.5"
            style={{ '--d': '0.36s' } as React.CSSProperties}
          >
            <Link
              href="/login"
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg border-2 border-[#111111] bg-[#F15A14] px-6 py-3 font-mono text-xs font-extrabold uppercase tracking-[0.06em] text-[#111111] shadow-[3px_3px_0px_#111111] transition-[transform,background-color,color,box-shadow] duration-150 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#111111] hover:text-[#FAF9F5] hover:shadow-[4px_4px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_#111111] sm:text-sm"
            >
              Create a hackathon
              <ArrowRight size={15} strokeWidth={2.5} aria-hidden="true" />
            </Link>
            <Link
              href="/judge/login"
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-6 py-3 font-mono text-xs font-extrabold uppercase tracking-[0.06em] text-[#111111] shadow-[3px_3px_0px_#111111] transition-[transform,background-color,color,box-shadow] duration-150 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#111111] hover:text-[#FAF9F5] hover:shadow-[4px_4px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_#111111] sm:text-sm"
            >
              Enter venue pass
            </Link>
          </div>
        </main>

        <HeroBenefitBar />
      </div>

      <div className="hm-story">
        {/* Interactive Role Switcher */}
        <BuiltForEveryRoleSection />

        {/* Interactive 4-Step How it works Showcase */}
        <HowItWorksShowcase />

        {/* Portals + FAQ + Closing CTA Banner + Footer */}
        <div className="mx-auto max-w-6xl px-6 text-[#111111] sm:px-12">
          <section id="portals" className="border-b-2 border-[#111111]/15 py-20">
            <ScrollReveal>
              <span className="hm-kicker">Portals</span>
              <h2 className="text-4xl font-extrabold tracking-tight text-[#111111] sm:text-5xl">
                Access your event
              </h2>
            </ScrollReveal>

            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {/* Card 1: Organizer */}
              <ScrollReveal delay={0} className="h-full">
                <Link
                  href="/login"
                  className="group flex h-full flex-col overflow-hidden rounded-xl border-2 border-[#111111] bg-[#FFFFFF] text-[#111111] shadow-[5px_5px_0px_#111111] transition-[transform,box-shadow] duration-150 hover:-translate-y-1.5 hover:shadow-[7px_7px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0px_#111111]"
                >
                  <div className="flex items-center justify-between border-b-2 border-[#111111] bg-[#F15A14] px-5 py-3.5">
                    <span className="rounded border border-[#111111] bg-[#FAF9F5] px-2 py-0.5 font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#111111]">
                      Organizer Console
                    </span>
                    <span className="grid size-9 place-items-center rounded-lg border-2 border-[#111111] bg-[#FFFFFF] text-[#111111]">
                      <LayoutDashboard size={18} strokeWidth={2.1} aria-hidden="true" />
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-6">
                    <div>
                      <h3 className="text-2xl font-extrabold text-[#111111]">Organizer</h3>
                      <p className="mt-2 text-sm leading-6 text-[#57534E]">
                        Set up an event and publish results
                      </p>
                    </div>
                    <div className="mt-6">
                      <p className="mb-2.5 border-t border-[#111111]/10 pt-3 font-mono text-[11px] font-bold uppercase tracking-[0.05em] text-[#57534E]">
                        Needs: Email &amp; password
                      </p>
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase tracking-[0.06em] text-[#111111]">
                        Launch console
                        <ArrowUpRight
                          size={16}
                          className="transition-transform duration-150 group-hover:translate-x-1 group-hover:-translate-y-1"
                          aria-hidden="true"
                        />
                      </span>
                    </div>
                  </div>
                </Link>
              </ScrollReveal>

              {/* Card 2: Judge or mentor */}
              <ScrollReveal delay={90} className="h-full">
                <Link
                  href="/judge/login"
                  className="group flex h-full flex-col justify-between rounded-xl border-2 border-[#111111] bg-[#FFFFFF] p-6 text-[#111111] shadow-[5px_5px_0px_#111111] transition-[transform,box-shadow] duration-150 hover:-translate-y-1.5 hover:shadow-[7px_7px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0px_#111111]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="grid size-10 place-items-center rounded-lg border-2 border-[#111111] bg-[#FAF9F5] text-[#111111]">
                        <ClipboardCheck size={19} strokeWidth={2.1} aria-hidden="true" />
                      </span>
                      <span className="rounded bg-[#111111] px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#FAF9F5]">
                        Offline ready
                      </span>
                    </div>
                    <h3 className="mt-6 text-2xl font-extrabold text-[#111111]">Judge or mentor</h3>
                    <p className="mt-2 text-sm leading-6 text-[#57534E]">
                      Score a project or record a check-in
                    </p>
                  </div>
                  <div className="mt-6">
                    <p className="mb-2.5 border-t border-[#111111]/10 pt-3 font-mono text-[11px] font-bold uppercase tracking-[0.05em] text-[#57534E]">
                      Needs: 6-char PIN or desk QR
                    </p>
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase tracking-[0.06em] text-[#111111]">
                      Open floor pass
                      <ArrowUpRight
                        size={16}
                        className="text-[#F15A14] transition-transform duration-150 group-hover:translate-x-1 group-hover:-translate-y-1"
                        aria-hidden="true"
                      />
                    </span>
                  </div>
                </Link>
              </ScrollReveal>

              {/* Card 3: Team */}
              <ScrollReveal delay={180} className="h-full">
                <Link
                  href="/team/login"
                  className="group flex h-full flex-col justify-between rounded-xl border-2 border-[#111111] bg-[#111111] p-6 text-[#FAF9F5] shadow-[5px_5px_0px_#F15A14] transition-[transform,box-shadow] duration-150 hover:-translate-y-1.5 hover:shadow-[7px_7px_0px_#F15A14] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0px_#F15A14]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="grid size-10 place-items-center rounded-lg border-2 border-[#F15A14] bg-[#F15A14] text-[#111111]">
                        <Trophy size={19} strokeWidth={2.1} aria-hidden="true" />
                      </span>
                      <span className="rounded bg-[#F15A14] px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#111111]">
                        6-char PIN
                      </span>
                    </div>
                    <h3 className="mt-6 text-2xl font-extrabold text-[#FAF9F5]">Team</h3>
                    <p className="mt-2 text-sm leading-6 text-[#FAF9F5]/80">
                      View your scorecard and certificates
                    </p>
                  </div>
                  <div className="mt-6">
                    <p className="mb-2.5 border-t border-[#FAF9F5]/15 pt-3 font-mono text-[11px] font-bold uppercase tracking-[0.05em] text-[#FAF9F5]/75">
                      Needs: Team ID + 6-char PIN
                    </p>
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs font-extrabold uppercase tracking-[0.06em] text-[#F15A14]">
                      Unlock scorecard
                      <ArrowUpRight
                        size={16}
                        className="transition-transform duration-150 group-hover:translate-x-1 group-hover:-translate-y-1"
                        aria-hidden="true"
                      />
                    </span>
                  </div>
                </Link>
              </ScrollReveal>
            </div>
          </section>

          <section id="faq" className="grid items-start gap-10 py-20 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
            <ScrollReveal>
              <span className="hm-kicker">FAQ</span>
              <h2 className="text-4xl font-extrabold tracking-tight text-[#111111] sm:text-5xl">
                Frequently asked questions
              </h2>

              {/* Field Ops Quick-Card */}
              <div className="neo-card mt-8 overflow-hidden -rotate-1 transition-transform duration-200 hover:rotate-0 motion-reduce:rotate-0">
                <div className="flex items-center justify-between gap-2 border-b-2 border-[#111111] bg-[#111111] px-4 py-2.5">
                  <span className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#FAF9F5]">
                    <span
                      aria-hidden="true"
                      className="size-2 rounded-full bg-[#15803D] animate-pulse motion-reduce:animate-none"
                    />
                    Field Ops // Always Ready
                  </span>
                </div>

                <div className="divide-y-2 divide-[#111111]/10 bg-[#FFFFFF] px-4 py-1">
                  {[
                    { Icon: WifiOff, label: '100% Offline IndexedDB Queue' },
                    { Icon: Scale, label: 'Z-Score Normalized Fairness' },
                    { Icon: KeyRound, label: 'Encrypted 6-Char Venue PINs' },
                  ].map(({ Icon, label }) => (
                    <div key={label} className="flex items-center gap-3 py-3">
                      <span className="grid size-8 shrink-0 place-items-center rounded-md border-2 border-[#111111] bg-[#F15A14] text-[#111111]">
                        <Icon size={15} strokeWidth={2.3} aria-hidden="true" />
                      </span>
                      <span className="font-mono text-xs font-bold text-[#111111]">{label}</span>
                    </div>
                  ))}
                </div>

                <div className="border-t-2 border-[#111111] bg-[#FAF9F5] px-4 py-3.5">
                  <p className="text-xs font-semibold text-[#57534E]">Running a 500-team floor?</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <a
                      href="https://github.com/RUDRO-PRO/HACKMATE#readme"
                      className="neo-btn bg-[#FFFFFF] px-3 py-1.5 font-mono text-xs font-bold text-[#111111] hover:bg-[#111111] hover:text-[#FAF9F5]"
                    >
                      Read Docs
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </a>
                    <a
                      href="https://github.com/RUDRO-PRO/HACKMATE/issues"
                      className="neo-btn bg-[#F15A14] px-3 py-1.5 font-mono text-xs font-bold text-[#111111] hover:bg-[#111111] hover:text-[#FAF9F5]"
                    >
                      Report an issue
                    </a>
                  </div>
                </div>
              </div>
            </ScrollReveal>

            <div className="space-y-3.5">
              {FAQ_ITEMS.map(([question, answer], idx) => {
                const isOpen = openFaq === idx;
                const panelId = `faq-panel-${idx}`;
                return (
                  <ScrollReveal key={question} delay={idx * 60}>
                    <div
                      className={`overflow-hidden rounded-xl border-2 border-[#111111] bg-[#FFFFFF] transition-[transform,box-shadow] duration-150 ${
                        isOpen
                          ? 'shadow-[5px_5px_0px_#111111]'
                          : 'shadow-[2px_2px_0px_#111111] hover:-translate-y-0.5 hover:shadow-[4px_4px_0px_#111111]'
                      }`}
                    >
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => setOpenFaq((curr) => (curr === idx ? null : idx))}
                        className={`flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-[#111111] transition-colors ${
                          isOpen
                            ? 'border-b-2 border-[#111111] bg-[#F15A14] hover:bg-[#F15A14] hover:text-[#111111]'
                            : 'bg-[#FFFFFF] hover:bg-[#FAF9F5] hover:text-[#111111]'
                        }`}
                      >
                        <span className="text-base font-extrabold text-[#111111]">{question}</span>
                        <span
                          aria-hidden="true"
                          className="grid size-8 shrink-0 place-items-center rounded-md border-2 border-[#111111] bg-[#111111] text-[#FAF9F5]"
                        >
                          <Plus
                            size={16}
                            strokeWidth={2.5}
                            className={`transition-transform duration-200 motion-reduce:transition-none ${
                              isOpen ? 'rotate-45' : 'rotate-0'
                            }`}
                          />
                        </span>
                      </button>
                      <div
                        id={panelId}
                        role="region"
                        aria-hidden={!isOpen}
                        className={`grid bg-[#FFFFFF] transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
                          isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                        }`}
                      >
                        <div className="overflow-hidden">
                          <p className="bg-[#FFFFFF] px-5 py-5 text-sm leading-7 text-[#44403C]">
                            {answer}
                          </p>
                        </div>
                      </div>
                    </div>
                  </ScrollReveal>
                );
              })}
            </div>
          </section>

          {/* Closing CTA Banner */}
          <ScrollReveal className="pb-16">
            <section className="hm-cta-banner relative overflow-hidden rounded-2xl border-2 border-[#111111] bg-[#F15A14] p-8 shadow-[6px_6px_0px_#111111] sm:p-12">
              <div className="relative z-10 flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
                <div className="max-w-xl">
                  <span className="inline-block rounded border-2 border-[#111111] bg-[#FAF9F5] px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#111111]">
                    Ready to host?
                  </span>
                  <h2 className="mt-4 text-3xl font-extrabold uppercase leading-[1.08] tracking-tight text-[#111111] sm:text-4xl">
                    Ready to run a chaos-free hackathon?
                  </h2>
                </div>
                <Link
                  href="/login"
                  className="inline-flex shrink-0 items-center gap-2 rounded-lg border-2 border-[#111111] bg-[#111111] px-6 py-4 font-mono text-sm font-extrabold uppercase tracking-[0.05em] text-[#FAF9F5] shadow-[4px_4px_0px_#FAF9F5] transition-[transform,background-color,color,box-shadow] duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:bg-[#FAF9F5] hover:text-[#111111] hover:shadow-[6px_6px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_#111111]"
                >
                  Create a hackathon
                  <ArrowRight size={17} strokeWidth={2.5} aria-hidden="true" />
                </Link>
              </div>
            </section>
          </ScrollReveal>
        </div>

        {/* Interactive Giant HackMate Shuffle Wordmark */}
        <HackMateShuffleWordmark />

        {/* Full-Width Live News Ticker Footer */}
        <footer className="w-full bg-[#FAF9F5]">
          <div className="hm-footer-ticker flex h-11 w-full items-center overflow-hidden border-y-2 border-[#111111] bg-[#111111]">
            <span
              tabIndex={0}
              className="hackwire-tag flex h-full shrink-0 items-center gap-1.5 border-r-2 border-[#111111] bg-[#F15A14] px-3.5 font-mono text-xs font-extrabold tracking-[0.06em] text-[#111111]"
            >
              <Zap size={13} fill="currentColor" strokeWidth={2.2} aria-hidden="true" />
              <span
                aria-hidden="true"
                className="size-2 rounded-full bg-[#111111] animate-pulse motion-reduce:animate-none"
              />
              <span>HACKWIRE</span>
            </span>
            <div className="hackwire-viewport min-w-0 flex-1 overflow-hidden">
              <div className="hackwire-track">
                {[0, 1].map((copy) => (
                  <div
                    key={copy}
                    aria-hidden={copy === 1 ? 'true' : undefined}
                    className="flex shrink-0 items-center whitespace-nowrap font-mono text-xs font-extrabold tracking-[0.09em] text-[#FAF9F5]"
                  >
                    {FOOTER_TICKER_ITEMS.map((item) => (
                      <span key={`${copy}-${item.id}`} className="inline-flex items-center">
                        <span className="inline-flex items-center px-4 transition-colors hover:text-[#F15A14]">
                          {item.segments.map((seg, sIdx) =>
                            seg.highlight ? (
                              <span
                                key={sIdx}
                                className="mx-1 rounded-sm bg-[#F15A14] px-1.5 py-0.5 font-black text-[#111111]"
                              >
                                {seg.text}
                              </span>
                            ) : (
                              <span key={sIdx}>{seg.text}</span>
                            ),
                          )}
                        </span>
                        <span aria-hidden="true" className="text-[#F15A14]">
                          //
                        </span>
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-8 sm:px-12">
            <nav
              aria-label="Footer"
              className="flex flex-wrap items-center gap-x-2 gap-y-2 font-mono text-xs font-bold text-[#111111]"
            >
              <span className="px-2 py-1 text-[#111111]">© HackMate</span>
              <a
                className="rounded-md px-2.5 py-1 text-[#111111] transition-colors hover:bg-[#F15A14] hover:text-[#111111]"
                href="#features"
              >
                Features
              </a>
              <a
                className="rounded-md px-2.5 py-1 text-[#111111] transition-colors hover:bg-[#F15A14] hover:text-[#111111]"
                href="#portals"
              >
                Portals
              </a>
              <a
                className="rounded-md px-2.5 py-1 text-[#111111] transition-colors hover:bg-[#F15A14] hover:text-[#111111]"
                href="https://github.com/RUDRO-PRO/HACKMATE#readme"
              >
                Documentation
              </a>
              <a
                className="rounded-md px-2.5 py-1 text-[#111111] transition-colors hover:bg-[#F15A14] hover:text-[#111111]"
                href="https://github.com/RUDRO-PRO/HACKMATE"
              >
                GitHub
              </a>
              <a
                className="rounded-md px-2.5 py-1 text-[#111111] transition-colors hover:bg-[#F15A14] hover:text-[#111111]"
                href="https://github.com/RUDRO-PRO/HACKMATE/issues"
              >
                Report an issue
              </a>
              <Link
                className="rounded-md px-2.5 py-1 text-[#111111] transition-colors hover:bg-[#F15A14] hover:text-[#111111]"
                href="/privacy"
              >
                Privacy
              </Link>
              <Link
                className="rounded-md px-2.5 py-1 text-[#111111] transition-colors hover:bg-[#F15A14] hover:text-[#111111]"
                href="/terms"
              >
                Terms of use
              </Link>
            </nav>

            <span className="inline-block rounded-md border-2 border-[#111111] bg-[#111111] px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#FAF9F5]">
              Built for live hackathon floors
            </span>
          </div>
        </footer>
      </div>
    </>
  );
}
