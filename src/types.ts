export type Mode = 4 | 5 | 6;
export const MODES: Mode[] = [4, 5, 6];

/** 谱面中的音符，时间单位为毫秒（相对歌曲开头）。end 存在即为长条。 */
export interface ChartNote {
  lane: number;
  time: number;
  end?: number;
}

export interface ChartData {
  songId: string;
  mode: Mode;
  difficulty: string;
  level: number;
  version: number;
  /** 谱面相对音乐的偏移（毫秒），正值表示音符整体后移 */
  offset: number;
  noteCount: number;
  units: number;
  notes: ChartNote[];
}

export interface ScoreEvent {
  /** 乐器：kick / snare / hat / bass / pad / arp / lead */
  i: string;
  /** 开始拍 */
  t: number;
  /** 时值（拍） */
  d: number;
  /** MIDI 音高 */
  p: number;
  /** 力度 0~1 */
  v: number;
}

export type AudioSource = { type: 'synth' } | { type: 'file'; url: string };

export interface SongData {
  id: string;
  title: string;
  subtitle: string;
  artist: string;
  tag: string;
  bpm: number;
  /** 音乐整体偏移（毫秒） */
  offset: number;
  /** 秒 */
  duration: number;
  previewStart: number;
  order: number;
  audio: AudioSource;
  events?: ScoreEvent[];
}

/** 游戏内部使用的音符，时间单位为秒 */
export interface Note {
  lane: number;
  time: number;
  end?: number;
}
