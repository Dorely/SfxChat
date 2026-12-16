import { createHash, randomInt, randomUUID } from 'node:crypto';
import type { z } from 'zod';
import {
  recipeSchema,
  type annotationSchema,
  type compareSchema,
  type Comparison,
  type Recipe,
  type Span,
  type Take,
} from '../shared/listening';
import { WorkbenchError } from '../shared/workbench';
import type { WorkbenchService } from './service';
import type { clipSchema } from './validation';
import { renderClip, type ClipOptions, type ClipRender } from './audio';

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const rate = 48000;
export function audioBlock(bytes: Buffer) {
  return { type: 'audio' as const, mimeType: 'audio/wav' as const, data: bytes.toString('base64') };
}
async function source(s: WorkbenchService, project: string, assetId: string, options: ClipOptions) {
  const asset = s.store.asset(assetId, project);
  return asset.format === 'mid' ? s.midiClip(assetId, options, project) : s.media.clip(asset, options);
}

export async function listen(s: WorkbenchService, project: string, id: string, input: z.infer<typeof clipSchema>) {
  const asset = s.store.asset(id, project);
  const { loopSeam, savedLoop, annotationId, reviewId, ...options } = input;
  let expectedBank: string | undefined;
  if (annotationId || reviewId) {
    const note = reviewId && s.store.review(reviewId, project).annotations?.find((n) => n.id === annotationId);
    if (!note || note.assetId !== id)
      throw new Error('Choose a saved annotation on this asset and include its reviewId.');
    if (note.layer === 'mix') throw new Error('Use audio_compare with this comparisonId for a mix annotation.');
    if (options.startSeconds !== undefined || options.endSeconds !== undefined)
      throw new Error('Choose the annotation or an explicit interval.');
    const take = s.store.comparison(project, note.comparisonId).timeline.find((t) => t.label === note.label)!;
    if (take.sourceHash !== asset.hash) throw new Error('The source changed since this note.');
    if (take.bankHash) expectedBank = take.bankHash;
    options.startSeconds =
      (note.sourceEndFrame ? note.sourceFrame : Math.max(take.startFrame, note.sourceFrame - note.sampleRate)) /
      note.sampleRate;
    options.endSeconds =
      (note.sourceEndFrame ?? Math.min(take.endFrame, note.sourceFrame + note.sampleRate)) / note.sampleRate;
  }
  const common = {
    assetId: id,
    sourceHash: asset.hash,
    channels: 1,
    channel: options.channel ?? 'mono',
    encoding: 'wav16',
  };
  if (loopSeam || savedLoop) {
    if (
      (savedLoop && loopSeam) ||
      options.startSeconds !== undefined ||
      options.endSeconds !== undefined ||
      options.fadeInMs ||
      options.fadeOutMs
    )
      throw new Error('Choose one loop seam or a plain interval with optional fades.');
    const seam = await s.media.loopSeam(asset, loopSeam);
    const { sampleRate, channels, startFrame, endFrame, crossfadeFrames, crossfadeSource } = seam;
    const { bytes } = await renderClip({ channels, sampleRate, decoder: 'seam' }, options);
    return {
      clip: {
        ...common,
        sampleRate,
        duration: channels[0].length / sampleRate,
        seamAtSeconds: seam.seamFrame / sampleRate,
        crossfadeStartSeconds: seam.crossfadeStartFrame / sampleRate,
        hash: sha(bytes),
      },
      loop: { startFrame, endFrame, crossfadeFrames, crossfadeSource },
      media: audioBlock(bytes),
    };
  }
  const { bytes, ...clip } = await source(s, project, id, options);
  if (expectedBank && clip.bankHash !== expectedBank) throw new Error('The MIDI bank changed since this note.');
  return {
    clip: {
      ...common,
      ...clip,
      hash: sha(bytes),
      startSeconds: clip.startFrame / clip.sampleRate,
      endSeconds: clip.endFrame / clip.sampleRate,
      duration: (clip.endFrame - clip.startFrame) / clip.sampleRate,
      fadeInMs: options.fadeInMs ?? 0,
      fadeOutMs: options.fadeOutMs ?? 0,
    },
    media: audioBlock(bytes),
  };
}

