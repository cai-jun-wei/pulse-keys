// 生成内置曲目的乐谱数据（src/data/songs）和谱面（src/data/charts）。
// 运行：npm run compose。生成后的 JSON 是独立数据文件，可手动微调。
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MINOR = [0, 2, 3, 5, 7, 8, 10];

// 16 步节奏型，x = 触发，X = 重音
const P = {
  four: 'x...x...x...x...',
  half: 'x.......x.......',
  kickSync: 'x.....x...x.....',
  kickDrive: 'x...x...x...x.x.',
  snare: '....x.......x...',
  snareFill: '....x.......x.xx',
  hatOff: '..x...x...x...x.',
  hat8: 'x.x.x.x.x.x.x.x.',
  hat16: 'xxxxxxxxxxxxxxxx',
  bassRoot: 'x.......x.......',
  bass8: 'x.x.x.x.x.x.x.x.',
  bassSync: 'x..x..x...x..x..',
};

function degToMidi(root, deg, octave) {
  const o = Math.floor(deg / 7);
  const d = ((deg % 7) + 7) % 7;
  return root + 12 * (octave + o) + MINOR[d];
}

function compose(spec) {
  const ev = [];
  const push = (i, t, d, p = 0, v = 1) => ev.push({ i, t: +t.toFixed(4), d: +d.toFixed(4), p, v });
  let bar = 0;
  const sectionMarks = [];
  for (const sec of spec.sections) {
    sectionMarks.push({ name: sec.name, bar, bars: sec.bars, level: sec.level });
    for (let b = 0; b < sec.bars; b++) {
      const gb = bar + b;
      const chordDeg = spec.progression[gb % spec.progression.length];
      const t0 = gb * 4;
      const L = sec.layers;
      const pat = (name, inst, fn) => {
        const s = L[name];
        if (!s) return;
        const p = P[s] ?? s;
        for (let k = 0; k < 16; k++) if (p[k] === 'x' || p[k] === 'X') fn(t0 + k / 4, k, p[k] === 'X' ? 1 : 0.85);
      };
      // 最后一小节的鼓加花
      const isLast = b === sec.bars - 1 && sec.fill;
      pat('kick', 'kick', (t) => push('kick', t, 0.25, 0, 1));
      if (isLast) {
        for (const k of [8, 10, 12, 13, 14, 15]) push('snare', t0 + k / 4, 0.25, 0, 0.6 + k / 40);
      } else pat('snare', 'snare', (t) => push('snare', t, 0.25, 0, 0.9));
      pat('hat', 'hat', (t, k) => push('hat', t, 0.1, 0, k % 4 === 2 ? 0.7 : 0.45));
      pat('bass', 'bass', (t) => push('bass', t, 0.45, degToMidi(spec.root, chordDeg, -1), 0.9));
      if (L.pad) {
        for (const off of [0, 2, 4]) push('pad', t0, 4, degToMidi(spec.root, chordDeg + off, 0), 0.8);
      }
      if (L.arp) {
        const tones = [0, 2, 4, 7, 4, 2];
        for (let k = 0; k < 16; k += L.arp === 'fast' ? 1 : 2) {
          push('arp', t0 + k / 4, L.arp === 'fast' ? 0.25 : 0.5, degToMidi(spec.root, chordDeg + tones[(k / (L.arp === 'fast' ? 1 : 2)) % tones.length], 1), 0.7);
        }
      }
    }
    // 旋律：按两小节动机铺设，跟随每小节和弦
    if (sec.melody) {
      const motif = spec.motifs[sec.melody];
      for (let b = 0; b < sec.bars; b += 2) {
        for (const [step, len, deg] of motif) {
          const gb = bar + b + Math.floor(step / 16);
          if (gb >= bar + sec.bars) continue;
          const chordDeg = spec.progression[gb % spec.progression.length];
          push('lead', (bar + b) * 4 + step / 4, len / 4, degToMidi(spec.root, chordDeg + deg, 1), 1);
        }
      }
    }
    bar += sec.bars;
  }
  ev.sort((a, b) => a.t - b.t || a.i.localeCompare(b.i));
  return { ev, bars: bar, sectionMarks };
}

