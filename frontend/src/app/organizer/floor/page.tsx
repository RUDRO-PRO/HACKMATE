'use client';

import {memo,useEffect,useState} from 'react';
import Link from 'next/link';
import {api,copyText,eventPath,messageOf,useConsole,type LeaderboardResponse,type StaffMember} from '@/lib/api';
import {Modal} from '@/components/ConfirmationDialog';

function formatTableLabel(raw: string): { code: string; prefix: string | null } {
  const table = raw.trim();
  if (/^\d+$/.test(table)) return { code: `T-${table.padStart(2, '0')}`, prefix: null };
  const direct = /^T-?(\d+)$/i.exec(table);
  if (direct) return { code: `T-${direct[1]!.padStart(2, '0')}`, prefix: null };
  const compound = /^(.+?)\s*(?:\/|-)\s*(T-?\d+|\d+)$/i.exec(table);
  if (compound) {
    const prefix = compound[1]!.trim();
    const numMatch = /(\d+)$/.exec(compound[2]!);
    const code = numMatch ? `T-${numMatch[1]!.padStart(2, '0')}` : compound[2]!.toUpperCase();
    return { code, prefix: prefix || null };
  }
  return { code: table, prefix: null };
}

const Tile=memo(function Tile({id,table,name,count,target,needs,open}:{
  id:string;table:string;name:string;count:number;target:number;needs:boolean;open:(id:string)=>void
}){
  const {code,prefix}=formatTableLabel(table);
  return <button className="neo-card tile border-2 border-[#111111] shadow-[4px_4px_0px_#111111]" data-needs={needs} onClick={()=>open(id)}>
    <strong className="block whitespace-nowrap font-mono text-2xl font-semibold leading-none tracking-tight text-[#111111]">{code}</strong>
    {prefix && <span className="mt-1 block truncate font-mono text-[11px] font-normal text-[#111111]/75" title={table}>{prefix}</span>}
    <b className="mt-1.5 block text-sm font-extrabold uppercase leading-snug tracking-tight text-[#111111]">{name}</b>
    <span className="flex gap-1 my-2" aria-hidden>{Array.from({length:5},(_,i)=>
      <i key={i} className={'rounded-full border-[1.5px] border-[#111111] size-3.5 '+(count*5>=(i+1)*Math.max(1,target)?'bg-emerald':'bg-white/40')}/>)}</span>
    {needs && <span className="neo-sticker mr-2">Needs judge</span>}
    <span className="font-mono text-xs text-[#111111]">{count}/{target} judged</span>
  </button>
});

