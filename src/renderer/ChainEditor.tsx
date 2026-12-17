import { useState } from 'react';
import { z } from 'zod';
import { chainSteps, processStep, templates, type ProcessStep } from '../shared/processing';
import { Fields, JsonEditor, type EditorMedia } from './WorkshopEditor';

const processors=processStep.options.map(option=>({
  type:option.shape.type.value,spec:z.toJSONSchema(option,{io:'input'}) as Parameters<typeof Fields>[0]['spec']
}));
const title=(s:string)=>s.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,x=>x.toUpperCase());
export default function ChainEditor({steps,change,media}:{
  steps:ProcessStep[];change(steps:ProcessStep[]):void;media:EditorMedia
}) {
  const [next,select]=useState<string>('gain'),[open,expand]=useState(-1);
  const update=(i:number,p:ProcessStep)=>change(steps.map((old,j)=>i===j?p:old));
  const move=(i:number,target:number)=>{
    const result=steps.slice(); result.splice(target,0,...result.splice(i,1));change(result);expand(target);
  };
  const add=()=>{
    const spec=processors.find(p=>p.type===next)!.spec;
    const required='reference' in (spec.properties??{}) && (spec as {required?:string[]}).required?.includes('reference');
    const init:Record<string,unknown>={type:next};
    if(required) init.reference={assetId:media.assets.find(a=>a.format!=='mid')?.id};
    if(next==='warp') init.anchors=[{source:.1,target:.2}];
    const parsed=processStep.safeParse(init);
    const defaults=Object.fromEntries(Object.entries(spec.properties??{}).filter(([,v])=>v.default!==undefined).map(([key,v])=>[key,v.default]));
    expand(steps.length); change([...steps,parsed.success?parsed.data:{...defaults,...init} as ProcessStep]);
  };
  return <>
    {steps.map((p,i)=>{
      const processor=processors.find(item=>item.type===p.type)!;
      return <section key={i+'-'+p.type} className={'wk-step'+(p.bypass?' bypass':'')}>
        <div className="wk-row">
          <button className="wk-step-title" onClick={()=>expand(open===i?-1:i)} aria-expanded={open===i}>
            <span>{String(i+1).padStart(2,'0')}</span>{title(p.type)}
          </button>
          <label><input type="checkbox" checked={p.bypass} onChange={e=>update(i,{...p,bypass:e.target.checked})}/>Bypass</label>
          <button className="mini-button" aria-label="Move up" disabled={!i} onClick={()=>move(i,i-1)}>↑</button>
          <button className="mini-button" aria-label="Move down" disabled={i===steps.length-1} onClick={()=>move(i,i+1)}>↓</button>
          <button className="mini-button" onClick={()=>{change(steps.filter((_,j)=>j!==i));expand(-1);}}>Remove</button>
        </div>
        {open===i && <>
          <Fields spec={processor.spec} skip={['type','bypass']} value={p} media={media} change={v=>update(i,v as ProcessStep)}/>
          {p.type==='pitchTime' && <p>Stretch sets duration. Pitch envelope values add semitones. Try percussive mode for attacks and smooth for sustained notes.</p>}
          {['speed','pitchTime','envelope'].includes(p.type) && <p>Point times run from 0 to 1. {p.type==='speed'?'Values set playback rate.':p.type==='envelope'?'Values set gain in dB.':''}</p>}
          {p.type==='warp' && <p>Map source seconds to output seconds in increasing order. Unmapped audio at the end retains its length.</p>}
        </>}
      </section>;
    })}
    <div className="wk-row">
      <label className="wk-fill">Processor<select value={next} onChange={e=>select(e.target.value)}>{processors.map(p=><option key={p.type} value={p.type}>{title(p.type)}</option>)}</select></label>
      <button className="secondary-button" disabled={steps.length>=64} onClick={add}>Add step</button>
    </div>
    <label>Append a starter chain<select value="" onChange={e=>{
      const preset=templates[Number(e.target.value)];if(preset) change([...steps,...preset.steps]);
    }}><option value="" disabled>Choose a starting point…</option>{templates.map((p,i)=><option key={p.name} value={i} disabled={steps.length+p.steps.length>64}>{p.name}</option>)}</select></label>
    <JsonEditor value={steps} apply={change} schema={chainSteps} label="Chain JSON"/>
  </>;
}
