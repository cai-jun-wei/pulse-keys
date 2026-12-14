import { describe, expect, it } from 'vitest';
import { LaneInputManager } from '../src/core/input';

const ev = (code: string, ts: number, repeat = false) =>
  ({ code, key: code, timeStamp: ts, repeat, isComposing: false, preventDefault() {} }) as unknown as KeyboardEvent;

describe('键盘输入', () => {
  it('忽略系统重复事件，只记录一次按下', () => {
    const m = new LaneInputManager();
    m.setKeys(['KeyD', 'KeyF', 'KeyJ', 'KeyK']);
    m.enabled = true;
    m.keydown(ev('KeyF', 10));
    m.keydown(ev('KeyF', 40, true));
    m.keydown(ev('KeyF', 70, true));
    m.keyup(ev('KeyF', 100));
    const q = m.drain();
    expect(q.map((x) => x.type)).toEqual(['down', 'up']);
    expect(q[0].lane).toBe(1);
  });

  it('清理状态后，松开不会产生多余事件', () => {
    const m = new LaneInputManager();
    m.setKeys(['KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK']);
    m.enabled = true;
    m.keydown(ev('Space', 5));
    m.clear();
    m.keyup(ev('Space', 50));
    expect(m.drain()).toEqual([]);
    expect(m.pressed[2]).toBe(false);
  });
});
