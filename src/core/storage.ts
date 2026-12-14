import type { Mode } from '../types';

export interface Settings {
  keys: Record<Mode, string[]>;
  /** 下落速度 1.0 ~ 10.0 */
  speed: number;
  musicVolume: number;
  sfxVolume: number;
  /** 音频延迟补偿（毫秒），正值 = 声音听到得晚，判定整体后移 */
  audioOffset: number;
  /** 画面偏移（毫秒），只影响音符显示位置 */
  visualOffset: number;
  effects: 'full' | 'low';
}

export interface BestRecord {
  score: number;
  accuracy: number;
  maxCombo: number;
  grade: string;
  fc: boolean;
  ap: boolean;
  date: string;
}

export const DEFAULT_KEYS: Record<Mode, string[]> = {
  4: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
  5: ['KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK'],
  6: ['KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL'],
};

export const DEFAULT_SETTINGS: Settings = {
  keys: structuredClone(DEFAULT_KEYS),
  speed: 5,
  musicVolume: 0.8,
  sfxVolume: 0.35,
  audioOffset: 0,
  visualOffset: 0,
  effects: 'full',
};

const KEY_SETTINGS = 'pulse-keys:settings:v1';
const KEY_BEST = 'pulse-keys:best:v1';
const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    memory.set(key, value);
  }
}

export function loadSettings(): Settings {
  const s = structuredClone(DEFAULT_SETTINGS);
  try {
    const raw = read(KEY_SETTINGS);
    if (raw) {
      const p = JSON.parse(raw) as Partial<Settings>;
      Object.assign(s, p);
      s.keys = structuredClone(DEFAULT_KEYS);
      for (const m of [4, 5, 6] as Mode[]) {
        const k = p.keys?.[m];
        if (Array.isArray(k) && k.length === m && new Set(k).size === m) s.keys[m] = k;
      }
    }
  } catch {
    /* 数据损坏时使用默认值 */
  }
  return s;
}

export function saveSettings(s: Settings) {
  write(KEY_SETTINGS, JSON.stringify(s));
}

export function loadBest(): Record<string, BestRecord> {
  try {
    return JSON.parse(read(KEY_BEST) || '{}');
  } catch {
    return {};
  }
}

export const bestKey = (songId: string, mode: Mode) => `${songId}.${mode}k`;

/** 更新最佳成绩，返回是否刷新了最高分 */
export function submitBest(key: string, rec: BestRecord): boolean {
  const all = loadBest();
  const old = all[key];
  const isNew = !old || rec.score > old.score;
  all[key] = {
    ...(isNew ? rec : old),
    fc: rec.fc || !!old?.fc,
    ap: rec.ap || !!old?.ap,
    maxCombo: Math.max(rec.maxCombo, old?.maxCombo ?? 0),
  };
  write(KEY_BEST, JSON.stringify(all));
  return isNew;
}
