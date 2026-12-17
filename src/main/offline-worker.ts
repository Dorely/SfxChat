import { mixDesign } from './design-mix';
import { parentPort } from 'node:worker_threads';
import type { Work, Output } from './offline';
import { lookup, processSound } from './process-sound';
import { copy, finite, levels } from './processing-utils';
import { seeded } from './wave';

function render({task,bank}:Work):Output {
  if(task.kind==='design') return mixDesign(task,bank);
  const input=lookup(bank,task.source);
  const audio=finite(processSound(copy(input),task.steps,bank,seeded(task.seed)));
  return {audio,before:levels(input),levels:levels(audio)};
}
parentPort!.once('message',(work:Work)=>{
  try {
    const result=render(work);
    parentPort!.postMessage(result,[...result.audio.channels,...(result.stems??[]).flatMap(s=>s.audio.channels)].map(c=>c.buffer as ArrayBuffer));
  } catch(error) { parentPort!.postMessage({error:(error as Error).message}); }
});
