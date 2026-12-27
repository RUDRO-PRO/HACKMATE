'use client';

import {useEffect,useState} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {LogOut,RefreshCw} from 'lucide-react';
import {logout,messageOf,useConsole} from '@/lib/api';
import HackMateLogo from '@/components/HackMateLogo';

const phases = [
  ['setup','Prep'],
  ['judges','Judges & Mentors'],
  ['floor','Live Floor'],
  ['leaderboard','Ranking'],
  ['certificates','Awards & Certs'],
] as const;

export default function PhaseBar({onError}:{onError:(error:string)=>void}) {
  const {events,active,session,selectEvent,refreshEvents}=useConsole();
  const path=usePathname();
  const [compact,setCompact]=useState(false);
  useEffect(()=>{
    try {setCompact(localStorage.getItem('hackmate.compactNav')==='yes')} catch {}
  },[]);
  useEffect(() => {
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
  return <div className="console-nav" data-compact={compact}>
    <div className="phase">
      <Link href="/" className="flex items-center gap-2 text-[#111111]" aria-label="HackMate home">
        <HackMateLogo size={38} className="shrink-0" />
        <span className="font-extrabold tracking-tight text-xl text-[#111111] lg:text-2xl">HackMate<small className="block font-mono text-[10px] tracking-normal uppercase text-[#57534E]">Organizer console</small></span>
      </Link>
      <nav id="phase-links" aria-label="Organizer console">{phases.map(([slug,label],i)=>
        <Link key={slug} className="neo-btn" aria-label={label} href={'/organizer/'+slug} aria-current={path.endsWith('/'+slug)?'page':undefined}>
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
}
