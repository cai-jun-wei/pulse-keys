import { describe, expect, it } from 'vitest';
import { JudgeEngine, WINDOWS, gradeOf } from '../src/core/judge';

const tap = (lane: number, time: number) => ({ lane, time });
const hold = (lane: number, time: number, end: number) => ({ lane, time, end });

describe('单点判定', () => {
  it('按误差分出 Perfect / Great / Good', () => {
    const e = new JudgeEngine([tap(0, 1), tap(1, 1), tap(2, 1), tap(3, 1)], 4);
    expect(e.press(0, 1.04)?.judgement).toBe('perfect');
    expect(e.press(1, 0.92)?.judgement).toBe('great');
    expect(e.press(2, 1.13)?.judgement).toBe('good');
    expect(e.press(3, 1.0)?.judgement).toBe('perfect');
    expect(e.combo).toBe(4);
  });

  it('提前超过 Good 窗口但在 180ms 内记为 Miss，并打断连击', () => {
    const e = new JudgeEngine([tap(0, 1), tap(0, 2)], 4);
    expect(e.press(0, 1 - 0.16)?.judgement).toBe('miss');
    expect(e.combo).toBe(0);
    expect(e.counts.miss).toBe(1);
  });

  it('提前超过 180ms 视为空按，不扣分也不消耗音符', () => {
    const e = new JudgeEngine([tap(0, 1)], 4);
    expect(e.press(0, 0.7)).toBeNull();
    expect(e.judgedUnits).toBe(0);
    expect(e.press(0, 1.0)?.judgement).toBe('perfect');
  });

  it('漏击超过 Good 窗口自动记 Miss', () => {
    const e = new JudgeEngine([tap(0, 1)], 4);
    e.update(1 + WINDOWS.good + 0.001);
    expect(e.counts.miss).toBe(1);
    expect(e.finished).toBe(true);
  });

  it('同轨只判定最早的未判定音符', () => {
    const e = new JudgeEngine([tap(0, 1), tap(0, 1.1)], 4);
    const r = e.press(0, 1.08);
    expect(r?.note).toBe(0);
    expect(r?.judgement).toBe('great');
    expect(e.press(0, 1.1)?.judgement).toBe('perfect');
  });

  it('双押：同一时刻不同轨道分别判定', () => {
    const e = new JudgeEngine([tap(0, 1), tap(3, 1)], 4);
    expect(e.press(3, 1.01)?.judgement).toBe('perfect');
    expect(e.press(0, 1.02)?.judgement).toBe('perfect');
    expect(e.score).toBe(1_000_000);
  });
});

describe('长条判定', () => {
  it('按住到条尾自动完成，计两次判定', () => {
    const e = new JudgeEngine([hold(1, 1, 2)], 4);
    e.press(1, 1.0);
    e.update(1.5);
    expect(e.holding[1]).toBe(0);
    e.update(2.0);
    expect(e.holding[1]).toBeNull();
    expect(e.counts.perfect).toBe(2);
    expect(e.allPerfect).toBe(true);
  });

  it('条尾前 90ms 内松开仍算完成', () => {
    const e = new JudgeEngine([hold(1, 1, 2)], 4);
    e.press(1, 1.0);
    e.release(1, 2 - 0.08);
    expect(e.states[0].tail).toBe('perfect');
  });

  it('更早松开则中断，尾部记 Miss，不能接回', () => {
    const e = new JudgeEngine([hold(1, 1, 2)], 4);
    e.press(1, 1.0);
    e.release(1, 1.5);
    expect(e.states[0].tail).toBe('miss');
    expect(e.press(1, 1.6)).toBeNull();
    expect(e.combo).toBe(0);
    expect(e.score).toBe(500_000);
  });

  it('条头漏击时条尾一起记 Miss', () => {
    const e = new JudgeEngine([hold(0, 1, 2)], 4);
    e.update(1.2);
    expect(e.counts.miss).toBe(2);
    expect(e.finished).toBe(true);
  });

  it('按住长条时可以点击其他轨道', () => {
    const e = new JudgeEngine([hold(0, 1, 3), tap(2, 1.5), tap(3, 2)], 4);
    e.press(0, 1);
    expect(e.press(2, 1.5)?.judgement).toBe('perfect');
    expect(e.press(3, 2.05)?.judgement).toBe('great');
    e.update(3);
    expect(e.counts.perfect).toBe(3);
    expect(e.counts.great).toBe(1);
    expect(e.combo).toBe(4);
  });
});

describe('计分', () => {
  it('按判定单位归一化到 100 万，准确率同权重', () => {
    const e = new JudgeEngine([tap(0, 1), tap(1, 2), hold(2, 3, 4)], 4);
    e.press(0, 1.0); // 1
    e.press(1, 2.07); // 0.7
    e.press(2, 3.12); // 0.3 + 尾 1
    e.update(4);
    expect(e.totalUnits).toBe(4);
    expect(e.score).toBe(Math.round((1e6 * 3) / 4));
    expect(e.accuracy).toBeCloseTo(75);
    expect(e.fullCombo).toBe(true);
    expect(e.allPerfect).toBe(false);
  });

  it('评级阈值', () => {
    expect(gradeOf(96)).toBe('S');
    expect(gradeOf(90)).toBe('A');
    expect(gradeOf(85)).toBe('B');
    expect(gradeOf(70)).toBe('C');
    expect(gradeOf(50)).toBe('D');
  });
});
