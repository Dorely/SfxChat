import { regionSpec, type Region, type RegionSpec, type ChopInput, type SourceRef } from '../shared/samples';
import type { DocumentRecord } from '../shared/documents';
import type { Asset } from '../shared/types';
import { Documents, type Origin } from './documents';
import type { FrameSource } from './dsp';
import { yieldWork } from './dsp';
import { estimatePitch } from './measure';
import { bounds, clamp, db, fades, gain, mono, peakOf, type Sound } from './wave';
import type { WorkbenchService } from './service';

export interface Material extends Sound {
  asset: Asset; startFrame: number; endFrame: number;
  sample?: DocumentRecord<Region>;
  loop?: { startFrame: number; endFrame: number };
}

async function crossing(source: FrameSource, frame: number, radius: number) {
  if (!radius || frame <= 0 || frame >= source.frames) return frame;
  const start = Math.max(0,frame-radius-1), end = Math.min(source.frames,frame+radius+1);
  const channels = await source.read(start,end);
  let best = frame, score = Infinity;
  for (let i = 1; i < end-start; i++) {
    let amplitude = 0, crosses = false;
    for (const ch of channels) {
      if (ch[i] * ch[i-1] <= 0) crosses = true;
      amplitude = Math.max(amplitude,Math.abs(ch[i]));
    }
    const cost = (crosses ? 0 : 1) + amplitude + Math.abs(i+start-frame) / radius * 0.01;
    if (cost < score) { best = i + start; score = cost; }
  }
  return best;
}
export function validateRegion(channels:number,raw:RegionSpec,first:number,last:number) {
  if (first >= last) throw new Error('Snapping removed this sample. Choose a smaller snap radius.');
  if (raw.markers.some(m => m.frame < first || m.frame >= last)) throw new Error('A marker falls outside the region.');
  if (raw.loop && (raw.loop.startFrame < first || raw.loop.endFrame > last || raw.loop.startFrame >= raw.loop.endFrame)) throw new Error('The sustain loop must lie inside this sample.');
  if ((raw.channel === 'right' || raw.channel === 'side') && channels < 2) throw new Error('Choose a stereo source for right or side.');
}

export async function resolveRegion(source: FrameSource, asset: Asset, raw: RegionSpec, origin: Origin): Promise<Region> {
  const { start, end } = bounds(source,raw), rate = source.sampleRate;
  const frames = (ms: number) => Math.round(ms * rate / 1000);
  const radius = frames(raw.snapMs);
  const first = await crossing(source,Math.max(0,start-frames(raw.preMs)),radius);
  const last = await crossing(source,Math.min(source.frames,end+frames(raw.postMs)),radius);
  validateRegion(source.channels,raw,first,last);
  const block = Math.min(last-first, Math.round(rate * 0.25));
  const anchor = raw.loop?.startFrame ?? raw.markers.find(m => m.role === 'sustain')?.frame ?? first + Math.floor((last-first)*0.25);
  const from = clamp(anchor-Math.floor(block/2), first, last-block);
  const pitch = estimatePitch(mono(await source.read(from, from+block)),rate);
  return { ...raw, startSeconds:undefined, endSeconds:undefined, startFrame:first, endFrame:last, preMs:0, postMs:0, snapMs:0,
    hash: asset.hash, channels: source.channels, sampleRate:rate, ...pitch, observedBy: origin, requested: raw };
}
export function pinSource(docs: Documents, service: WorkbenchService, projectId: string, source: SourceRef): SourceRef {
  if ('assetId' in source) {
    if (service.store.asset(source.assetId,projectId).format === 'mid') throw new Error('Render MIDI to audio before sampling.');
    return source;
  }
  const record = docs.get<Region>(projectId,source.sampleId,source.revision,'sample');
  return { sampleId:record.id, revision:record.revision };
}
export async function readMaterial(service: WorkbenchService, docs: Documents, projectId: string, input: SourceRef): Promise<Material> {
  const sample = 'sampleId' in input ? docs.get<Region>(projectId,input.sampleId,input.revision,'sample') : undefined;
  const region = sample?.content;
  const asset = service.store.asset('assetId' in input ? input.assetId : region!.assetId,projectId);
  if (region && region.hash !== asset.hash) throw new Error('This region belongs to another source hash.');
  return service.media.withSource(asset, async source => {
    const { start, end } = bounds(source, 'assetId' in input ? input : region!);
    if ((end-start) * source.channels * 4 > 192 * 1024 ** 2) throw new Error('Choose a smaller region to render (192 MiB decoded maximum).');
    const channels = Array.from({ length:source.channels }, () => new Float32Array(end-start));
    const chunk = 524288;
    for (let at=start;at<end;at+=chunk) {
      const data = await source.read(at, Math.min(end,at+chunk));
      for (let c=0;c<channels.length;c++) channels[c].set(data[c],at-start);
    }
    const out: Material = { channels, sampleRate: source.sampleRate, asset, startFrame:start, endFrame:end, sample };
    if (!region) return out;
    switch (region.channel) {
      case 'mono': out.channels = [mono(channels)]; break;
      case 'left': out.channels = [channels[0]]; break;
      case 'right': out.channels = [channels[1]]; break;
      case 'mid':
      case 'side': {
        const sign = region.channel === 'side' ? -1 : 1;
        out.channels = [channels[0].map((x,i) => (x + sign * (channels[1] ?? channels[0])[i]) / 2)];
        break;
      }
    }
    const factor = gain(region.gainDb) / (region.normalize ? peakOf(out) || 1 : 1);
    for (const channel of out.channels) {
      if (region.reverse) channel.reverse();
      const edge = (ms: number) => Math.min(Math.floor(channel.length/2), Math.round(ms * source.sampleRate / 1000));
      fades(channel,edge(region.fadeInMs),edge(region.fadeOutMs));
      if (factor !== 1) for (let i=0;i<channel.length;i++) channel[i] *= factor;
    }
    if (region.loop) out.loop = region.reverse ?
      { startFrame:end - region.loop.endFrame, endFrame:end - region.loop.startFrame } :
      { startFrame:region.loop.startFrame - start, endFrame:region.loop.endFrame - start };
    return out;
  });
}