// Work on bounded listening copies only. Each source retains its own frame clock.
function samples(clip: ClipRender) {
  const frames = clip.endFrame - clip.startFrame;
  const output = new Float32Array(Math.max(1, Math.round((frames * rate) / clip.sampleRate)));
  const read = (index: number) => clip.bytes.readInt16LE(44 + Math.min(frames - 1, index) * 2) / 32767;
  for (let i = 0; i < output.length; i++) {
    const position = (i * clip.sampleRate) / rate,
      index = Math.floor(position);
    output[i] = read(index) + (read(index + 1) - read(index)) * (position - index);
  }
  return output;
}

function sceneSpans(item: Recipe['items'][number], clip: ClipRender, frames: number, triggers: number[]) {
  const spans: Span[] = [];
  for (const [trigger, time] of triggers.entries()) {
    let offset = Math.round(time * rate);
    const add = (sourceOffset: number, end: number) => {
      if (end > sourceOffset) spans.push({ offset, sourceOffset, length: end - sourceOffset, trigger });
      offset += end - sourceOffset;
    };
    if (item.loopStart === undefined && item.loopEnd === undefined) add(0, frames);
    else {
      const toFrame = (s: number) =>
        Math.round(((Math.round(s * clip.sampleRate) - clip.startFrame) * rate) / clip.sampleRate);
      const a = toFrame(item.loopStart ?? item.startSeconds),
        b = item.loopEnd === undefined ? frames : toFrame(item.loopEnd);
      if (!(a >= 0 && a < b && b <= frames)) throw new Error('Set the loop inside the selected excerpt.');
      add(0, b);
      add(a, b);
      add(a, frames);
    }
  }
  return spans;
}

