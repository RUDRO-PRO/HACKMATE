'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

const roles = [['/login','Organizer'],['/judge/login','Judge & Mentor'],['/team/login','Team Pass']] as const;

export default function VenueLogin({children}:{children:ReactNode}) {
  const path = usePathname();
  const [qr,setQr] = useState('');
  useEffect(()=>{
    let current = true;
    import('qrcode').then(q=>q.toDataURL(location.origin+path,{margin:1,width:180}))
      .then(src=>{ if(current) setQr(src) }).catch(()=>{});
    return ()=>{current=false};
  },[path]);
  return <main className="hm-auth">
    <aside className="rays poster">
      <Link href="/" className="neo-btn">HACKMATE // LIVE PORTAL</Link>
      <div aria-hidden="true" className="poster-art">
        <strong>HackMate.<br/><span>Judging <br/>built to <br/>flow.</span></strong>
        <b className="burst">Offline<br/>ready</b>
        <svg viewBox="0 0 600 600" fill="none" stroke="#111" strokeWidth="5" strokeLinecap="round">
          <path d="M480 332Q505 154 620 270" strokeWidth="22"/>
          <path d="M481 330Q499 216 544 248T615 331" strokeWidth="10"/>
          <path d="M178 424c18 0 9 45 33 30s25-32 37 1 24 6 35 0 11 29 27 29M90 499l20-10m-20 0 20 10m-10-16v22M430 41v18m-10-9h20M555 555l18-12m-18 0 18 12m-9-18v24"/>
        </svg>
        <div className="pass neo-card">
          <small>{roles.find(([url])=>url===path)?.[1]}</small>
          Live venue pass
          {qr && <img src={qr} alt=""/>}
          <span>HackMate // Access</span>
        </div>
        <span className="sync-tag neo-btn">Live venue sync</span>
      </div>
    </aside>
    <div className="flex flex-col min-w-0">
      <div className="flex justify-between border-b-2 border-ink p-4 font-mono text-xs uppercase"><Link href="/">← HackMate</Link> <span>● Live mode</span></div>
      <div className="flex flex-1 items-center justify-center p-4 sm:p-8">
        <section className="neo-card w-full max-w-lg p-4 sm:p-7">
          <h1 className="text-center text-2xl sm:text-3xl uppercase">Unified login</h1>
          <nav className="role-tabs" aria-label="Choose your role">
            {roles.map(([url,label])=><Link className="neo-btn" key={url} aria-current={url===path?'page':undefined} href={url}>{label}</Link>)}
          </nav>
          {children}
        </section>
      </div>
    </div>
  </main>
}
