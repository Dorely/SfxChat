import type { Pool } from '../shared/samples';
import { seeded } from './wave';

/** One cursor per voice group. Velocity changes invalidate only ineligible choices. */
export class PoolCursor {
  private history: number[] = [];
  private bag: number[] = [];
  private random: () => number;
  private next = 0;
  constructor(private pool: Pool, seed: number) { this.random = seeded(seed); }
  draw(velocity: number) {
    const { items, mode, avoidRepeat } = this.pool;
    const candidates: number[] = [];
    for (const [i,item] of items.entries()) if (item.weight > 0 && item.low <= velocity && item.high >= velocity) candidates.push(i);
    if (!candidates.length) throw new Error('No enabled pool member for velocity ' + velocity + '.');
    let index: number;
    if (mode === 'sequence' || mode === 'roundRobin') {
      const available = candidates.find(i => i >= this.next);
      if (available === undefined && mode === 'sequence') return null;
      index = available ?? candidates[0];
      this.next = index + 1;
    } else {
      let eligible = candidates;
      if (mode === 'shuffle') {
        if (!this.bag.some(i => candidates.includes(i))) this.bag = [...candidates];
        eligible = this.bag.filter(i => candidates.includes(i));
        // Keep the previous item out of the first draw of the next bag.
      }
      const blocked = this.history.filter(i => eligible.includes(i));
      let choices = eligible.filter(i => !blocked.includes(i));
      while (!choices.length && blocked.length) { blocked.shift(); choices = eligible.filter(i => !blocked.includes(i)); }
      const weight = (i: number) => mode === 'weighted' ? items[i].weight : 1;
      let cursor = this.random() * choices.reduce((total,i) => total + weight(i),0);
      index = choices.find(i => (cursor -= weight(i)) < 0) ?? choices[choices.length-1];
      if (mode === 'shuffle') this.bag = this.bag.filter(i => i !== index);
    }
    this.history.push(index);
    if (this.history.length > avoidRepeat) this.history.shift();
    return { index, ...items[index] };
  }
}