async function render(s: WorkbenchService, project: string, recipe: Recipe) {
  const takes = [],
    gap = Math.round((recipe.gapMs * rate) / 1000);
  let total = gap * (recipe.items.length - 1);
  const limit = () => {
    if (total > rate * 30)
      throw new Error(
        `Comparison exceeds 30 seconds. Split it or choose up to ${Math.floor(((30 - ((recipe.items.length - 1) * recipe.gapMs) / 1000) / recipe.items.length) * 100) / 100} s per take including any repeats.`,
      );
  };
  if (
    recipe.mode !== 'scene' &&
    (recipe.background ||
      recipe.triggers ||
      recipe.items.some((t) => t.loopStart !== undefined || t.loopEnd !== undefined))
  )
    throw new Error('Choose scene mode to use triggers, loops or a background.');
  const triggers = recipe.triggers ?? [0];
  // Reject oversized explicit requests before decoding media. Implicit ends
  // are checked against decoded frames, since metadata can be approximate.
  const lastHit = recipe.mode === 'scene' ? Math.max(...triggers) : 0;
  for (const item of recipe.items) {
    if (item.endSeconds === undefined) continue;
    if (item.endSeconds <= item.startSeconds) throw new Error('Choose a positive interval for every excerpt.');
    const repeats =
      item.loopStart !== undefined || item.loopEnd !== undefined
        ? 2 * ((item.loopEnd ?? item.endSeconds) - (item.loopStart ?? item.startSeconds))
        : 0;
    total += Math.round(rate * (lastHit + item.endSeconds - item.startSeconds + repeats));
  }
  limit();
  total = gap * (recipe.items.length - 1);
  for (const item of recipe.items) {
    const { assetId, gainDb, startSeconds, endSeconds, fadeInMs, fadeOutMs, channel } = item;
    const options = { startSeconds, endSeconds, fadeInMs, fadeOutMs, channel };
    const clip = await source(s, project, assetId, options);
    const data = samples(clip);
    const spans = sceneSpans(item, clip, data.length, triggers);
    const length = Math.max(...spans.map((span) => span.offset + span.length));
    total += length;
    limit();
    let sum = 0;
    for (const v of data) sum += v * v;
    takes.push({ data, spans, length, rms: Math.sqrt(sum / data.length), gainDb, assetId, clip });
  }
  let warning: string | undefined;
  if (recipe.levels === 'match-window-rms') {
    const lowest = Math.min(...takes.map((t) => t.rms));
    if (lowest < 0.00001 || takes.some((t) => t.data.length < rate * 0.03))
      warning = 'Matching skipped for a silent or very short window.';
    else for (const t of takes) t.gainDb += 20 * Math.log10(lowest / t.rms);
  }
  let bed: Float32Array | undefined,
    bedHash: string | undefined,
    bedSourceHash: string | undefined,
    bedBankHash: string | undefined;
  if (recipe.background) {
    const { assetId, startSeconds, gainDb } = recipe.background;
    const endSeconds = startSeconds + Math.max(...takes.map((t) => t.length)) / rate;
    const clip = await source(s, project, assetId, { startSeconds, endSeconds }).catch((e) => {
      throw new Error('The background must cover the longest take. ' + e.message);
    });
    bedHash = sha(clip.bytes);
    bedSourceHash = s.store.asset(assetId, project).hash;
    bedBankHash = clip.bankHash;
    bed = samples(clip);
    const gain = 10 ** (gainDb / 20);
    for (let i = 0; i < bed.length; i++) bed[i] *= gain;
  }
  const output = new Float32Array(total),
    timeline: Take[] = [];
  let cursor = 0,
    peak = 0;
  for (const { data, assetId, gainDb, clip, length, spans } of takes) {
    const gain = 10 ** (gainDb / 20);
    const { sampleRate, startFrame, endFrame, bankHash } = clip;
    timeline.push({
      assetId,
      label: 'ABC'[timeline.length],
      start: cursor / rate,
      end: (cursor + length) / rate,
      spans,
      bedHash,
      bedSourceHash,
      bedBankHash,
      gainDb,
      sampleRate,
      startFrame,
      endFrame,
      bankHash,
      clipHash: sha(clip.bytes),
      sourceHash: s.store.asset(assetId, project).hash,
    });
    for (const span of spans) {
      for (let i = 0; i < span.length; i++) output[cursor + span.offset + i] += data[span.sourceOffset + i] * gain;
    }
    for (let i = 0; i < length; i++) {
      if (bed) output[cursor] += bed[i] ?? 0;
      peak = Math.max(peak, Math.abs(output[cursor++]));
    }
    cursor += gap;
  }
  if (peak > 1) {
    for (let i = 0; i < output.length; i++) output[i] /= peak;
    for (const take of timeline) take.gainDb -= 20 * Math.log10(peak);
  }
  const { bytes } = await renderClip({ channels: [output], sampleRate: rate, decoder: 'comparison' }, {});
  return { bytes, timeline, hash: sha(bytes), duration: total / rate, warning };
}

export async function compare(s: WorkbenchService, args: z.infer<typeof compareSchema>): Promise<Comparison> {
  const { projectId, reviewId, cueKey, revision, reveal, originalLevels, metadataOnly, ...params } = args;
  let { comparisonId, ...input } = params;
  if (reviewId) {
    if (comparisonId || !revision || !cueKey) throw new Error('Use reviewId with cueKey and revision.');
    const board = s.store.reviewHistory(reviewId, projectId, revision).find((r) => r.revision === revision);
    comparisonId = board?.cues.find((c) => c.key === cueKey)?.comparisonId;
    if (!comparisonId) throw new Error('No comparison on that cue revision.');
  } else if (cueKey || revision) throw new Error('Include reviewId for a saved cue.');
  if (comparisonId && Object.keys(input).length) throw new Error('Choose a saved comparison or a new recipe.');
  const saved = comparisonId ? s.store.comparison(projectId, comparisonId) : undefined;
  const recipe = saved?.recipe ?? recipeSchema.parse(input);
  if (!saved && recipe.labels === 'blind') {
    for (let i = recipe.items.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [recipe.items[i], recipe.items[j]] = [recipe.items[j], recipe.items[i]];
    }
  }
  if (originalLevels && !saved) throw new Error('Use originalLevels on a saved comparison.');
  const actual = originalLevels
    ? { ...recipe, levels: 'original' as const, items: recipe.items.map((i) => ({ ...i, gainDb: 0 })) }
    : recipe;
  const { bytes, timeline, hash, duration, warning } = await render(s, projectId, actual);
  s.store.project(projectId);
  if (
    saved &&
    ((!originalLevels && saved.hash !== hash) ||
      timeline.some((t, i) => {
        const old = saved.timeline[i];
        return (
          t.bedBankHash !== old.bedBankHash ||
          t.bedSourceHash !== old.bedSourceHash ||
          t.bedHash !== old.bedHash ||
          t.clipHash !== old.clipHash ||
          t.sourceHash !== old.sourceHash ||
          t.bankHash !== old.bankHash
        );
      }))
  )
    throw new Error('A source, bank or rendering changed. Prepare a new comparison.');
  comparisonId ??= randomUUID();
  if (!saved)
    s.store.setSetting(
      `comparison/${projectId}/${comparisonId}`,
      JSON.stringify({ comparisonId, recipe, timeline, hash }),
    );
  const blind = recipe.labels === 'blind' && !reveal;
  return {
    comparisonId,
    levels: actual.levels,
    aligned: recipe.aligned,
    sampleRate: rate,
    duration,
    hash,
    warning,
    blind,
    ...(blind
      ? { timeline: timeline.map(({ label, start, end, gainDb }) => ({ label, start, end, gainDb })) }
      : { timeline, recipe: actual }),
    ...(!metadataOnly && { media: audioBlock(bytes) }),
  };
}

