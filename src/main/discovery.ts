import { listeningCopy } from './preview';
import { createHash } from 'node:crypto';
import type { ExploreInput, MapPage, RangeInput, Reel, ReelEntry, ReelInput, SourceMap, WindowStats } from '../shared/discovery';
import type { WorkbenchService } from './service';
import { measure, measureMap } from './measure';
import type { JobContext } from './workshop';
import { bounds, clamp, fades, mono, peakOf, resample, seeded } from './wave';
import type { Asset } from '../shared/types';

function features(w: WindowStats) {
  return [w.rmsDb / 40, w.crestDb / 20, w.centroidHz / 6000, w.flatness * 3, w.flux * 2,
    w.pitchConfidence, w.width, w.transientsPerSecond / 16, (w.highDb-w.midDb)/40, (w.lowDb-w.midDb)/40];
}
function distance(a: number[], b: number[]) { let d = 0; for (let i = 0; i < a.length; i++) d += (a[i]-b[i]) ** 2; return d; }

function rank(map: SourceMap, a: ExploreInput, reference?: WindowStats) {
  const filters = Object.entries(a.filter ?? {}) as [keyof WindowStats, [number, number]][];
  const exclude = (a.exclude ?? []).map(interval => bounds(map, interval));
  let items = map.windows.filter(w => filters.every(([k,[low,high]]) => w[k] >= low && w[k] <= high)
    && !exclude.some(e => e.start < w.endFrame && e.end > w.startFrame));
  const gap = map.sampleRate * a.minGapMs / 1000, wanted = a.offset + a.limit, matched = items.length;
  const enoughSpace = (x: WindowStats, y: WindowStats) => x.startFrame >= y.endFrame + gap || y.startFrame >= x.endFrame + gap;
  switch (a.strategy) {
    case 'even': {
      const take = Math.min(wanted, items.length);
      items = Array.from({ length: take }, (_, i) => items[Math.floor((i + 0.5) * items.length / take)]);
      break;
    }
    case 'loudest': items.sort((a,b) => b.rmsDb-a.rmsDb); break;
    case 'quiet': items.sort((a,b) => a.rmsDb-b.rmsDb); break;
    case 'transients': items.sort((a,b) => b.transientsPerSecond-a.transientsPerSecond || b.crestDb-a.crestDb); break;
    case 'bright': items.sort((a,b) => b.centroidHz-a.centroidHz); break;
    case 'tonal': items.sort((a,b) => b.pitchConfidence-a.pitchConfidence); break;
    case 'noise': items.sort((a,b) => b.flatness-a.flatness); break;
    case 'similar': {
      if (!reference) throw new Error('For similarity supply like with an assetId and optional range.');
      const ref = features(reference), scores = new Map(items.map(w => [w, distance(features(w),ref)]));
      items.sort((a,b) => scores.get(a)! - scores.get(b)!);
      break;
    }
    case 'random': {
      const random = seeded(a.seed);
      for (let i = items.length - 1; i > 0; i--) { const k = Math.floor(random() * (i+1)); [items[i],items[k]] = [items[k],items[i]]; }
      break;
    }
    case 'diverse': {
      if (!items.length) break;
      const vectors = items.map(features), chosen: WindowStats[] = [], distances = new Float64Array(items.length).fill(Infinity);
      let index = items.reduce((best,w,i) => w.rmsDb > items[best].rmsDb ? i : best, 0);
      while (chosen.length < Math.min(wanted,512) && index >= 0) {
        const prev = items[index], vector = vectors[index];
        chosen.push(prev);
        let score = -1; index = -1;
        for (let j = 0; j < items.length; j++) {
          if (!enoughSpace(prev, items[j])) distances[j] = -1;
          else distances[j] = Math.min(distances[j], distance(vectors[j], vector));
          if (distances[j] > score) { index = j; score = distances[j]; }
        }
      }
      items = chosen;
      break;
    }
  }
  if (gap && a.strategy !== 'diverse') {
    const occupied = new Uint8Array(map.windows.length), take: WindowStats[] = [];
    const span = Math.ceil(gap / map.windowFrames);
    for (const item of items) {
      const i = (item.startFrame-map.startFrame)/map.windowFrames;
      if (occupied[i]) continue;
      take.push(item);
      occupied.fill(1, Math.max(0,i-span), i+span+1);
      if (take.length >= wanted) break;
    }
    items = take;
  }
  return { matched, windows: items.slice(a.offset, wanted) };
}
export class Discovery {
  constructor(private service: WorkbenchService) {}
  async map(asset: Asset, input: RangeInput & { windowMs: number }, job?: JobContext) {
    const { id, hash, projectId } = asset;
    const key = createHash('sha256').update(JSON.stringify([2, hash, input.startFrame, input.endFrame, input.startSeconds, input.endSeconds, input.windowMs])).digest('hex');
    const db = this.service.store.db;
    const previous = db.prepare('SELECT json FROM source_maps WHERE project_id=? AND key=?').get(projectId, key) as {json: string} | undefined;
    if (previous) return { ...JSON.parse(previous.json) as SourceMap, assetId: id };
    const result = await this.service.media.withSource(asset, source => measureMap(id, hash, source, input, input.windowMs, job));
    db.transaction(() => {
      db.prepare('INSERT OR REPLACE INTO source_maps VALUES(?,?,?)').run(projectId,key,JSON.stringify(result));
      db.prepare('DELETE FROM source_maps WHERE project_id=? AND rowid NOT IN (SELECT rowid FROM source_maps WHERE project_id=? ORDER BY rowid DESC LIMIT 12)').run(projectId,projectId);
    })();
    return result;
  }
  async explore(a: ExploreInput): Promise<MapPage> {
    const { store, media } = this.service;
    const map = await this.map(store.asset(a.id,a.projectId), a);
    const like = a.like;
    const reference = like && await media.withSource(store.asset(like.assetId,a.projectId), async source => {
      const { start, end } = bounds(source, like);
      if (end - start > source.sampleRate * 30) throw new Error('Choose a similarity reference up to 30 seconds.');
      return measure(await source.read(start,end), source.sampleRate, start);
    });
    return { ...map, total: map.windows.length, ...rank(map,a,reference),
      note: 'Intervals use absolute source frames [start,end). Levels in dBFS. Spectrum and pitch are estimates on mono excerpts. Low <250 Hz, mid 250–4000 Hz. Silence is fraction below -60 dBFS. Similarity is acoustic. No content labels or listening decisions.' };
  }
  async reel(a: ReelInput): Promise<Reel> {
    const { store, media } = this.service;
    const rate = 24000, out = new Float32Array(30 * rate);
    const gap = Math.round(a.gapMs * rate / 1000);
    const timeline: ReelEntry[] = [];
    const intervals = a.intervals ?? (await this.explore({ ...a, offset: 0 })).windows;
    if (!intervals.length) throw new Error('No matching windows. Widen the search or change the filters.');
    let cursor = 0, truncated = false;
    // Plan first, then read only the bounded excerpts. Group by asset for both passes.
    const groups = new Map<string, number[]>();
    const clips = new Map<number, { samples: Float32Array; entry: ReelEntry }>();
    for (const [i, interval] of intervals.entries()) {
      const id = 'assetId' in interval && interval.assetId || a.id;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id)!.push(i);
    }
    let budget = 0;
    const plans: { index: number; start: number; end: number; rate: number }[] = [];
    for (const [id, indexes] of groups) {
      const asset = store.asset(id,a.projectId);
      await media.withSource(asset, async source => {
        for (const index of indexes) {
          const item = intervals[index];
          const range = 'strongestFrame' in item ? { startFrame: item.startFrame, endFrame: item.endFrame } : item;
          const { start, end } = bounds(source,range);
          const frames = Math.min(end-start, Math.round((a.excerptMs ?? 30000) * source.sampleRate / 1000));
          const center = 'strongestFrame' in item ? item.strongestFrame : start;
          const first = clamp(center - Math.floor(frames / 3),start,end-frames);
          plans[index] = { index, start:first, end:first+frames, rate:source.sampleRate };
          if (!a.excerptMs && first + frames < end) truncated = true;
        }
      });
    }
    const selected = new Set<number>();
    for (const plan of plans) {
      const available = out.length - budget - (budget ? gap : 0);
      if (available <= 0) { truncated = true; break; }
      const count = Math.min(available, Math.max(1, Math.round((plan.end-plan.start) * rate / plan.rate)));
      if (count < Math.round((plan.end-plan.start) * rate / plan.rate)) {
        truncated = true;
        plan.end = plan.start + Math.max(1,Math.floor(count * plan.rate / rate));
      }
      budget += count + (budget ? gap : 0);
      selected.add(plan.index);
    }
    for (const [id, indexes] of groups) {
      if (!indexes.some(i => selected.has(i))) continue;
      const asset = store.asset(id,a.projectId);
      await media.withSource(asset, async source => {
        for (const index of indexes) {
          if (!selected.has(index)) continue;
          const { start, end } = plans[index];
          const audio = mono(await source.read(start,end));
          const samples = resample(audio, Math.max(1, Math.round(audio.length * rate / source.sampleRate)));
          const peak = peakOf({channels:[samples],sampleRate:rate});
          const gain = a.level === 'matchPeak' && peak > 1e-6 ? Math.min(100, 0.8 / peak) : 1;
          const fade = Math.min(72,Math.floor(samples.length/3));
          fades(samples,fade,fade);
          for (let i=0;i<samples.length;i++) samples[i] *= gain;
          clips.set(index,{samples,entry:{
            assetId:id, sourceHash:asset.hash, sourceRate:source.sampleRate, startFrame:start,endFrame:end,
            startSeconds:start/source.sampleRate,endSeconds:end/source.sampleRate, reelStartFrame:0, reelEndFrame:0, gain,
            label:a.intervals?.[index].label || asset.name
          }});
        }
      });
    }
    for (const index of selected) {
      const {samples,entry} = clips.get(index)!;
      if (cursor) cursor += gap;
      entry.reelStartFrame = cursor;
      const part = samples.subarray(0,out.length-cursor);
      out.set(part,cursor); cursor += part.length;
      entry.reelEndFrame = cursor; timeline.push(entry);
    }
    return { ...await listeningCopy({ channels:[out.subarray(0,cursor)], sampleRate:rate }), timeline, truncated };
  }
}
