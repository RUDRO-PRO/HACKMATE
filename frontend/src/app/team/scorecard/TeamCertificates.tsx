'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, messageOf, type CertificateTemplate } from '@/lib/api';
import { loadImageFromBlob } from '@/lib/certificate';
import { asset, certificateFile, filename, renderCertificate, saveFile, type Values } from '@/lib/certificateRenderer';

type Member = { name:string; certificateId:string; values:Values };
type Packet = { released:boolean; teamId:string; teamName:string; eventName:string; award:string; rank:string;
  members: Member[]; config: CertificateTemplate|null };
const path = '/api/team/certificates';
const button = 'rounded-lg border-2 border-[#111111] px-3 py-2 text-xs font-bold shadow-[2px_2px_0_#111111] disabled:opacity-50';
const held = "Certificates are not released yet. Once the organizer finalizes results, each team member's named certificate will appear here.";

export function TeamCertificates({token,teamId,logout}:{token:string;teamId:string;logout:()=>void}) {
  const [data,setData] = useState<Packet>();
  const [error,fail] = useState('');
  const [busy,setBusy] = useState('');
  const [preview,show] = useState<{id:string;src:string}>();
  const job = useRef<AbortController|null>(null);
  const run = useCallback(async (format:'preview'|'png'|'pdf'|'zip'|'refresh',id='')=>{
    if (job.current) return;
    const ctrl = new AbortController();
    job.current = ctrl;
    setBusy(format); fail('');
    try {
      // Revalidate membership, edition and release on every request, including ZIP.
      const response = await asset(path,token,ctrl.signal);
      const packet:Packet = (await response.json()).data;
      ctrl.signal.throwIfAborted();
      if (packet?.teamId !== teamId || typeof packet.released!=='boolean') throw new Error('Could not verify your team certificates.');
      packet.members = packet.released && Array.isArray(packet.members)
        ? packet.members.filter(m=>typeof m?.name==='string' && m.name.trim() && typeof m.certificateId==='string') : [];
      setData(packet);
      show(prev=>prev && packet.members.some(m=>m.certificateId===prev.id) ? prev : undefined);
      if (format==='refresh' || !packet.released || !packet.members.length) return;
      const template = packet.config;
      if (!template || !Array.isArray(template.fields)) throw new Error('Certificate layout unavailable. Contact your organizer.');
      const selected = packet.members.filter(m=>format==='zip' || m.certificateId===id);
      if (!selected.length) throw new Error('Your certificate changed. Select the updated name.');
      const art = await asset('/api/team/certificate-template/image',token,ctrl.signal);
      const {image,revoke} = await loadImageFromBlob(await art.blob());
      try {
        const canvas = document.createElement('canvas');
        const files:Record<string,Uint8Array> = {};
        for (const [index,member] of selected.entries()) {
          ctrl.signal.throwIfAborted();
          const values = {...member.values, participantName:member.name, teamName:packet.teamName,
            verificationId:member.certificateId, qr:window.location.origin+'/verify/'+member.certificateId};
          await renderCertificate(canvas,image,template.fields,values,path,token,member.certificateId,ctrl.signal);
          ctrl.signal.throwIfAborted();
          const name = filename(packet.teamName,member.name);
          if(format==='preview') show({id,src:canvas.toDataURL('image/png')});
          else if(format==='zip') files[(index+1)+'-'+name+'.pdf']=new Uint8Array(await (await certificateFile(canvas,'pdf')).arrayBuffer());
          else {
            const blob = await certificateFile(canvas,format);
            ctrl.signal.throwIfAborted();
            saveFile(blob,name+'.'+format);
          }
        }
        if(format==='zip'){
          const {zipSync}=await import('fflate');
          ctrl.signal.throwIfAborted();
          saveFile(new Blob([Uint8Array.from(zipSync(files,{level:0}))],{type:'application/zip'}),filename(packet.teamName,'Certificates')+'.zip');
        }
      } finally { revoke(); }
    } catch(e) {
      if(ctrl.signal.aborted) return;
      if(e instanceof ApiError && e.status===401) logout();
      else { show(undefined); fail(messageOf(e)); }
    } finally {
      if(job.current===ctrl){job.current=null;setBusy('');}
    }
  },[teamId,token,logout]);
  useEffect(()=>{
    const reload = () => { if (!document.hidden) void run('refresh'); };
    reload();
    const timer = setInterval(reload,30000);
    document.addEventListener('visibilitychange',reload);
    return ()=>{job.current?.abort();job.current=null;clearInterval(timer);document.removeEventListener('visibilitychange',reload);};
  },[run]);
  return <section id="certificates" aria-label="Team Certificates" className="mt-5 scroll-mt-36 space-y-4 rounded-xl border-2 border-[#111111] bg-white p-4 font-sans tabular-nums text-[#111111] shadow-[4px_4px_0px_#111111]">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-extrabold">Team Certificates</h2>
      <button className="text-xs font-bold underline" disabled={!!busy} onClick={()=>void run('refresh')}>Refresh certificates</button>
    </div>
    {error && <p className="error" role="alert">{error} <button className="underline" onClick={()=>void run('refresh')}>Retry</button></p>}
    {!data ? !error && <p role="status">Checking certificates…</p> : !data.released ? <p className="text-sm text-[#57534E]">{held}</p> :
      !data.members.length ? <p className="text-sm">No eligible names are recorded for this team. Contact your organizer to check the roster.</p> :
      <>
        <div className="grid gap-3 md:grid-cols-2">{data.members.map(m=>
          <article key={m.certificateId} aria-label={m.name} className="min-w-0 space-y-3 rounded-xl border-2 border-[#111111] bg-[#FAF9F5] p-4">
            <div><h3 className="break-words text-lg font-extrabold">{m.name}</h3>
              <p className="text-sm text-[#57534E]">{data.teamName} · {data.award}{data.rank && ' · '+data.rank}</p></div>
            {preview?.id===m.certificateId && <img alt={'Certificate for '+m.name} src={preview.src} className="w-full border border-[#111111]"/>}
            <div className="flex flex-wrap gap-2">
              <button className={button+' bg-white'} disabled={!!busy} onClick={()=>preview?.id===m.certificateId ? show(undefined) : void run('preview',m.certificateId)}>{preview?.id===m.certificateId?'Close preview':'Preview'}</button>
              {(['png','pdf'] as const).map(format=><button key={format} className={button+(format==='png'?' bg-[#F15A14]':' bg-[#111111] text-white')} disabled={!!busy}
                onClick={()=>void run(format,m.certificateId)}>Download {format.toUpperCase()}</button>)}
            </div>
            <a className="block text-xs font-bold underline" target="_blank" rel="noreferrer" href={'/verify/'+m.certificateId}>Verify certificate · {m.certificateId.slice(-10)}</a>
          </article>)}</div>
        {data.members.length>1 && <button className={button} disabled={!!busy} onClick={()=>void run('zip')}>Download all PDFs (ZIP)</button>}
      </>}
    {busy && busy!=='refresh' && <p role="status" className="text-sm">Preparing {busy}…</p>}
  </section>;
}
