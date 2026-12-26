import {useEffect,useRef,useState} from 'react';
import {Layers,Lightbulb,Rocket,Timer} from 'lucide-react';

export function PitchClock({table,queued}:{table:string;queued:number}){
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
  return <div className="pitch mx-auto max-w-3xl">
    <strong>Table {table}</strong>
    <button className="neo-btn" title={label} aria-label={label} data-warning={remaining<30}
      onClick={()=>{if(end)start(0);else{if(!remaining)setRemaining(180);start(Date.now()+1000*(remaining||180))}}}>
      <Timer size={18} fill="#F15A14"/>
      {String(Math.floor(remaining/60)).padStart(2,'0')}:{String(remaining%60).padStart(2,'0')}
    </button>
    <span className="neo-sticker">{queued?queued+' queued':'Offline ready'}</span>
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
  return <button type="button" disabled={disabled&&!stream} className="neo-btn signal voice"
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
    {stream?'Stop recording · '+seconds+' / 30s':hasAudio?'Hold to re-record voice note':'Hold to record 30s voice note'}
    <Wave key={stream?.id} stream={stream}/>
    <small className="font-mono">Hold to record · Tap to start or stop</small>
  </button>
}
