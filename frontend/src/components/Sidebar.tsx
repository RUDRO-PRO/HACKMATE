'use client';

import {useRef,useEffect,useState} from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu, X, PanelLeftClose, PanelLeftOpen, CalendarDays, Archive, Award, BarChart3, Home, LogOut, ShieldCheck, SlidersHorizontal, UsersRound } from 'lucide-react';
import { logout, useConsole } from '@/lib/api';

export default function Sidebar() {
  const { session, events, active, selectEvent } = useConsole();
  const pathname = usePathname();
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    try { setCompact(localStorage.getItem('hackmate.compactNav') === 'yes'); } catch {}
  }, []);
  const toggle = () => {
    setCompact(!compact);
    try { localStorage.setItem('hackmate.compactNav', compact ? 'no' : 'yes'); } catch {}
  };
  const mobile=useRef<HTMLDialogElement>(null);
  useEffect(()=>{mobile.current?.close();},[pathname]);
  useEffect(()=>{
    const desktop=window.matchMedia('(min-width: 768px)');
    const close=()=>{if(desktop.matches)mobile.current?.close();};
    desktop.addEventListener('change',close);
    return ()=>desktop.removeEventListener('change',close);
  },[]);
  const links = [
    { href: '/organizer/setup', title: 'Setup & Teams', icon: SlidersHorizontal },
    { href: '/organizer/judges', title: 'Judges & Mentors', icon: UsersRound },
    { href: '/organizer/leaderboard', title: 'Live Leaderboard', icon: BarChart3 },
    { href: '/organizer/certificates', title: 'Certificates', icon: Award },
    { href: '/organizer/history', title: 'Events Archive / History', icon: Archive },
  ];

  const content = (drawer:boolean) => (
    <aside data-compact={!drawer && compact} className="hm-sidebar flex w-full shrink-0 flex-col justify-between border-b border-outline bg-card p-4 md:sticky md:top-0 md:h-dvh md:overflow-y-auto md:border-b-0 md:border-r">
      <div className="space-y-6">
        <div className="hm-brand flex items-center justify-between">
        <Link aria-label="HackMate Console" title="HackMate Console" href="/organizer/setup" onClick={()=>mobile.current?.close()} className="flex w-fit items-center gap-3 rounded-control px-1.5 py-1.5 transition-opacity hover:opacity-90">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-black shadow-nav">
            <ShieldCheck size={19} />
          </span>
          <span className="hm-nav-label min-w-0">
            <span className="block font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-muted">
              HACKMATE
            </span>
            <span className="font-display text-lg text-white">Console</span>
          </span>
        </Link>
        {!drawer && <button type="button" className="hm-compact-toggle grid size-9 place-items-center rounded-control text-muted hover:bg-raised hover:text-white"
          onClick={toggle} aria-expanded={!compact} aria-controls="console-links"
          title={compact ? 'Expand navigation' : 'Collapse navigation'} aria-label={compact ? 'Expand navigation' : 'Collapse navigation'}>
          {compact ? <PanelLeftOpen size={18}/> : <PanelLeftClose size={18}/>}
        </button>}
        </div>

        <div className="hm-event">
          <CalendarDays className="hidden" aria-hidden="true" size={18}/>
          <label htmlFor={drawer?'mobile-event':'active-event'} className="hm-nav-label label px-1">Active hackathon</label>
          <select
            id={drawer?'mobile-event':'active-event'}
            aria-label="Active hackathon" title={active?.name ?? 'Active hackathon'} value={active?.id ?? ''}
            onChange={(event) => {selectEvent(event.target.value);mobile.current?.close();}}
            className="text-xs font-medium"
          >
            <option value="" disabled>{events.length ? 'Select event' : 'Create your first event'}</option>
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.name}
              </option>
            ))}
          </select>

        </div>

        <nav id={drawer ? undefined : "console-links"} aria-label="Organizer console" className="flex flex-col gap-1">
          {links.map(({ href, title, icon: Icon }) => {
            const current = pathname === href;
            return (
              <Link
                key={href} title={title} aria-label={title}
                href={href}
                prefetch={true} onClick={()=>mobile.current?.close()}
                aria-current={current ? 'page' : undefined}
                className={`flex min-h-11 md:min-h-9 shrink-0 items-center gap-2 rounded-control px-2 py-2 text-sm font-medium transition-colors ${
                  current
                    ? 'bg-white text-black font-semibold shadow-nav'
                    : 'text-muted hover:bg-raised hover:text-white'
                }`}
              >
                <Icon size={16} />
                <span className="hm-nav-label">{title}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="mt-6 space-y-3">
        <div className="hm-nav-label border-t border-outline px-1 pt-4">
          <p className="truncate text-sm font-semibold text-white">{session.organizer.name}</p>
          <p className="mt-0.5 truncate text-xs text-muted">{session.organizer.email}</p>

        </div>
        {!drawer && compact && <span className="block text-center text-sm" title={session.organizer.name} aria-label={session.organizer.name}>{session.organizer.name.slice(0, 1)}</span>}
        <div className="hm-account flex gap-2">
          <Link href="/" className="btn flex-1 px-3 text-xs" title="Portal home" aria-label="Home">
            <Home size={14} />
            <span className="hm-nav-label">Home</span>
          </Link>
          <button title="Logout" aria-label="Logout" onClick={logout} className="btn flex-1 px-3 text-xs">
            <LogOut size={14} />
            <span className="hm-nav-label">Logout</span>
          </button>
        </div>
      </div>
    </aside>
  );
  return <>
    <div className="hidden shrink-0 md:block">{content(false)}</div>
    <button title="Open navigation" aria-label="Open navigation" className="btn fixed left-3 top-3 z-30 min-h-10 px-3 md:hidden" onClick={()=>mobile.current?.showModal()}><Menu size={18}/></button>
    <dialog className="hm-drawer" aria-label="Navigation" ref={mobile}>
      <button title="Close navigation" aria-label="Close navigation" className="absolute right-3 top-5 z-10 grid size-11 place-items-center rounded-full bg-raised" onClick={()=>mobile.current?.close()}><X size={18}/></button>
      {content(true)}
    </dialog>
  </>;
}
