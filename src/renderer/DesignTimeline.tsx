import type { Design, VoiceInfo } from '../shared/design';
import { layerTime } from '../shared/design-edit';
import type { SoundLibrary } from './DesignStrip';

export function Timeline({design,selected,choose,events,library,duration,originFrame,markers}:{
  design:Design;selected:string;choose(id:string):void;events?:VoiceInfo[];duration?:number;originFrame?:number;markers?:{id:string;frame:number;name?:string}[];library:SoundLibrary
}) {
  const rate=design.sampleRate;
  const rows=design.layers.map(l=>{
    const source=l.source;
    const fallback='durationMs' in source?source.durationMs:source.type==='sample' && 'assetId' in source.sample ?
      ((library.assets.find(a=>a.id===('assetId' in source.sample?source.sample.assetId:''))?.duration??.2)*1000) : 200;
    const duration=l.durationMs??fallback;
    const estimated=l.events?Array.from({length:Math.min(128,l.events.count)},(_,i)=>({
      at:layerTime(design,l)*1000/rate+i*l.events!.durationMs/l.events!.count,length:duration
    })):undefined;
    const segments=events?events.filter(e=>e.layer===l.id).map(v=>({at:(v.position??v.at)*1000/rate,length:(v.frames??1)*1000/rate})):
      estimated??Array.from({length:Math.min(64,l.repeat.count)},(_,i)=>({at:layerTime(design,l)*1000/rate+i*l.repeat.spacingMs,length:duration}));
    return {layer:l,segments};
  });
  const lead=originFrame===undefined?design.leadMs:originFrame*1000/rate;
  const cues=markers?.map(m=>({...m,ms:m.frame*1000/rate}))??design.markers.map(m=>({...m,ms:m.atMs+lead}));
  const end=duration?duration*1000:design.durationMs??rows.reduce((max,row)=>row.segments.reduce((m,seg)=>Math.max(m,seg.at+seg.length),max),Math.max(100,design.leadMs));
  const percent=(ms:number)=>Math.min(100,Math.max(0,100*ms/end))+'%';
  return <div className="ds-timeline">
    <div className="wk-row"><h3>{events?'Rendered events':'Estimated timing'}</h3><span>{(end/1000).toFixed(3)} s</span></div>
    {rows.map(({layer,segments})=><button className="ds-lane" key={layer.id} title={layer.id+' · '+layer.source.type} aria-pressed={selected===layer.id} onClick={()=>choose(layer.id)}>
      <span>{layer.mute?'× ':''}{layer.name??layer.id}</span>
      <span className="ds-track">
        {segments.slice(0,256).map((s,i)=><i key={i} style={{left:percent(s.at),width:percent(Math.min(end,s.at+s.length)-Math.max(0,s.at))}}/>)}
        <b style={{left:percent(lead)}}/>
        {cues.map(marker=><b key={marker.id} title={marker.name??marker.id} className="ds-marker" style={{left:percent(marker.ms)}}/>)}
      </span>
    </button>)}
    <div className="wk-row">
      {[...design.groups,...design.returns,{id:'master',name:'Master'}].map(bus=>
        <button className="mini-button" key={bus.id} aria-pressed={selected===bus.id} onClick={()=>choose(bus.id)}>{bus.name??bus.id}</button>)}
    </div>
  </div>;
}
