'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Award, BarChart3, Home, LogOut, ShieldCheck, SlidersHorizontal, UsersRound } from 'lucide-react';
import { logout, useConsole } from '@/lib/api';

export default function Sidebar() {
  const { session, events, active, selectEvent } = useConsole();
  const pathname = usePathname();
  const links = [
    { href: '/organizer/setup', title: 'Setup & Teams', icon: SlidersHorizontal },
    { href: '/organizer/judges', title: 'Judges & Mentors', icon: UsersRound },
    { href: '/organizer/leaderboard', title: 'Live Leaderboard', icon: BarChart3 },
    { href: '/organizer/certificates', title: 'Certificates', icon: Award },
  ];

  return (
    <aside className="flex w-full shrink-0 flex-col justify-between border-b border-outline bg-card p-4 md:sticky md:top-0 md:h-screen md:w-64 md:border-b-0 md:border-r">
      <div className="space-y-6">
        <Link href="/organizer/setup" className="flex items-center gap-3 rounded-control px-1.5 py-1.5 transition-opacity hover:opacity-90">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-black shadow-nav">
            <ShieldCheck size={19} />
          </span>
          <span className="min-w-0">
            <span className="block font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-muted">
              HACKMATE
            </span>
            <span className="font-display text-lg text-white">Console</span>
          </span>
        </Link>

        <div>
          <label htmlFor="active-event" className="label px-1">ACTIVE HACKATHON</label>
          <select
            id="active-event"
            value={active?.id ?? ''}
            onChange={(event) => selectEvent(event.target.value)}
            className="text-xs font-medium"
          >
            <option value="" disabled>{events.length ? 'Select event' : 'Create your first event'}</option>
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.name} ({event.status.toUpperCase()})
              </option>
            ))}
          </select>
          {active && (
            <div className="mt-2.5 flex items-center justify-between px-1 font-mono text-[11px] text-muted">
              <span className="tabular-num">ROUND {active.activeRound} / {active.rounds?.length || 1}</span>
              <span
                className={
                  active.status === 'live'
                    ? 'text-white'
                    : active.status === 'published'
                      ? 'text-emerald-ink'
                      : 'text-muted'
                }
              >
                {active.status.toUpperCase()}
              </span>
            </div>
          )}
        </div>

        <nav aria-label="Organizer console" className="flex gap-1.5 overflow-x-auto md:flex-col">
          {links.map(({ href, title, icon: Icon }) => {
            const current = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={current ? 'page' : undefined}
                className={`flex min-h-10 shrink-0 items-center gap-3 rounded-full px-4 py-2.5 text-sm font-medium transition-colors ${
                  current
                    ? 'bg-white text-black font-semibold shadow-nav'
                    : 'text-muted hover:bg-raised hover:text-white'
                }`}
              >
                <Icon size={17} />
                {title}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="mt-6 space-y-3">
        <div className="rounded-control border border-outline bg-raised p-3.5">
          <p className="truncate text-sm font-semibold text-white">{session.organizer.name}</p>
          <p className="mt-0.5 truncate text-xs text-muted">{session.organizer.email}</p>
          <p className="mt-2.5 inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-secondary">
            <span className="size-1.5 rounded-full bg-emerald" aria-hidden="true" />
            ORGANIZER ACCESS
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/" className="btn flex-1 px-3 text-xs" title="Portal home">
            <Home size={14} />
            Home
          </Link>
          <button onClick={logout} className="btn flex-1 px-3 text-xs">
            <LogOut size={14} />
            Logout
          </button>
        </div>
      </div>
    </aside>
  );
}
