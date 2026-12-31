'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import {
  ArrowRight,
  ArrowUpRight,
  ClipboardCheck,
  KeyRound,
  LayoutDashboard,
  Plus,
  Scale,
  Sparkles,
  Trophy,
  WifiOff,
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

const REPOSITORY = 'https://github.com/RUDRO-PRO/HACKMATE';
const VENUE_PASS = 'https://hackmate-tech.vercel.app/team/login';
const FOOTER_LINKS = [
  { title: 'Product', links: NAV_LINKS },
  {
    title: 'Legal & Docs',
    links: [
      { href: REPOSITORY + '#readme', label: 'Documentation' },
      { href: REPOSITORY + '/issues', label: 'Report issue' },
      { href: '/privacy', label: 'Privacy' },
      { href: '/terms', label: 'Terms' },
    ],
  },
] as const;

const FOOTER_TICKER_ITEMS = [
  'Live floor coverage', '6-char PINs', 'Offline-first sync', 'Z-score normalization',
  '30s voice notes', 'Private team certificates',
];

// Encode the fixed destination once. Four white modules on every side form the quiet zone.
const { modules } = QRCode.create(VENUE_PASS, { errorCorrectionLevel: 'M' });
const qrSize = modules.size + 8;
const qrPath = Array.from(modules.data, (dark, i) =>
  dark ? `M${i % modules.size} ${Math.floor(i / modules.size)}h1v1h-1z` : '',
).join('');

function VenuePass() {
  const [detached, setDetached] = useState(false);

  return (
    <div className="hm-ticket-slot relative grid" data-detached={detached}>
      <div className="hm-ticket-stub relative flex items-center justify-center border-2 border-ink bg-card">
        <span aria-hidden="true" className="absolute right-3 hidden rotate-180 text-[10px] uppercase tracking-widest text-muted [writing-mode:vertical-rl] min-[1120px]:block">
          Venue pass / Team login
        </span>
        <button
          type="button"
          className="hm-ticket-toggle absolute inset-0"
          aria-label="Tear off venue pass"
          aria-pressed={detached}
          onClick={() => setDetached(value => !value)}
        />
        <a
          href={VENUE_PASS}
          aria-label="Scan venue pass or open team login"
          className="relative block overflow-hidden rounded-lg border-2 border-ink bg-ink text-center text-[11px] font-bold uppercase tracking-wide text-surface"
        >
          <svg
            aria-hidden="true"
            width={qrSize * 3}
            height={qrSize * 3}
            viewBox={`-4 -4 ${qrSize} ${qrSize}`}
            shapeRendering="crispEdges"
          >
            <rect x="-4" y="-4" width={qrSize} height={qrSize} fill="#FFFFFF" />
            <path d={qrPath} fill="#000000" />
          </svg>
          <span className="block py-1">Scan venue pass</span>
        </a>
        <span className="pointer-events-none inline-flex items-center gap-1.5 rounded-full border border-ink bg-surface px-2.5 py-1 text-[11px] font-bold uppercase">
          <span className="size-2 rounded-full bg-emerald" aria-hidden="true" />
          Offline-safe
        </span>
      </div>
    </div>
  );
}

function TicketDirectory() {
  return (
    <nav aria-label="Footer" className="hm-ticket-directory grid grid-cols-2 items-center">
      {FOOTER_LINKS.map(({ title, links }) => (
        <div key={title}>
          <h2 className="mb-2 text-[15px] uppercase sm:mb-3 sm:text-base">{title}</h2>
          {links.map(({ href, label }) => (
            <a
              key={href}
              href={href}
              className="group flex min-h-10 items-center justify-between gap-1 border-b border-ink text-xs font-medium uppercase sm:min-h-11 sm:text-[13px]"
            >
              {label}
              <ArrowRight size={15} aria-hidden="true"
                className="shrink-0 transition-transform group-hover:translate-x-1 group-hover:text-signal group-focus-visible:translate-x-1 group-focus-visible:text-signal motion-reduce:transition-none" />
            </a>
          ))}
        </div>
      ))}
    </nav>
  );
}