export function annotate(s: WorkbenchService, args: z.infer<typeof annotationSchema>, origin: 'user' | 'agent') {
  const { projectId, reviewId, expectedRevision, ...input } = args;
  const board = s.store.review(reviewId, projectId);
  if (board.revision !== expectedRevision)
    throw new WorkbenchError('REVISION_CONFLICT', 'Reload and reconcile feedback.');
  const comparisonId = board.cues.find((c) => c.key === input.cueKey)?.comparisonId;
  if (!comparisonId) throw new Error('Save a comparison on this cue before marking a moment.');
  const take = s.store
    .comparison(projectId, comparisonId)
    .timeline.find((t) => input.atSeconds >= t.start && input.atSeconds < t.end);
  if (!take || (input.endSeconds !== undefined && (input.endSeconds <= input.atSeconds || input.endSeconds > take.end)))
    throw new Error('Select a point or range inside one take, outside the gap.');
  if (
    (input.replyTo || input.kind === 'resolve') &&
    !board.annotations?.some(
      (n) => n.id === input.replyTo && n.comparisonId === comparisonId && n.cueKey === input.cueKey,
    )
  )
    throw new Error('Choose a note on this comparison to reply to or resolve.');
  const local = (time: number) => Math.round((time - take.start) * rate);
  const from = local(input.atSeconds),
    to = input.endSeconds === undefined ? from : local(input.endSeconds);
  const matches = take.spans.filter(
    (span) => from >= span.offset && from < span.offset + span.length && to <= span.offset + span.length,
  );
  const span = typeof input.layer === 'number' ? matches.find((m) => m.trigger === input.layer) : matches.at(-1);
  if (!span && input.layer !== 'mix') throw new Error('Choose a range within one trigger or mark the mix.');
  if (input.layer === undefined && matches.length > 1)
    throw new Error('Overlapping hits. Choose a trigger index or mix.');
  const frame = (time: number) =>
    span && input.layer !== 'mix'
      ? Math.min(
          take.endFrame,
          take.startFrame + Math.round(((local(time) - span.offset + span.sourceOffset) * take.sampleRate) / rate),
        )
      : local(time);
  if (input.endSeconds !== undefined && frame(input.endSeconds) <= frame(input.atSeconds))
    throw new Error('Select at least one frame.');
  return s.store.saveReview(projectId, undefined, origin, reviewId, expectedRevision, undefined, {
    ...input,
    comparisonId,
    id: randomUUID(),
    revision: expectedRevision + 1,
    origin,
    at: new Date().toISOString(),
    label: take.label,
    assetId: take.assetId,
    sampleRate: input.layer === 'mix' ? rate : take.sampleRate,
    sourceFrame: input.layer === 'mix' ? from : Math.min(take.endFrame - 1, frame(input.atSeconds)),
    sourceEndFrame: input.endSeconds === undefined ? undefined : frame(input.endSeconds),
  });
}
