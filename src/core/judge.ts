import type { Note } from '../types';

/** 判定窗口（秒）。统一在这里调整手感。 */
export const WINDOWS = {
  perfect: 0.045,
  great: 0.09,
  good: 0.135,
  /** 早于 Good 窗口但在此范围内按下，记为提前 Miss；更早则视为空按 */
  earlyMiss: 0.18,
  /** 条尾前允许提前松开的时间 */
  tailRelease: 0.09,
};

export type Judgement = 'perfect' | 'great' | 'good' | 'miss';
export const WEIGHT: Record<Judgement, number> = { perfect: 1, great: 0.7, good: 0.3, miss: 0 };

export interface JudgeEvent {
  lane: number;
  note: number;
  part: 'head' | 'tail';
  judgement: Judgement;
  /** 按键时间 - 目标时间（秒）；漏击时为 undefined */
  delta?: number;
}

interface NoteState {
  head: Judgement | null;
  tail: Judgement | null;
}

export class JudgeEngine {
  readonly notes: Note[];
  readonly lanes: number;
  readonly states: NoteState[];
  private byLane: number[][];
  private ptr: number[];
  /** 每条轨道当前正在按住的长条下标 */
  readonly holding: (number | null)[];
  readonly counts: Record<Judgement, number> = { perfect: 0, great: 0, good: 0, miss: 0 };
  combo = 0;
  maxCombo = 0;
  early = 0;
  late = 0;
  private weightSum = 0;
  private judged = 0;
  readonly totalUnits: number;
  /** 新产生的判定，渲染层取走后清空 */
  events: JudgeEvent[] = [];

  constructor(notes: Note[], lanes: number) {
    this.notes = [...notes].sort((a, b) => a.time - b.time || a.lane - b.lane);
    this.lanes = lanes;
    this.states = this.notes.map(() => ({ head: null, tail: null }));
    this.byLane = Array.from({ length: lanes }, () => []);
    this.notes.forEach((n, i) => this.byLane[n.lane].push(i));
    this.ptr = Array(lanes).fill(0);
    this.holding = Array(lanes).fill(null);
    this.totalUnits = this.notes.reduce((s, n) => s + (n.end !== undefined ? 2 : 1), 0);
  }

  private record(e: JudgeEvent) {
    this.counts[e.judgement]++;
    this.weightSum += WEIGHT[e.judgement];
    this.judged++;
    if (e.judgement === 'miss') this.combo = 0;
    else {
      this.combo++;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    }
    if (e.delta !== undefined && e.judgement !== 'perfect' && e.judgement !== 'miss') {
      if (e.delta < 0) this.early++;
      else this.late++;
    }
    this.events.push(e);
  }

  private judgeHead(idx: number, j: Judgement, delta?: number) {
    const n = this.notes[idx];
    this.states[idx].head = j;
    this.ptr[n.lane]++;
    this.record({ lane: n.lane, note: idx, part: 'head', judgement: j, delta });
    if (n.end !== undefined) {
      if (j === 'miss') {
        this.states[idx].tail = 'miss';
        this.record({ lane: n.lane, note: idx, part: 'tail', judgement: 'miss' });
      } else this.holding[n.lane] = idx;
    }
  }

  private judgeTail(lane: number, j: Judgement) {
    const idx = this.holding[lane];
    if (idx === null) return;
    this.states[idx].tail = j;
    this.holding[lane] = null;
    this.record({ lane, note: idx, part: 'tail', judgement: j });
  }

  /** 推进到时间 t：处理漏击与已完成的长条 */
  update(t: number) {
    for (let lane = 0; lane < this.lanes; lane++) {
      const list = this.byLane[lane];
      while (this.ptr[lane] < list.length) {
        const idx = list[this.ptr[lane]];
        if (t - this.notes[idx].time > WINDOWS.good) this.judgeHead(idx, 'miss');
        else break;
      }
      const h = this.holding[lane];
      if (h !== null && t >= (this.notes[h].end as number)) this.judgeTail(lane, 'perfect');
    }
  }

  /** 按下：返回本次判定，空按返回 null */
  press(lane: number, t: number): JudgeEvent | null {
    this.update(t);
    if (this.holding[lane] !== null) return null;
    const list = this.byLane[lane];
    if (this.ptr[lane] >= list.length) return null;
    const idx = list[this.ptr[lane]];
    const delta = t - this.notes[idx].time;
    if (delta < -WINDOWS.earlyMiss) return null;
    let j: Judgement;
    const a = Math.abs(delta);
    if (delta < -WINDOWS.good) j = 'miss';
    else if (a <= WINDOWS.perfect) j = 'perfect';
    else if (a <= WINDOWS.great) j = 'great';
    else j = 'good';
    const before = this.events.length;
    this.judgeHead(idx, j, delta);
    return this.events[before];
  }

  /** 松开：结算正在按住的长条 */
  release(lane: number, t: number) {
    this.update(t);
    const h = this.holding[lane];
    if (h === null) return;
    const end = this.notes[h].end as number;
    this.judgeTail(lane, t >= end - WINDOWS.tailRelease ? 'perfect' : 'miss');
  }

  get score(): number {
    return this.totalUnits ? Math.round((1_000_000 * this.weightSum) / this.totalUnits) : 0;
  }

  /** 当前准确率（0~100），按已判定单位计算 */
  get accuracy(): number {
    return this.judged ? (100 * this.weightSum) / this.judged : 100;
  }

  get judgedUnits() {
    return this.judged;
  }

  get finished(): boolean {
    return this.judged >= this.totalUnits;
  }

  get fullCombo() {
    return this.finished && this.counts.miss === 0;
  }

  get allPerfect() {
    return this.finished && this.counts.perfect === this.totalUnits;
  }
}

export function gradeOf(acc: number): string {
  if (acc >= 95) return 'S';
  if (acc >= 90) return 'A';
  if (acc >= 80) return 'B';
  if (acc >= 70) return 'C';
  return 'D';
}