function LandingFooter() {
  return (
    <footer className="hm-footer font-mono text-ink">
      <div className="hm-footer-ticker flex h-12 items-center gap-4 overflow-hidden border-y-2 border-ink bg-ink sm:h-[60px]">
        <span tabIndex={0} className="hackwire-tag shrink-0 bg-signal px-2.5 py-1 text-sm font-bold uppercase">
          HACKWIRE
        </span>
        <div className="hackwire-viewport min-w-0 flex-1 overflow-hidden">
          <div className="hackwire-track">
            {[0, 1, 2, 3].map((copy) => (
              <div key={copy} aria-hidden={copy !== 0}
                className="flex shrink-0 items-center whitespace-nowrap text-xs font-bold uppercase tracking-wide text-surface sm:text-sm">
                {FOOTER_TICKER_ITEMS.map((item) => (
                  <span key={item} className="px-3">{item} &nbsp;//</span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="hm-ticket grid">
        <div className="hm-ticket-body relative grid border-2 border-ink bg-card">
          <div className="hm-ticket-brand relative flex min-w-0 flex-col justify-center">
            <Sparkles aria-hidden="true" size={23} strokeWidth={1.6} className="absolute left-5 top-3.5 sm:top-5" />
            <span className="absolute right-5 top-3.5 rounded-full sm:top-5 border border-ink bg-surface px-3 py-1 text-[11px] font-bold uppercase leading-none tracking-wider">
              Live
            </span>
            <div role="img" aria-label="HackMate" className="hm-ticket-logo">
              <span className="text-signal">H</span><span className="text-card">a</span>
              <span className="text-emerald">c</span><span className="text-[#FBBF24]">k</span>
              <span className="text-signal">M</span><span className="text-emerald">a</span>
              <span className="text-[#FBBF24]">t</span><span className="text-card">e</span>
            </div>
            <p className="mt-3.5 text-balance text-sm leading-relaxed sm:mt-5">
              The real-time judging &amp; live floor-tracking engine for hackathons.
            </p>
            <div className="hm-ticket-actions mt-4 flex flex-wrap gap-3 sm:mt-6">
              <Link href="/login" className="hm-ticket-button bg-signal">
                Create hackathon <ArrowRight size={16} strokeWidth={2.5} aria-hidden="true" />
              </Link>
              <a href={REPOSITORY} className="hm-ticket-button bg-card">
                <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 .8a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.55v-2.14c-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.04-.72.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.76 2.69 1.25 3.35.95.1-.74.4-1.25.73-1.54-2.55-.29-5.23-1.28-5.23-5.68 0-1.25.44-2.28 1.18-3.08-.12-.3-.51-1.47.12-3.05 0 0 .96-.31 3.16 1.17a10.9 10.9 0 0 1 5.76 0c2.19-1.48 3.16-1.17 3.16-1.17.63 1.58.24 2.75.12 3.05.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.38-5.25 5.67.42.36.78 1.06.78 2.14v3.16c0 .3.21.66.79.55A11.5 11.5 0 0 0 12 .8Z" />
                </svg>
                GitHub
              </a>
            </div>
            <span aria-hidden="true" className="absolute bottom-3 left-5 size-5 sm:bottom-5 border-b-2 border-l-2 border-ink" />
            <Sparkles aria-hidden="true" size={21} strokeWidth={1.6} className="absolute bottom-3 right-5 rotate-180 sm:bottom-5" />
          </div>

          <TicketDirectory />
        </div>
        <VenuePass />
      </div>

      <div className="hm-footer-legal flex flex-wrap items-center justify-between gap-2 bg-ink py-3 text-[10px] text-surface sm:text-xs">
        <span>© HackMate</span>
        <span className="font-bold uppercase tracking-wide">Built for live hackathon floors</span>
      </div>
    </footer>
  );
}

function HackMateMark() {
  return <HackMateLogo size={32} />;
}

export default function LandingPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [activeSection, setActiveSection] = useState<string>('');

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
    <div className="hm-landing">
      <div className="hm-page">
        <HeroInteractiveCanvas />
        <BlueprintCrosshairs />
        {/* 1) Header (Desktop Centered Pill / Sticky Compact Mobile Bar) */}
        <header className="hm-header-anim sticky top-0 z-30 -mx-4 w-[calc(100%+2rem)] shrink-0 border-b-2 border-[#111111] bg-surface min-[721px]:static min-[721px]:mx-0 min-[721px]:w-full min-[721px]:border-b-0 min-[721px]:bg-transparent">
          {/* Desktop Header */}
          <div className="mx-auto hidden w-full max-w-[720px] items-center justify-center gap-[clamp(18px,2.8vw,28px)] min-[721px]:flex">
            <Link
              href="/"
              aria-label="HackMate Home"
              className="grid h-[clamp(40px,4.4vw,46px)] w-[clamp(40px,4.4vw,46px)] shrink-0 place-items-center rounded-full bg-card shadow-nav transition-transform hover:scale-[1.04]"
            >
              <HackMateMark />
            </Link>

            <nav
              aria-label="Primary navigation"
              className="flex h-[clamp(44px,5.2vw,48px)] max-w-[430px] flex-1 items-center justify-around rounded-full bg-card px-2 shadow-nav"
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
              className="neo-signin inline-flex h-[clamp(44px,5.2vw,48px)] shrink-0 items-center justify-center rounded-full border-2 border-[#111111] bg-[#F15A14] px-5 text-[clamp(13px,1.4vw,14.5px)] font-semibold text-[#111111] shadow-nav transition-all hover:bg-[#111111] hover:text-surface"
            >
              Sign in
            </Link>
          </div>

          {/* Sticky Compact Mobile Header (<= 720px) */}
          <div className="flex h-14 w-full items-center justify-between px-4 min-[721px]:hidden">
            <Link
              href="/"
              aria-label="HackMate Home"
              className="inline-flex min-h-[44px] items-center gap-2 text-[#111111]"
            >
              <HackMateMark />
              <span className="font-sans text-base font-extrabold tracking-tight text-[#111111]">
                HackMate
              </span>
            </Link>

            <Link
              href="/login"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg border-2 border-[#111111] bg-[#F15A14] px-4 font-sans text-xs font-extrabold uppercase tracking-[0.04em] text-[#111111] shadow-[2px_2px_0px_#111111] touch-manipulation active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
            >
              Start
            </Link>
          </div>
        </header>

        {/* 2) Compact Single-Viewport Architectural Blueprint Hero */}
        <main className="hm-hero-tight relative z-10 flex w-full max-w-4xl flex-1 flex-col items-center justify-center py-10 text-center">
          {/* Eyebrow Pill */}
          <div
            className="hm-hero-enter mb-5 inline-flex items-center gap-2 rounded-full border-2 border-[#111111] bg-[#111111] px-4 py-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-surface shadow-[2px_2px_0px_#111111] sm:text-xs"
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
            className="hm-hero-enter mt-8 flex w-full flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row sm:items-center sm:gap-3.5"
            style={{ '--d': '0.36s' } as React.CSSProperties}
          >
            <Link
              href="/login"
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg border-2 border-[#111111] bg-[#F15A14] px-6 py-3 font-mono text-xs font-extrabold uppercase tracking-[0.06em] text-[#111111] shadow-[3px_3px_0px_#111111] transition-[transform,background-color,color,box-shadow] duration-150 touch-manipulation hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#111111] hover:text-surface hover:shadow-[4px_4px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none sm:w-auto sm:text-sm"
            >
              Create a hackathon
              <ArrowRight size={15} strokeWidth={2.5} aria-hidden="true" />
            </Link>
            <Link
              href="/judge/login"
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg border-2 border-[#111111] bg-card px-6 py-3 font-mono text-xs font-extrabold uppercase tracking-[0.06em] text-[#111111] shadow-[3px_3px_0px_#111111] transition-[transform,background-color,color,box-shadow] duration-150 touch-manipulation hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#111111] hover:text-surface hover:shadow-[4px_4px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none sm:w-auto sm:text-sm"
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
        <div className="mx-auto max-w-6xl px-4 text-[#111111] sm:px-12">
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
                  className="group flex h-full flex-col overflow-hidden rounded-xl border-2 border-[#111111] bg-card text-[#111111] shadow-[5px_5px_0px_#111111] transition-[transform,box-shadow] duration-150 hover:-translate-y-1.5 hover:shadow-[7px_7px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0px_#111111]"
                >
                  <div className="flex items-center justify-between border-b-2 border-[#111111] bg-[#F15A14] px-5 py-3.5">
                    <span className="rounded border border-[#111111] bg-raised px-2 py-0.5 font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#111111]">
                      Organizer Console
                    </span>
                    <span className="grid size-9 place-items-center rounded-lg border-2 border-[#111111] bg-card text-[#111111]">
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
                  className="group flex h-full flex-col justify-between rounded-xl border-2 border-[#111111] bg-card p-6 text-[#111111] shadow-[5px_5px_0px_#111111] transition-[transform,box-shadow] duration-150 hover:-translate-y-1.5 hover:shadow-[7px_7px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0px_#111111]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="grid size-10 place-items-center rounded-lg border-2 border-[#111111] bg-raised text-[#111111]">
                        <ClipboardCheck size={19} strokeWidth={2.1} aria-hidden="true" />
                      </span>
                      <span className="rounded bg-[#111111] px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-surface">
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
                  className="group flex h-full flex-col justify-between rounded-xl border-2 border-[#111111] bg-[#111111] p-6 text-surface shadow-[5px_5px_0px_#F15A14] transition-[transform,box-shadow] duration-150 hover:-translate-y-1.5 hover:shadow-[7px_7px_0px_#F15A14] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0px_#F15A14]"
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
                    <h3 className="mt-6 text-2xl font-extrabold text-surface">Team</h3>
                    <p className="mt-2 text-sm leading-6 text-surface/80">
                      View your scorecard and certificates
                    </p>
                  </div>
                  <div className="mt-6">
                    <p className="mb-2.5 border-t border-surface/15 pt-3 font-mono text-[11px] font-bold uppercase tracking-[0.05em] text-surface/75">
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
                  <span className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-surface">
                    <span
                      aria-hidden="true"
                      className="size-2 rounded-full bg-[#15803D] animate-pulse motion-reduce:animate-none"
                    />
                    Field Ops // Always Ready
                  </span>
                </div>

                <div className="divide-y-2 divide-[#111111]/10 bg-card px-4 py-1">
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

                <div className="border-t-2 border-[#111111] bg-raised px-4 py-3.5">
                  <p className="text-xs font-semibold text-[#57534E]">Running a 500-team floor?</p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <a
                      href={REPOSITORY + '#readme'}
                      className="neo-btn bg-card px-3 py-1.5 font-mono text-xs font-bold text-[#111111] hover:bg-[#111111] hover:text-surface"
                    >
                      Read Docs
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </a>
                    <a
                      href={REPOSITORY + '/issues'}
                      className="neo-btn bg-[#F15A14] px-3 py-1.5 font-mono text-xs font-bold text-[#111111] hover:bg-[#111111] hover:text-surface"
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
                      className={`overflow-hidden rounded-xl border-2 border-[#111111] bg-card transition-[transform,box-shadow] duration-150 ${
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
                        className={`flex min-h-[56px] w-full items-center justify-between gap-4 px-4 py-4 text-left text-[#111111] touch-manipulation transition-colors sm:px-5 ${
                          isOpen
                            ? 'border-b-2 border-[#111111] bg-[#F15A14] hover:bg-[#F15A14] hover:text-[#111111]'
                            : 'bg-card hover:bg-surface hover:text-[#111111]'
                        }`}
                      >
                        <span className="text-base font-extrabold text-[#111111]">{question}</span>
                        <span
                          aria-hidden="true"
                          className="grid size-8 shrink-0 place-items-center rounded-md border-2 border-[#111111] bg-[#111111] text-surface"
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
                        className={`grid bg-card transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
                          isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                        }`}
                      >
                        <div className="overflow-hidden">
                          <p className="bg-card px-5 py-5 text-sm leading-7 text-[#44403C]">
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
          <ScrollReveal className="pb-5 sm:pb-6">
            <section className="hm-cta-banner relative overflow-hidden rounded-2xl border-2 border-[#111111] bg-[#F15A14] p-8 shadow-[6px_6px_0px_#111111] sm:p-12">
              <div className="relative z-10 flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
                <div className="max-w-xl">
                  <span className="inline-block rounded border-2 border-[#111111] bg-raised px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#111111]">
                    Ready to host?
                  </span>
                  <h2 className="mt-4 text-3xl font-extrabold uppercase leading-[1.08] tracking-tight text-[#111111] sm:text-4xl">
                    Ready to run a chaos-free hackathon?
                  </h2>
                </div>
                <Link
                  href="/login"
                  className="inline-flex shrink-0 items-center gap-2 rounded-lg border-2 border-[#111111] bg-[#111111] px-6 py-4 font-mono text-sm font-extrabold uppercase tracking-[0.05em] text-surface shadow-[4px_4px_0px_var(--bg)] transition-[transform,background-color,color,box-shadow] duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:bg-surface hover:text-[#111111] hover:shadow-[6px_6px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_#111111]"
                >
                  Create a hackathon
                  <ArrowRight size={17} strokeWidth={2.5} aria-hidden="true" />
                </Link>
              </div>
            </section>
          </ScrollReveal>
        </div>

        <HackMateShuffleWordmark />
        <LandingFooter />
      </div>
    </div>
  );
}