const SONGS = [
  {
    id: 'neon-dawn', title: 'Neon Dawn', subtitle: '霓虹黎明', bpm: 100, root: 57,
    tag: '入门', progression: [0, 5, 2, 6], previewBar: 12,
    motifs: {
      a: [[0, 4, 0], [4, 4, 2], [8, 8, 4], [16, 4, 3], [20, 4, 2], [24, 8, 0]],
      b: [[0, 2, 4], [2, 2, 4], [4, 4, 5], [8, 4, 4], [12, 4, 2], [16, 2, 0], [18, 2, 2], [20, 4, 4], [24, 8, 7]],
    },
    sections: [
      { name: 'intro', bars: 4, level: 0, layers: { pad: 1, hat: 'hatOff', kick: 'half' } },
      { name: 'verse', bars: 8, level: 1, melody: 'a', fill: 1, layers: { pad: 1, kick: 'half', snare: 'snare', hat: 'hatOff', bass: 'bassRoot' } },
      { name: 'chorus', bars: 8, level: 2, melody: 'b', fill: 1, layers: { pad: 1, kick: 'four', snare: 'snare', hat: 'hat8', bass: 'bass8', arp: 'slow' } },
      { name: 'bridge', bars: 4, level: 1, melody: 'a', layers: { pad: 1, hat: 'hatOff', bass: 'bassRoot', arp: 'slow' } },
      { name: 'chorus2', bars: 8, level: 2, melody: 'b', layers: { pad: 1, kick: 'four', snare: 'snare', hat: 'hat8', bass: 'bass8', arp: 'slow' } },
      { name: 'outro', bars: 2, level: 0, layers: { pad: 1, kick: 'half' } },
    ],
  },
  {
    id: 'circuit-run', title: 'Circuit Run', subtitle: '电路疾驰', bpm: 128, root: 52,
    tag: '进阶', progression: [0, 5, 6, 4], previewBar: 16,
    motifs: {
      a: [[0, 3, 0], [3, 3, 2], [6, 2, 4], [8, 4, 3], [12, 2, 2], [14, 2, 0], [16, 3, 4], [19, 3, 5], [22, 2, 4], [24, 8, 2]],
      d: [[0, 2, 7], [2, 1, 6], [3, 2, 4], [6, 2, 4], [8, 2, 7], [10, 2, 9], [12, 4, 7], [16, 2, 4], [18, 1, 6], [19, 2, 7], [22, 2, 4], [24, 2, 2], [26, 2, 4], [28, 4, 0]],
    },
    sections: [
      { name: 'intro', bars: 4, level: 0, layers: { kick: 'four', hat: 'hatOff', pad: 1 } },
      { name: 'verse', bars: 8, level: 1, melody: 'a', layers: { kick: 'four', snare: 'snare', hat: 'hatOff', bass: 'bassSync', pad: 1 } },
      { name: 'build', bars: 4, level: 1, fill: 1, layers: { kick: 'four', snare: 'snare', hat: 'hat16', arp: 'fast' } },
      { name: 'drop', bars: 8, level: 2, melody: 'd', fill: 1, layers: { kick: 'kickDrive', snare: 'snare', hat: 'hat8', bass: 'bass8', arp: 'slow', pad: 1 } },
      { name: 'verse2', bars: 8, level: 1, melody: 'a', layers: { kick: 'four', snare: 'snare', hat: 'hat8', bass: 'bassSync', arp: 'slow' } },
      { name: 'drop2', bars: 8, level: 2, melody: 'd', layers: { kick: 'kickDrive', snare: 'snareFill', hat: 'hat16', bass: 'bass8', arp: 'fast', pad: 1 } },
      { name: 'outro', bars: 2, level: 0, layers: { kick: 'half', pad: 1 } },
    ],
  },
  {
    id: 'hyperline', title: 'Hyperline', subtitle: '超频线路', bpm: 160, root: 50,
    tag: '挑战', progression: [0, 3, 6, 2], previewBar: 20,
    motifs: {
      a: [[0, 2, 0], [2, 2, 2], [4, 2, 4], [6, 2, 2], [8, 4, 7], [12, 4, 4], [16, 2, 5], [18, 2, 4], [20, 2, 2], [22, 2, 0], [24, 8, 4]],
      d: [[0, 1, 7], [1, 1, 4], [2, 1, 7], [3, 1, 9], [4, 2, 7], [6, 2, 4], [8, 1, 2], [9, 1, 4], [10, 2, 7], [12, 4, 9], [16, 1, 7], [17, 1, 9], [18, 1, 11], [19, 1, 9], [20, 2, 7], [22, 2, 4], [24, 2, 2], [26, 2, 4], [28, 4, 0]],
      br: [[0, 8, 4], [8, 8, 2], [16, 8, 0], [24, 8, -1]],
    },
    sections: [
      { name: 'intro', bars: 4, level: 0, fill: 1, layers: { kick: 'four', hat: 'hat8', arp: 'slow' } },
      { name: 'verse', bars: 8, level: 1, melody: 'a', layers: { kick: 'four', snare: 'snare', hat: 'hat8', bass: 'bass8', pad: 1 } },
      { name: 'build', bars: 4, level: 1, fill: 1, layers: { kick: 'four', snare: 'snareFill', hat: 'hat16', arp: 'fast' } },
      { name: 'drop', bars: 16, level: 2, melody: 'd', fill: 1, layers: { kick: 'kickDrive', snare: 'snare', hat: 'hat16', bass: 'bassSync', arp: 'fast', pad: 1 } },
      { name: 'break', bars: 4, level: 1, melody: 'br', fill: 1, layers: { pad: 1, hat: 'hatOff' } },
      { name: 'drop2', bars: 16, level: 2, melody: 'd', layers: { kick: 'kickDrive', snare: 'snareFill', hat: 'hat16', bass: 'bass8', arp: 'fast', pad: 1 } },
      { name: 'outro', bars: 2, level: 0, layers: { kick: 'half', pad: 1 } },
    ],
  },
];

