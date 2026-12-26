'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';

const roles = [
  ['/login', 'Organizer'],
  ['/judge/login', 'Judge & Mentor'],
  ['/team/login', 'Team Pass'],
] as const;

type RoleUrl = (typeof roles)[number][0];

let lastVisitedRolePath: string | null = null;

function roleLabelFor(url: string): string {
  return roles.find(([href]) => href === url)?.[1] ?? 'Organizer';
}

export default function VenueLogin({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [qr, setQr] = useState('');
  const [pendingRoleUrl, setPendingRoleUrl] = useState<RoleUrl | null>(null);
  const [flipKey, setFlipKey] = useState(0);

  const tiltRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const pendingTiltRef = useRef<{ rx: number; ry: number } | null>(null);

  const navRef = useRef<HTMLElement>(null);
  const tabRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [indicator, setIndicator] = useState({ left: 0, width: 0, ready: false });

  const visualRoleUrl = pendingRoleUrl ?? path;
  const activeRoleLabel = roleLabelFor(visualRoleUrl);

  useEffect(() => {
    setPendingRoleUrl(null);
    if (lastVisitedRolePath !== null && lastVisitedRolePath !== path) {
      setFlipKey((k) => k + 1);
    }
    lastVisitedRolePath = path;
  }, [path]);

  useEffect(() => {
    let current = true;
    import('qrcode')
      .then((q) => q.toDataURL(location.origin + path, { margin: 1, width: 180 }))
      .then((src) => {
        if (current) setQr(src);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [path]);

  const measureIndicator = useCallback(() => {
    const nav = navRef.current;
    const activeEl = tabRefs.current[visualRoleUrl];
    if (!nav || !activeEl) return;
    setIndicator({
      left: activeEl.offsetLeft,
      width: activeEl.offsetWidth,
      ready: true,
    });
  }, [visualRoleUrl]);

  useLayoutEffect(() => {
    measureIndicator();
  }, [measureIndicator]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measureIndicator());
    observer.observe(nav);
    return () => observer.disconnect();
  }, [measureIndicator]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  function handlePosterPointerMove(event: PointerEvent<HTMLElement>): void {
    if (event.pointerType !== 'mouse') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const tiltEl = tiltRef.current;
    if (!tiltEl) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
    pendingTiltRef.current = { rx: -ny * 6, ry: nx * 6 };
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const target = tiltRef.current;
      const next = pendingTiltRef.current;
      if (!target || !next) return;
      target.style.transition = 'transform 90ms linear';
      target.style.transform = `perspective(900px) rotateX(${next.rx.toFixed(2)}deg) rotateY(${next.ry.toFixed(2)}deg)`;
    });
  }

  function handlePosterPointerLeave(): void {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const tiltEl = tiltRef.current;
    if (!tiltEl) return;
    tiltEl.style.transition = 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)';
    tiltEl.style.transform = 'perspective(900px) rotateX(0deg) rotateY(0deg)';
  }

  function handleRoleClick(url: RoleUrl): void {
    if (url !== visualRoleUrl) {
      setPendingRoleUrl(url);
      setFlipKey((k) => k + 1);
    }
  }

  return (
    <main className="hm-auth">
      <aside
        className="rays poster"
        onPointerMove={handlePosterPointerMove}
        onPointerLeave={handlePosterPointerLeave}
      >
        <div aria-hidden="true" className="poster-rays" />
        <Link href="/" className="neo-btn poster-pill-enter">
          HACKMATE // LIVE PORTAL
        </Link>
        <div aria-hidden="true" className="poster-art">
          <strong>
            <span className="poster-line poster-line-1">HackMate.</span>
            <br />
            <span className="poster-outline">
              <span className="poster-line poster-line-2">Judging</span>{' '}
              <br />
              <span className="poster-line poster-line-3">built to</span>{' '}
              <br />
              <span className="poster-line poster-line-4">flow.</span>
            </span>
          </strong>
          <b className="burst burst-wobble">
            Offline
            <br />
            ready
          </b>
          <svg viewBox="0 0 600 600" fill="none" stroke="#111" strokeWidth="5" strokeLinecap="round">
            <path d="M480 332Q505 154 620 270" strokeWidth="22" />
            <path d="M481 330Q499 216 544 248T615 331" strokeWidth="10" />
            <path
              className="poster-float poster-float-squiggle"
              d="M178 424c18 0 9 45 33 30s25-32 37 1 24 6 35 0 11 29 27 29"
            />
            <path
              className="poster-float poster-float-star-1"
              d="M90 499l20-10m-20 0 20 10m-10-16v22"
            />
            <path
              className="poster-float poster-float-star-2"
              d="M430 41v18m-10-9h20"
            />
            <path
              className="poster-float poster-float-star-3"
              d="M555 555l18-12m-18 0 18 12m-9-18v24"
            />
          </svg>
          <div className="pass-anchor">
            <div ref={tiltRef} className="pass-tilt">
              <div
                key={flipKey}
                className={`pass neo-card${flipKey > 0 ? ' pass-flip' : ''}`}
              >
                <small>{activeRoleLabel}</small>
                Live venue pass
                {qr && <img src={qr} alt="" />}
                <span>HackMate // Access</span>
              </div>
            </div>
          </div>
          <span className="sync-tag neo-btn poster-sync-enter">Live venue sync</span>
        </div>
      </aside>
      <div className="flex flex-col min-w-0">
        <div className="flex justify-between border-b-2 border-ink p-4 font-mono text-xs uppercase">
          <Link href="/">← HackMate</Link> <span>● Live mode</span>
        </div>
        <div className="flex flex-1 items-center justify-center p-4 sm:p-8">
          <section className="neo-card login-card-enter w-full max-w-lg p-4 sm:p-7">
            <h1 className="text-center text-2xl sm:text-3xl uppercase">Unified login</h1>
            <nav
              ref={navRef}
              className="role-tabs"
              data-indicator-ready={indicator.ready}
              aria-label="Choose your role"
            >
              <span
                aria-hidden="true"
                className="role-tab-indicator"
                style={
                  indicator.ready
                    ? { transform: `translateX(${indicator.left}px)`, width: `${indicator.width}px` }
                    : undefined
                }
              />
              {roles.map(([url, label]) => (
                <Link
                  ref={(el) => {
                    tabRefs.current[url] = el;
                  }}
                  className="neo-btn"
                  key={url}
                  aria-current={url === path ? 'page' : undefined}
                  data-active={url === visualRoleUrl ? 'true' : undefined}
                  href={url}
                  onClick={() => handleRoleClick(url)}
                >
                  {label}
                </Link>
              ))}
            </nav>
            {children}
          </section>
        </div>
      </div>
    </main>
  );
}