export default function Floor(){
  const {active}=useConsole();
  const [board,setBoard]=useState<LeaderboardResponse>();
  const [staff,setStaff]=useState<StaffMember[]>([]);
  const [person,choose]=useState('');
  const [notice,announce]=useState('');
  const [qr,setQr]=useState('');
  const [error,fail]=useState('');
  const [updated,sync]=useState('');
  const [filter,select]=useState(0);
  const [detail,open]=useState('');
  const id=active?.id, round=active?.activeRound;
  useEffect(()=>{
    if(!id || !round) return;
    const controller=new AbortController();
    const {signal}=controller;
    let fetching=false;
    async function refresh(){
      if(fetching || !id) return;
      fetching=true;
      try{
        const [coverage,people]=await Promise.all([
          api<LeaderboardResponse>(eventPath(id)+'/leaderboard?limit=all&ranking=legacy&roundNumber='+round,{signal}),
          api<StaffMember[]>(eventPath(id)+'/staff',{signal}),
        ]);
        if(signal.aborted)return;
        setBoard(coverage);
        setStaff(people.filter(person=>!person.revokedAt));
        sync(new Date().toLocaleTimeString());
        fail('');
      }catch(e){if(!signal.aborted)fail(messageOf(e))}
      finally{fetching=false}
    }
    void refresh();
    const interval=setInterval(refresh,15000);
    window.addEventListener('hm-refresh',refresh);
    return ()=>{controller.abort();clearInterval(interval);window.removeEventListener('hm-refresh',refresh)};
  },[id,round]);
  const link='/judge/login?e='+encodeURIComponent(id??'');
  useEffect(()=>{
    let cancelled=false;
    import('qrcode').then(q=>q.toDataURL(location.origin+link,{margin:3,width:320}))
      .then(url=>{if(!cancelled)setQr(url)}).catch(()=>{if(!cancelled)setQr('')});
    return ()=>{cancelled=true};
  },[link]);
  if(!active)return <Link className="btn-primary" href="/organizer/setup">Set up a hackathon</Link>;
  const teams=board?.teamCoverage??[];
  const selected=teams.find(t=>t.teamId===detail);
  const pending=teams.filter(t=>t.isUnderJudged).length;
  const activeStaff=staff.filter(s=>s.verified);
  const pin=staff.find(s=>s.id===person)?.pin;
  return <>
    {error && <p role="alert" className="error mb-4">Sync failed. {error}</p>}
    {!board ? !error && <p role="status">Loading tables…</p> :
    <div className="floor">
      <section className="min-w-0">
        <h2 className="text-2xl uppercase">Venue floor grid</h2>
        <p className="font-mono text-sm">{teams.length} {teams.length===1?'table':'tables'} · {pending} under-judged · Round {board.roundNumber}</p>
        <div className="flex gap-3 flex-wrap my-5">
          {['View all','Needs judge','Completed'].map((text,i)=>
            <button className={'neo-btn uppercase font-mono text-xs '+(i===filter?'black-btn':'')} key={text} aria-pressed={i===filter} onClick={()=>select(i)}>
              {text} ({[teams.length,pending,teams.length-pending][i]})
            </button>)}
        </div>
        <div className="tables">
          {teams.filter(t=>!filter || t.isUnderJudged===(filter===1)).map(t=>
            <Tile key={t.teamId} id={t.teamId} table={t.tableNumber} name={t.name} count={t.judgeCount} target={board.targetJudgeCount} needs={t.isUnderJudged} open={open}/>)}
        </div>
        {!teams.length ? <div className="neo-card-flat p-6">No tables yet. <Link className="underline" href="/organizer/setup">Import a roster</Link></div> :
          (filter===1&&!pending || filter===2&&pending===teams.length) && <p>No tables match this filter.</p>}
      </section>
      <aside className="space-y-5 min-w-0">
        <section className="neo-card bg-white p-4 text-[#111111]">
          <h3 className="uppercase font-extrabold text-[#111111]"><span className={error?'text-rose':'text-emerald'}>●</span> Live staff pulse</h3>
          <p className="font-mono text-xs text-[#57534E] mb-4">Last sync {updated} · Every 15s</p>
          <p className="text-[#111111]"><b className="font-mono text-3xl font-semibold text-[#111111]">{board.summary.totalJudges}</b> judges · {board.summary.totalMentors} mentors</p>
          <p className="text-xs text-[#57534E]">Active passes · {teams.length-pending}/{teams.length} tables covered</p>
          <ul className="border-t border-outline mt-4 py-3 font-mono text-xs text-[#111111]">
            {activeStaff.slice(0,4).map(s=><li className="truncate py-1" key={s.id}>{s.name} · {s.role}</li>)}
          </ul>
          <Link className="btn-primary w-full" href="/organizer/judges">Invite staff by email →</Link>
        </section>
        <section className="neo-card bg-white p-4 text-[#111111]">
          <h3 className="uppercase font-extrabold text-[#111111]">Judge desk check-in QR</h3>
          <p className="text-xs text-[#57534E]">Scan to open the staff portal</p>
          {qr?<img className="border-2 border-[#111111] rounded-lg w-40 my-4 mx-auto bg-white" src={qr} alt="Staff check-in QR"/>:<Link className="underline text-[#111111]" href={link}>Open check-in</Link>}
          <label className="label text-[#111111]" htmlFor="pass">Private staff PIN</label>
          <select id="pass" value={person} onChange={e=>{choose(e.target.value);announce('')}} className="bg-white text-[#111111] border-[#111111]">
            <option value="">Select a pass</option>
            {staff.filter(s=>s.pin).map(s=><option key={s.id} value={s.id}>{s.name} · {s.email}</option>)}
          </select>
          <button className="btn w-full mt-3" disabled={!pin} onClick={()=>pin&&void copyText(pin).then(()=>announce('PIN copied.')).catch(e=>announce(messageOf(e)))}>Copy PIN</button>
          <p className="text-xs mt-2 text-[#57534E]" role="status">{notice}</p>
        </section>
      </aside>
    </div>}
    {selected && <Modal title={selected.name} close={()=>open('')}>
      <p className="font-mono my-3">Table {selected.tableNumber} · {selected.teamCode}</p>
      <p>Judged by {selected.judgeNames.join(', ')||'no judges yet'}</p>
      {selected.checks.map(c=><p key={c.round}>Round {c.round} · {c.submitted} submitted · {c.assigned} assigned {c.pending.length?'· Waiting for '+c.pending.join(', '):''}</p>)}
      <Link className="btn-primary mt-4" href="/organizer/judges">Manage staff</Link>
    </Modal>}
  </>
}