// 难度配置：tier 0 = 入门曲，1 = 进阶，2 = 挑战
const TIER = [
  { name: 'NORMAL', gap: 2, laneGap: 4, holdMin: 4, maxChord: { 4: 1, 5: 2, 6: 2 }, drums: 'downbeat' },
  { name: 'HARD', gap: 1, laneGap: 2, holdMin: 4, maxChord: { 4: 2, 5: 2, 6: 2 }, drums: 'beat' },
  { name: 'EXPERT', gap: 1, laneGap: 2, holdMin: 3, maxChord: { 4: 2, 5: 2, 6: 3 }, drums: 'beat' },
];

function makeChart(song, comp, mode, tier) {
  const cfg = TIER[tier];
  const spb = 60 / song.bpm;
  const step = spb / 4;
  const secAt = (beat) => comp.sectionMarks.find((s) => beat / 4 >= s.bar && beat / 4 < s.bar + s.bars);
  const center = mode === 5 ? 2 : -1;
  const melodyLanes = [...Array(mode).keys()].filter((l) => l !== center);
  const leads = comp.ev.filter((e) => e.i === 'lead');
  const pmin = Math.min(...leads.map((e) => e.p));
  const pmax = Math.max(...leads.map((e) => e.p));

  // 候选音符：旋律优先，其次底鼓、军鼓、琶音
  const cands = [];
  for (const e of comp.ev) {
    const sec = secAt(e.t);
    if (!sec) continue;
    if (e.i === 'lead') cands.push({ t: e.t, d: e.d, kind: 'lead', p: e.p, pr: 0 });
    else if (e.i === 'kick') {
      const onBar = e.t % 4 === 0, onBeat = e.t % 1 === 0;
      if (cfg.drums === 'downbeat' && onBar) cands.push({ t: e.t, kind: 'kick', pr: 1 });
      else if (cfg.drums === 'beat' && (onBar || (sec.level >= 2 && onBeat))) cands.push({ t: e.t, kind: 'kick', pr: 1 });
      else if (cfg.drums === 'all' && (sec.level >= 1 || onBar)) cands.push({ t: e.t, kind: 'kick', pr: 1 });
    } else if (e.i === 'snare') {
      if (tier >= 1 && sec.level >= 1) cands.push({ t: e.t, kind: 'snare', pr: 2 });
      else if (tier === 0 && sec.level >= 2 && e.t % 4 === 1) cands.push({ t: e.t, kind: 'snare', pr: 2 });
    } else if (e.i === 'arp' && tier === 2 && sec.level === 1) {
      cands.push({ t: e.t, kind: 'arp', p: e.p, pr: 3 });
    }
  }
  cands.sort((a, b) => a.t - b.t || a.pr - b.pr);

  const laneFree = Array(mode).fill(-1e9); // 该轨道最早可放下一个音符的拍点
  const notes = [];
  let lastT = -1e9, lastMel = null, lastMelP = null;
  let group = [];
  const flush = () => { group = []; };
  let curT = null;
  const pickNearest = (want, allowed) => {
    const order = [...allowed].sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
    return order.find((l) => true) ?? null;
  };
  for (const c of cands) {
    if (c.t !== curT) {
      // 全局最小间隔
      if (curT !== null && c.t - curT < (cfg.gap - 1e-6) / 4 * 1) { /* 同组判断在下面 */ }
      curT = c.t;
      flush();
    }
    if (group.length === 0 && c.t - lastT < cfg.gap / 4 - 1e-6) continue;
    if (group.length >= cfg.maxChord[mode]) continue;
    const free = [...Array(mode).keys()].filter((l) => laneFree[l] <= c.t + 1e-6 && !group.includes(l));
    if (!free.length) continue;
    let want;
    if (c.kind === 'lead' || c.kind === 'arp') {
      const r = pmax === pmin ? 0.5 : (c.p - pmin) / (pmax - pmin);
      want = melodyLanes[Math.min(melodyLanes.length - 1, Math.floor(r * melodyLanes.length))];
      if (c.kind === 'lead' && lastMel !== null && c.t - lastT < 1.01) {
        // 跟随旋律走向，避免同轨快速连打
        if (c.p > lastMelP && want <= lastMel) want = Math.min(mode - 1, lastMel + 1);
        else if (c.p < lastMelP && want >= lastMel) want = Math.max(0, lastMel - 1);
        else if (c.p === lastMelP) want = lastMel;
        if (want === center) want += c.p >= lastMelP ? 1 : -1;
      }
    } else {
      if (center >= 0) want = center;
      else {
        const ref = group.length ? group[0] : lastMel ?? 0;
        want = ref < mode / 2 ? (c.kind === 'kick' ? mode - 1 : mode - 2) : (c.kind === 'kick' ? 0 : 1);
      }
    }
    const allowed = free.filter((l) => !(c.kind !== 'lead' && c.kind !== 'arp' && center >= 0 && l !== center && free.includes(center)));
    const lane = pickNearest(want, allowed.length ? allowed : free);
    if (lane === null) continue;
    const note = { lane, time: Math.round(c.t * spb * 1000) };
    let endBeat = c.t;
    if (c.kind === 'lead' && c.d * 4 >= cfg.holdMin) {
      endBeat = c.t + c.d - 0.25;
      note.end = Math.round(endBeat * spb * 1000);
    }
    laneFree[lane] = endBeat + cfg.laneGap / 4;
    notes.push(note);
    group.push(lane);
    lastT = c.t;
    if (c.kind === 'lead') { lastMel = lane; lastMelP = c.p; }
  }
  const dur = comp.bars * 4 * spb;
  const units = notes.reduce((s, n) => s + (n.end ? 2 : 1), 0);
  const nps = notes.length / dur;
  const level = Math.max(1, Math.min(15, Math.round(nps * 1.1 + tier * 1.2 + (mode - 4) * 0.5 + 0.5)));
  return { songId: song.id, mode, difficulty: cfg.name, level, version: 1, offset: 0, noteCount: notes.length, units, notes };
}

