import { certificateFonts } from '@hackmate/shared/constants';
import type { CertificateField as Field } from '@/lib/api';
import { CERTIFICATE_FIELD_LABELS as labels } from '@/lib/certificate';
import { FontPicker } from './FontPicker';

const toggle = 'min-h-9 rounded-lg border-2 border-[#111111] bg-white px-2 font-bold aria-pressed:bg-[#111111] aria-pressed:text-white';
const options = Object.values(certificateFonts).flat();
export function Properties({ field:f, height, edit, font, upload, path }: {
  field: Field; height: number; edit:(patch:Partial<Field>)=>void; font?:string | undefined; upload:(file:File)=>void; path:string;
}) {
  const bold = f.fontWeight === 'bold' || f.fontWeight === '700';
  function slider(label:string,value:number,min:number,max:number,step:number,change:(n:number)=>void,suffix='%') {
    return <label className="block">
      <span className="flex justify-between font-bold">{label}<output>{Number(value.toFixed(2))}{suffix}</output></span>
      <input className="mt-1 block w-full accent-[#F15A14]" type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={e=>change(e.target.valueAsNumber)}/>
    </label>;
  }
  return <div className="space-y-3 border-t border-stone-300 pt-3 text-xs">
    <div className="flex items-center justify-between"><strong className="text-sm">{labels[f.key]}</strong>
      <button className="font-bold underline underline-offset-4" onClick={()=>edit({xPercent:50})}>Center X</button>
    </div>
    {f.key === 'award' && <label className="block">Award title
      <input className="mt-1 w-full" value={f.awardText ?? 'Participation'} maxLength={120} onChange={e=>edit({awardText:e.target.value})}/></label>}
    {f.key !== 'qr' && <>
      <label className="block font-bold">Font family
        <select className="mt-1 w-full rounded-lg border-2 border-[#111111] bg-white p-2 text-sm" value={f.fontFamily || 'Inter'}
          onChange={e=>edit({fontFamily:e.target.value})}>
          {options.map(name=><option key={name}>{name}</option>)}
          {font && <option value="Custom">{font}</option>}
        </select>
      </label>
      {slider('Font size',f.fontSizePct ?? (f.maxFontSize ?? f.fontSize)*100/height,600/height,Math.min(100,40000/height),0.05,
        n=>edit({fontSizePct:n,fontSize:Math.max(6,n*height/100),maxFontSize:Math.max(6,n*height/100)}))}
      <div className="grid grid-cols-3 gap-1.5">
        <button className={toggle} aria-label="Bold" aria-pressed={bold} onClick={()=>edit({fontWeight:bold?'400':'700'})}>B</button>
        <button className={toggle+' italic'} aria-label="Italic" aria-pressed={!!f.italic} onClick={()=>edit({italic:!f.italic})}>I</button>
        <button className={toggle} aria-label="Uppercase" aria-pressed={!!f.uppercase} onClick={()=>edit({uppercase:!f.uppercase})}>AA</button>
        {(['left','center','right'] as const).map(a=><button key={a} className={toggle+' capitalize'} aria-pressed={a===f.align} onClick={()=>edit({align:a})}>{a}</button>)}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input type="color" aria-label="Text color" className="h-8 !w-10 !p-0" value={f.color} onChange={e=>edit({color:e.target.value})}/>
        {['#111111','#FFFFFF','#B45309','#1E3A8A','#F15A14'].map(c=><button key={c} title={c} aria-label={c}
          className="size-7 rounded-full border-2 border-[#111111] aria-pressed:ring-2 aria-pressed:ring-stone-400 aria-pressed:ring-offset-1"
          style={{background:c}} aria-pressed={f.color.toUpperCase()===c} onClick={()=>edit({color:c})}/>)}
      </div>
      {slider('Letter spacing',f.letterSpacing ?? 0,-5,Math.max(24,f.letterSpacing??0),0.25,n=>edit({letterSpacing:n}),' px')}
    </>}
    {slider('Position X',f.xPercent,0,100,0.1,n=>edit({xPercent:n}))}
    {slider('Position Y',f.yPercent,0,100,0.1,n=>edit({yPercent:n}))}
    <details>
      <summary className="cursor-pointer font-bold">Box size &amp; advanced typography</summary>
      <div className="mt-3 space-y-3">
        {slider('Width',f.widthPercent??74,1,100,0.5,n=>edit({widthPercent:n}))}
        {slider('Height',f.heightPercent??12,1,100,0.5,n=>edit({heightPercent:n}))}
        {f.key!=='qr' && <>
          {slider('Line height',f.lineHeight??1.15,1,3,0.05,n=>edit({lineHeight:n}),'×')}
          {slider('Minimum size',f.minFontSize??6,1,Math.max(6,f.maxFontSize??f.fontSize),1,n=>edit({minFontSize:n}),' px')}
          <div className="grid grid-cols-3 gap-1">{(['top','middle','bottom'] as const).map(v=><button key={v} className={toggle+' capitalize'} aria-pressed={(f.verticalAlign??'middle')===v} onClick={()=>edit({verticalAlign:v})}>{v}</button>)}</div>
          <FontPicker path={path} custom={font} value={f.fontFamily??'Inter'} choose={fontFamily=>edit({fontFamily})}/>
          <label className="block">Custom typeface<input type="file" className="mt-1 w-full" accept=".ttf,.otf,.woff,.woff2" onChange={e=>{const file=e.target.files?.[0]; if(file) upload(file); e.target.value='';}}/></label>
        </>}
      </div>
    </details>
  </div>;
}
