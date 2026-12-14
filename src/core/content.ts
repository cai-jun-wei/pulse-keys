import type { ChartData, Mode, Note, SongData } from '../types';

// 自动收集数据目录下的曲目与谱面：新增曲目只需添加 JSON 文件
const songFiles = import.meta.glob('../data/songs/*.json', { eager: true, import: 'default' }) as Record<string, SongData>;
const chartFiles = import.meta.glob('../data/charts/*.json', { eager: true, import: 'default' }) as Record<string, ChartData>;

export const SONGS: SongData[] = Object.values(songFiles).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));

export function chartsOf(songId: string): Partial<Record<Mode, ChartData>> {
  const out: Partial<Record<Mode, ChartData>> = {};
  for (const c of Object.values(chartFiles)) if (c.songId === songId) out[c.mode] = c;
  return out;
}

/** 把谱面换算为游戏内部的秒制音符（含曲目与谱面偏移） */
export function toNotes(song: SongData, chart: ChartData): Note[] {
  const off = (song.offset + chart.offset) / 1000;
  return chart.notes.map((n) => ({
    lane: n.lane,
    time: n.time / 1000 + off,
    end: n.end !== undefined ? n.end / 1000 + off : undefined,
  }));
}
