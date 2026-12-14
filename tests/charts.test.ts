import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const dir = new URL('../src/data/charts/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

describe('内置谱面', () => {
  it('3 首曲目 × 3 种模式共 9 张谱面', () => {
    expect(files.length).toBe(9);
  });
  for (const f of files) {
    it(`${f} 数据合法：时间有序、轨道在范围内、同轨不重叠`, () => {
      const c = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
      expect([4, 5, 6]).toContain(c.mode);
      const last: number[] = Array(c.mode).fill(-Infinity);
      let prev = -Infinity;
      for (const n of c.notes) {
        expect(n.lane).toBeGreaterThanOrEqual(0);
        expect(n.lane).toBeLessThan(c.mode);
        expect(n.time).toBeGreaterThanOrEqual(prev);
        prev = n.time;
        expect(n.time).toBeGreaterThan(last[n.lane]);
        if (n.end !== undefined) expect(n.end).toBeGreaterThan(n.time);
        last[n.lane] = n.end ?? n.time;
      }
      expect(c.noteCount).toBe(c.notes.length);
      expect(c.units).toBe(c.notes.reduce((s: number, n: { end?: number }) => s + (n.end !== undefined ? 2 : 1), 0));
      expect(c.notes.some((n: { end?: number }) => n.end !== undefined)).toBe(true);
    });
  }
});
