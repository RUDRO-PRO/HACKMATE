import { useEffect, useRef, useState } from 'react';
import { signatureKeys, signatureSize, type Signature, type SignatureKey } from '@hackmate/shared/certificateLayout';
import { decodeSignature, extractSignature, type InkTint, type SignatureSource } from '@/lib/signatureExtract';
import { SignaturePlacement } from './Properties';
import { messageOf, type CertificateTemplate } from '@/lib/api';

type Props = {
  template: CertificateTemplate;
  signatures: Signature[];
  selected: string;
  select: (key: SignatureKey) => void;
  update: (key: SignatureKey, slot?: Signature) => void;
  setProcessing: (busy: boolean) => void;
};

export function Signatures(props: Props) {
  return <section className="space-y-2 border-t border-[#111111]/20 pt-3 text-xs" aria-label="Signatures">
    <h3 className="text-sm font-extrabold">Signatures</h3>
    <p className="text-[#57534E]">PNG, JPG or WebP · up to 2 MB. Only the cleaned ink is saved.</p>
    {signatureKeys.map(slot=><Slot key={slot} {...props} slot={slot}/>)}
  </section>;
}

const button='rounded-md border border-[#111111] bg-[#FBF5E6] px-2 py-1.5 text-xs font-bold hover:bg-[#F5ECD7]';
function Slot({slot,signatures,template,selected,select,update,setProcessing}: Props & {slot:SignatureKey}) {
  const value=signatures.find(s=>s.key===slot);
  const label=slot==='signature1'?'Signature 1':'Signature 2';
  const input=useRef<HTMLInputElement>(null);
  const [threshold,setThreshold]=useState(210);
  const [tint,setTint]=useState<InkTint>('Original');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [source,setSource]=useState<SignatureSource>();
  const output=useRef<string | undefined>(undefined);
  const attempt=useRef(0);

  // Keep the photo in memory for reversible cleanup. Reloads and undo start from the saved ink.
  useEffect(()=>{
    if (value?.imageData===output.current) return;
    attempt.current++;
    output.current=value?.imageData;
    setSource(undefined);
    setThreshold(210);
    setTint('Original');
    setBusy(false);
    setError('');
  },[value?.imageData]);
  useEffect(()=>()=>{ attempt.current++; },[]);
  useEffect(()=>{
    if (!busy) return;
    setProcessing(true);
    return ()=>setProcessing(false);
  },[busy,setProcessing]);

  function apply(photo: SignatureSource, cutoff: number, color: InkTint, replace=false) {
    setThreshold(cutoff);
    setTint(color);
    try {
      const {imageData,ratio}=extractSignature(photo,cutoff,color);
      output.current=imageData;
      const size=signatureSize(value?.widthPercent ?? Math.min(22,12*ratio*template.height/template.width),ratio,template);
      update(slot,{
        key:slot, enabled:replace || (value?.enabled ?? true), imageData, ...size,
        xPercent:value?.xPercent ?? (slot==='signature1'?27:73), yPercent:value?.yPercent ?? 82,
      });
      setError('');
    } catch (e) { setError(messageOf(e)); }
  }

  async function process(file?: File, cutoff=210, color: InkTint='Original') {
    if (!file && source) return apply(source,cutoff,color);
    const request=++attempt.current;
    setBusy(true);
    setError('');
    try {
      let blob:Blob;
      if (file) blob=file;
      else {
        if (!value?.imageData.startsWith('data:image/png;base64,')) throw new Error('Replace this signature to clean it.');
        const bytes=Uint8Array.from(atob(value.imageData.slice(22)),c=>c.charCodeAt(0));
        blob=new Blob([bytes],{type:'image/png'});
      }
      const photo=await decodeSignature(blob);
      if (request!==attempt.current) return;
      setSource(photo);
      apply(photo,cutoff,color,!!file);
    } catch (e) {
      if (request===attempt.current) setError(messageOf(e));
    } finally { if (request===attempt.current) setBusy(false); }
  }

  return <fieldset disabled={busy} aria-label={label}
    className={'min-w-0 space-y-2 rounded-lg border-2 bg-[#F5ECD7] p-2.5 '+(selected===slot?'border-[#F15A14]':'border-[#111111]')}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>{label}</strong>
      <input type="file" ref={input} className="hidden" accept="image/png,image/jpeg,image/webp"
        aria-label={'Upload '+label} onChange={e=>{
          const file=e.target.files?.[0];
          e.target.value='';
          if (file) void process(file);
        }}/>
      <button type="button" className={button} onClick={()=>input.current?.click()}>
        {busy?'Cleaning…':value?'Replace':'Upload Signature'}
      </button>
    </div>
    {value && <>
      <button className="block w-full rounded-md border border-stone-400 bg-white p-1"
        aria-label={'Select '+label} aria-pressed={selected===slot} onClick={()=>select(slot)}>
        <img className="mx-auto h-14 max-w-full object-contain" src={value.imageData} alt={label+' cleaned preview'}/>
      </button>
      <div className="flex justify-between">
        <button className={button} aria-pressed={value.enabled} onClick={()=>update(slot,{...value,enabled:!value.enabled})}>
          {value.enabled?'Hide':'Show'}
        </button>
        <button className="px-1 font-bold text-[#972B0F] underline" onClick={()=>update(slot)}>Remove</button>
      </div>
    </>}
    {(source || value) && <>
      {value && !source && <p className="text-[#57534E]">Cleanup uses the saved ink. Replace to start from the original photo.</p>}
      <label className="block font-semibold">Paper removal sensitivity <output className="float-right">{threshold}</output>
        <input aria-label="Paper removal sensitivity" className="mt-1 block w-full accent-[#F15A14]" type="range"
          min={140} max={245} value={threshold} onChange={e=>void process(undefined,e.target.valueAsNumber,tint)}/>
      </label>
      <div className="grid grid-cols-3 gap-1">
        {(['Original','Black','Blue'] as const).map(color=><button key={color} className={button+' aria-pressed:bg-[#111111] aria-pressed:text-white'}
          aria-pressed={tint===color} onClick={()=>void process(undefined,threshold,color)}>{color}</button>)}
      </div>
    </>}
    {value && selected===slot && <SignaturePlacement slot={value} template={template}
      change={next=>update(slot,next)}/>}
    {error && <p role="alert" className="font-bold text-[#972B0F]">{error}{value?' The previous ink is still on the layout.':''}</p>}
  </fieldset>;
}
