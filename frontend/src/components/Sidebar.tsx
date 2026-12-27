'use client';

import {useEffect,useState} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {Award,ClipboardList,History,LayoutGrid,LogOut,RefreshCw,Trophy,UserRound,Users} from 'lucide-react';
import {logout,messageOf,useConsole} from '@/lib/api';
import HackMateLogo from '@/components/HackMateLogo';

const phases = [
  ['setup','Prep'],
  ['judges','Judges & Mentors'],
  ['floor','Live Floor'],
  ['leaderboard','Ranking'],
  ['certificates','Awards & Certs'],
] as const;

const mobilePhases = [
  ['setup','01 Prep',ClipboardList],
  ['judges','02 Staff',Users],
  ['floor','03 Floor',LayoutGrid],
  ['leaderboard','04 Rank',Trophy],
  ['certificates','05 Certs',Award],
] as const;

export default function PhaseBar({onError}:{onError:(error:string)=>void}) {
  const {events,active,session,selectEvent,refreshEvents}=useConsole();
  const path=usePathname();
  const [compact,setCompact]=useState(false);
  const [userMenuOpen,setUserMenuOpen]=useState(false);
  useEffect(()=>{
    try {setCompact(localStorage.getItem('hackmate.compactNav')==='yes')} catch {}
  },[]);
  useEffect(() => {
    setUserMenuOpen(false);
    const nav = document.getElementById('phase-links');
    const current = nav?.querySelector('[aria-current="page"]');
    if (nav && current) nav.scrollLeft += current.getBoundingClientRect().left - nav.getBoundingClientRect().left
      - (nav.clientWidth - current.clientWidth) / 2;
  }, [path, compact]);
  function toggle(){
    setCompact(!compact);
    try {localStorage.setItem('hackmate.compactNav',compact?'no':'yes')} catch {}
  }
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  async function refresh(){
    setBusy(true);
    try {
      const requests = [refreshEvents()];
      if (path.endsWith('/floor')) window.dispatchEvent(new CustomEvent('hm-refresh', { detail: requests }));
      await Promise.all(requests);
      if (!path.endsWith('/floor')) window.dispatchEvent(new Event('hm-refresh'));
      setFailed(false);
    } catch(e){ setFailed(true);onError(messageOf(e)) }
    finally{setBusy(false)}
  }
  return <>
  {/* Desktop / Tablet Organizer Top Navigation */}
  <div className="console-nav hidden md:block" data-compact={compact}>
    <div className="phase">
      <Link href="/" className="flex items-center gap-2 text-[#111111]" aria-label="HackMate home">
        <HackMateLogo size={38} className="shrink-0" />
        <span className="font-extrabold tracking-tight text-xl text-[#111111] lg:text-2xl">HackMate<small className="block font-mono text-[10px] tracking-normal uppercase text-[#57534E]">Organizer console</small></span>
      </Link>
      <nav id="phase-links" aria-label="Organizer console">{phases.map(([slug,label],i)=>
        <Link prefetch={true} key={slug} className="neo-btn" aria-label={label} href={'/organizer/'+slug} aria-current={path.endsWith('/'+slug)?'page':undefined}>
          <span className="font-mono font-normal">0{i+1}</span>{label}
        </Link>)}</nav>
      <div className="flex gap-3 items-center">
      <button className="btn" onClick={refresh} disabled={busy}><RefreshCw size={15} className={busy?'animate-spin':''}/>
        {busy?'Syncing…':failed?'Retry':'Refresh'}<span aria-hidden className={failed?'text-rose':'text-emerald'}>●</span>
      </button>
      <button onClick={toggle} aria-label={compact?'Expand navigation':'Collapse navigation'}
        aria-expanded={!compact} aria-controls="phase-links event-tools"
        title={compact?'Expand navigation':'Collapse navigation'} className="p-2 text-xl text-[#111111]">{compact?'⌄':'⌃'}</button>
      </div>
    </div>
    <div id="event-tools" className="console-tools">
      <select id="active-event" aria-label="Active hackathon" value={active?.id??''} onChange={e=>selectEvent(e.target.value)} className="border-2 border-[#111111] bg-white text-[#111111]">
        <option value="" disabled>Create your first event</option>
        {events.map(event=><option key={event.id} value={event.id}>{event.name}</option>)}
      </select>
      <Link href="/organizer/history" className="text-[#111111]" aria-current={path.endsWith('/history')?'page':undefined}>Events Archive / History</Link>
      <span className="hidden lg:block ml-auto truncate max-w-xs font-normal text-[#57534E]"><span className="font-semibold text-[#111111]">{session.organizer.name}</span> · {session.organizer.email}</span>
      <button onClick={logout} aria-label="Logout" title="Logout" className="p-2 text-[#111111] hover:text-rose"><LogOut size={18}/></button>
    </div>
  </div>

  {/* Mobile Compact Top Bar */}
  <div className="sticky top-0 z-30 flex items-center gap-2 border-b-2 border-[#111111] bg-[#FAF9F5] px-3 py-2.5 md:hidden">
    <Link href="/" aria-label="HackMate home" className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center">
      <HackMateLogo size={32} className="shrink-0" />
    </Link>
    <select
      aria-label="Active hackathon"
      value={active?.id ?? ''}
      onChange={e => selectEvent(e.target.value)}
      className="min-h-[44px] min-w-0 flex-1 truncate rounded-lg border-2 border-[#111111] bg-white py-2 pl-3 pr-9 text-base font-bold text-[#111111]"
    >
      <option value="" disabled>Create your first event</option>
      {events.map(event => <option key={event.id} value={event.id}>{event.name}</option>)}
    </select>
    <button
      type="button"
      onClick={refresh}
      disabled={busy}
      aria-label={busy ? 'Syncing' : 'Refresh'}
      className="grid min-h-[44px] min-w-[44px] shrink-0 place-items-center rounded-lg border-2 border-[#111111] bg-white text-[#111111] shadow-[2px_2px_0px_#111111] touch-manipulation active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
    >
      <RefreshCw size={17} className={busy ? 'animate-spin' : failed ? 'text-rose' : ''} />
    </button>
    <div className="relative shrink-0">
      <button
        type="button"
        aria-label="Account and menu"
        aria-expanded={userMenuOpen}
        onClick={() => setUserMenuOpen(open => !open)}
        className="grid min-h-[44px] min-w-[44px] place-items-center rounded-lg border-2 border-[#111111] bg-white text-[#111111] shadow-[2px_2px_0px_#111111] touch-manipulation active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
      >
        <UserRound size={17} />
      </button>
      {userMenuOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setUserMenuOpen(false)} aria-hidden="true" />
          <div className="absolute right-0 top-[calc(100%+8px)] z-50 w-60 overflow-hidden rounded-xl border-2 border-[#111111] bg-white p-2 text-[#111111] shadow-[4px_4px_0px_#111111]">
            <div className="border-b-2 border-[#111111]/10 px-3 py-2">
              <p className="truncate text-sm font-extrabold text-[#111111]">{session.organizer.name}</p>
              <p className="truncate text-xs text-[#57534E]">{session.organizer.email}</p>
            </div>
            <Link
              href="/organizer/history"
              onClick={() => setUserMenuOpen(false)}
              className="mt-1 flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-sm font-bold text-[#111111] hover:bg-[#FFF3EC]"
            >
              <History size={16} />
              Events Archive / History
            </Link>
            <button
              type="button"
              onClick={logout}
              className="flex min-h-[44px] w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-bold text-[#9f2412] hover:bg-[#ffedea]"
            >
              <LogOut size={16} />
              Log out
            </button>
          </div>
        </>
      )}
    </div>
  </div>

  {/* Fixed Mobile Bottom Navigation Bar */}
  <nav
    aria-label="Organizer mobile navigation"
    className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t-2 border-[#111111] bg-[#FAF9F5] pb-[env(safe-area-inset-bottom)] md:hidden"
  >
    {mobilePhases.map(([slug,label,Icon]) => {
      const current = path.endsWith('/' + slug);
      return (
        <Link
          key={slug}
          prefetch={true}
          href={'/organizer/' + slug}
          aria-current={current ? 'page' : undefined}
          className={`relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 text-[10px] tracking-tight touch-manipulation ${
            current ? 'bg-[#FFFFFF] font-extrabold text-[#111111]' : 'font-semibold text-[#57534E]'
          }`}
        >
          {current && <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-[#F15A14]" />}
          <Icon size={17} strokeWidth={current ? 2.4 : 2} className={current ? 'text-[#F15A14]' : 'text-[#57534E]'} aria-hidden="true" />
          <span className="truncate font-sans tabular-nums">{label}</span>
        </Link>
      );
    })}
  </nav>
  </>;
}