for (const [tier, s] of SONGS.entries()) {
  const comp = compose(s);
  const spb = 60 / s.bpm;
  const song = {
    id: s.id, title: s.title, subtitle: s.subtitle, artist: 'Pulse Keys Original', tag: s.tag,
    bpm: s.bpm, offset: 0, duration: +(comp.bars * 4 * spb + 1.5).toFixed(2),
    previewStart: +(s.previewBar * 4 * spb).toFixed(3), order: tier,
    // 已用 npm run render-audio 导出音频文件时直接使用文件，否则运行时实时合成
    audio: existsSync(resolve(root, `public/audio/${s.id}.ogg`)) ? { type: 'file', url: `audio/${s.id}.ogg` } : { type: 'synth' },
    events: comp.ev,
  };
  mkdirSync(resolve(root, 'src/data/songs'), { recursive: true });
  writeFileSync(resolve(root, `src/data/songs/${s.id}.json`), JSON.stringify(song));
  for (const mode of [4, 5, 6]) {
    const chart = makeChart(s, comp, mode, tier);
    writeFileSync(resolve(root, `src/data/charts/${s.id}.${mode}k.json`), JSON.stringify(chart, null, 1));
    console.log(s.id, mode + 'K', chart.difficulty, 'Lv' + chart.level, 'notes', chart.noteCount, 'holds', chart.notes.filter((n) => n.end).length, 'dur', song.duration + 's');
  }
}