export async function chop(service: WorkbenchService, a: ChopInput, origin: Origin) {
  const asset = service.store.asset(a.id,a.projectId);
  const tempo = !a.bpm && (a.mode === 'beats' || a.mode === 'bars') ? (await service.media.analyze(asset,{musical:true,bins:1})).musical : undefined;
  return service.media.withSource(asset, async source => {
    const {start,end} = bounds(source,a), rate = source.sampleRate;
    const frames = (ms: number) => Math.max(1,Math.round(ms*rate/1000));
    const min = frames(a.minMs), gap = frames(a.silenceMs), max = a.maxMs ? frames(a.maxMs) : Infinity;
    if (max < min) throw new Error('Maximum length must be at least the minimum length.');
    const intervals: [number,number][] = [];
    const add = (first: number, last: number) => {
      if (last-first < min || intervals.length > a.limit) return;
      intervals.push([first, Math.min(first+max,last+Math.round(a.overlapMs*rate/1000),end)]);
    };
    if (a.mode === 'transients' || a.mode === 'silence') {
      const step = frames(5), chunk = step * Math.max(1, Math.floor(rate * 2 / step));
      let active = -1, lastSound = start, prior = -120, yielded = Date.now();
      for (let base = start; base < end && intervals.length <= a.limit; base += chunk) {
        const data = await source.read(base, Math.min(base+chunk,end)), n = data[0].length;
        for (let i=0; i<n; i+=step) {
          const from = base+i, to = Math.min(i+step,n);
          let sum = 0;
          for (const c of data) for (let j=i;j<to;j++) sum += c[j]*c[j];
          const level = db(Math.sqrt(sum / (data.length*(to-i))));
          if (level >= a.thresholdDb) {
            if (active < 0) active = from;
            else if (a.mode === 'transients' && level-prior >= a.sensitivityDb && from-active >= min) {
              add(active, from); active = from;
            }
            lastSound = base+to;
          } else if (active >= 0 && from-lastSound >= gap) {
            add(active, lastSound); active = -1;
          }
          prior = Math.max(level, prior - 4);
        }
        if (Date.now()-yielded > 25) { await yieldWork(); yielded = Date.now(); }
      }
      if (active >= 0) add(active,lastSound);
    } else {
      let cuts: number[] = [];
      switch (a.mode) {
        case 'manual': cuts = [...a.atFrames,...a.atSeconds.map(s => Math.round(s * rate))]; break;
        case 'markers': cuts = asset.acquisition?.recording?.markers.map(m => m.frame) ?? []; break;
        case 'equal': cuts = Array.from({length:a.count-1},(_,i) => start + Math.round((i+1)*(end-start)/a.count)); break;
        case 'beats':
        case 'bars':
          if (a.bpm) {
            const step = rate * 60 / a.bpm * (a.mode === 'bars' ? a.beatsPerBar : 1);
            for (let i=1; start+i*step < end && i <= 32000; i++) cuts.push(start+Math.round(i*step));
          } else {
            if (!tempo?.beats.length) throw new Error('No reliable beat grid. Supply bpm or use a different slicing mode.');
            cuts = (a.mode === 'bars' ? tempo.bars.map(b => b.seconds) : tempo.beats).map(s => Math.round(s*rate));
          }
      }
      if (a.mode === 'markers' && !cuts.length) throw new Error('No recording markers. Use manual cuts instead.');
      const edges = [start,...new Set(cuts.filter(c => c > start && c < end).sort((a,b) => a-b)),end];
      for (let i=1;i<edges.length;i++) add(edges[i-1],edges[i]);
    }
    const regions: Region[] = [];
    for (const [first,last] of intervals.slice(0,a.limit)) {
      const name = (a.name || asset.name).slice(0,225) + ' · ' + String(regions.length+1).padStart(2,'0');
      const item = regionSpec.parse({ ...a.options, assetId:a.id, name, startFrame:first,endFrame:last });
      regions.push(await resolveRegion(source,asset,item,origin));
    }
    return { regions, truncated:intervals.length > a.limit, sampleRate:rate };
  });
}
