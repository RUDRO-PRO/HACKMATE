'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BarChart3, LogOut, ShieldCheck, SlidersHorizontal, UsersRound } from 'lucide-react';
import { logout, useConsole } from '@/lib/api';

export default function Sidebar() {
  const { session, events, active, selectEvent } = useConsole();
  const pathname = usePathname();
  const links = [
    { href: '/organizer/setup', title: 'Setup & Teams', icon: SlidersHorizontal },
    { href: '/organizer/judges', title: 'Verified Judges', icon: UsersRound },
    { href: '/organizer/leaderboard', title: 'Live Leaderboard', icon: BarChart3 },
  ];
  return <aside className="flex w-full shrink-0 flex-col justify-between border-b border-outline bg-card p-4 md:sticky md:top-0 md:h-screen md:w-56 md:border-b-0 md:border-r">
    <div className="space-y-7"><Link href="/organizer/setup" className="flex items-center gap-3 rounded-lg px-2 py-2"><span className="rounded-control border border-outline bg-raised p-2 text-amber"><ShieldCheck size={21} /></span><span className="min-w-0"><span className="block text-xs font-semibold tracking-wider text-muted">OBSIDIAN JUDGE</span><span className="text-base font-bold">Organizer</span></span></Link>
      <div><label htmlFor="active-event" className="label px-2">ACTIVE HACKATHON</label><select id="active-event" value={active?.id ?? ''} onChange={(event) => selectEvent(event.target.value)} className="text-xs"><option value="" disabled>{events.length ? 'Select event' : 'Create your first event'}</option>{events.map((event) => <option key={event.id} value={event.id}>{event.name}</option>)}</select></div>
      <nav aria-label="Organizer console" className="flex gap-1 overflow-x-auto md:flex-col">{links.map(({ href, title, icon: Icon }) => <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined} className={`flex min-h-11 shrink-0 items-center gap-3 rounded-control border px-3 py-3 text-sm font-semibold ${pathname === href ? 'border-amber bg-amber-dim text-amber' : 'border-transparent text-muted hover:bg-raised hover:text-ink'}`}><Icon size={18} />{title}</Link>)}</nav>
    </div>
    <div className="mt-6 space-y-3"><div className="rounded-control border border-outline bg-raised p-3"><p className="truncate text-sm font-semibold">{session.organizer.name}</p><p className="mt-1 truncate text-xs text-muted">{session.organizer.email}</p><p className="mt-3 font-mono text-xs text-emerald">ORGANIZER ACCESS</p></div><button onClick={logout} className="btn w-full"><LogOut size={16} />Logout</button></div>
  </aside>;
}
