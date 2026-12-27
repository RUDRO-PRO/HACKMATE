import {useEffect,useRef,useState} from 'react';
import {Layers,Lightbulb,Rocket,Timer} from 'lucide-react';

export function PitchClock({table,teamName,isOnline=true,queued}:{table:string;teamName?:string;isOnline?:boolean;queued:number}){
  const [remaining,setRemaining]=useState(180);
  const [end,start]=useState(0);
  useEffect(()=>{
    if(!end)return;
    const tick=()=>{
      const seconds=Math.max(0,Math.ceil((end-Date.now())/1000));
      setRemaining(seconds);
      if(!seconds)start(0);
    };
    const timer=setInterval(tick,200);
    return ()=>clearInterval(timer);
  },[end]);
  const label=end?'Pause pitch timer':remaining?'Start pitch timer':'Restart pitch timer';
  const offlineQueued = !isOnline || queued > 0;
  return <div className="pitch mx-auto mt-2 flex max-w-3xl flex-wrap items-center justify-between gap-2">
    <div className="flex min-w-0 flex-1 items-center gap-1.5">
      <strong className="shrink-0 rounded-full border-2 border-[#111111] bg-[#111111] px-2.5 py-1 font-sans text-xs font-extrabold tabular-nums text-[#FAF9F5]">{table}</strong>
      {teamName && <span className="min-w-0 truncate text-xs font-extrabold text-[#111111]">{teamName}</span>}
    </div>
    <span
      className={`shrink-0 rounded-full border-2 border-[#111111] px-2 py-1 font-sans text-[10px] font-extrabold uppercase tabular-nums ${
        offlineQueued ? 'bg-[#F15A14] text-[#111111]' : 'bg-[#15803D] text-[#FFFFFF]'
      }`}
    >
      {queued ? `Offline queued (${queued})` : !isOnline ? 'Offline' : 'Synced'}
    </span>
    <button type="button" className="neo-btn min-h-[44px] shrink-0 font-sans text-sm font-extrabold tabular-nums" title={label} aria-label={label} data-warning={remaining<30}
      onClick={()=>{if(end)start(0);else{if(!remaining)setRemaining(180);start(Date.now()+1000*(remaining||180))}}}>
      <Timer size={16} fill="#F15A14"/>
      {String(Math.floor(remaining/60)).padStart(2,'0')}:{String(remaining%60).padStart(2,'0')}
    </button>
  </div>
}

export function Mark({index}:{index:number}){
  const Icon=[Lightbulb,Layers,Rocket][index%3]!;
  return <><span className="criterion-id">{String(index+1).padStart(2,'0')}</span>
    <Icon className="shrink-0" size={38} fill="#ff9d64" strokeWidth={1.6} aria-hidden/></>
}

function Wave({stream}:{stream:MediaStream|null}){
  const line=useRef<SVGPathElement>(null);
  useEffect(()=>{
    if(!stream||!window.AudioContext)return;
    let ctx:AudioContext|undefined;
    let frame=0;
    try{
      ctx=new AudioContext();
      const analyser=ctx.createAnalyser();
      ctx.createMediaStreamSource(stream).connect(analyser);
      analyser.fftSize=1024;
      const samples=new Uint8Array(analyser.fftSize);
      const draw=()=>{
        analyser.getByteTimeDomainData(samples);
        let path='';
        for(let i=0;i<64;i++){
          let peak=0;
          for(let j=i*16;j<(i+1)*16;j++)peak=Math.max(peak,Math.abs(samples[j]!-128));
          const h=Math.min(14,1+peak*.5);
          path+='M'+(i*5+2)+' '+(16-h)+'v'+2*h;
        }
        line.current?.setAttribute('d',path);
        frame=requestAnimationFrame(draw);
      };
      draw();
    }catch{/* The recording can continue without a visualizer. */}
    return ()=>{cancelAnimationFrame(frame);void ctx?.close()};
  },[stream]);
  return <svg aria-hidden className="w-full h-8" viewBox="0 0 320 32" preserveAspectRatio="none">
    <path ref={line} stroke="#111" strokeWidth="2.5" strokeLinecap="round"
      d={Array.from({length:64},(_,i)=>{const h=2+Math.round(11*Math.abs(Math.sin(i*.32)*Math.cos(i*.13)));return 'M'+(5*i+2)+' '+(16-h)+'v'+2*h}).join('')}/>
  </svg>
}

export function Recorder({stream,seconds,disabled,hasAudio,begin,stop}:{
  stream:MediaStream|null;seconds:number;disabled:boolean;hasAudio:boolean;begin:()=>Promise<void>;stop:()=>void
}){
  const press=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const held=useRef(false);
  const waiting=useRef(false);
  useEffect(()=>()=>clearTimeout(press.current),[]);
  function record(){
    if(waiting.current)return;
    waiting.current=true;
    void begin().finally(()=>{waiting.current=false});
  }
  function release(){
    clearTimeout(press.current);
    if(held.current)stop();
  }
  return <button type="button" disabled={disabled&&!stream} className="neo-btn signal voice min-h-[52px] w-full touch-manipulation active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
    title="Record by holding, or tap once to start and again to stop"
    onContextMenu={e=>e.preventDefault()}
    onPointerDown={e=>{
      if(!e.isPrimary || e.button!==0)return;
      e.currentTarget.setPointerCapture(e.pointerId);
      held.current=false;
      if(!stream)press.current=setTimeout(()=>{held.current=true;record()},250);
    }}
    onPointerUp={e=>{if(e.isPrimary)release()}}
    onPointerCancel={release}
    onClick={e=>{
      if(held.current&&e.detail){held.current=false;return}
      if(stream)stop();else record();
    }}>
    <span className="font-sans text-sm font-extrabold tabular-nums">
      {stream
        ? `Stop recording · 00:${String(seconds).padStart(2,'0')} / 00:30`
        : hasAudio
          ? 'Tap or hold to re-record (00:30 max)'
          : 'Tap or hold for 30s voice note'}
    </span>
    <Wave key={stream?.id} stream={stream}/>
    <small className="font-sans text-[11px] font-bold">Hold to record · Tap to start or stop</small>
  </button>
}
