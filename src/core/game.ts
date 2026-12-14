import { AudioEngine } from './audio';
import { JudgeEngine, type Judgement } from './judge';
import { LaneInputManager } from './input';
import { Renderer } from './render';
import type { Settings } from './storage';
import { keyLabel } from './keys';
import type { ChartData, Note, SongData } from '../types';

export interface GameResult {
  score: number;
  accuracy: number;
  maxCombo: number;
  counts: Record<Judgement, number>;
  early: number;
  late: number;
  fc: boolean;
  ap: boolean;
  units: number;
}

const LEAD_IN = 3;

/**
 * 一局游戏：只用「音乐时间」推进。音符位置、判定、进度都由
 * audio.songTimeAt() 得到，不依赖帧数累加。
 */
export class Game {
  engine: JudgeEngine;
  private renderer: Renderer;
  private raf = 0;
  paused = false;
  private ended = false;
  private pausedAt = 0;
  /** 暂停恢复后，到达这个歌曲时间时检查长条是否仍按住 */
  private resumeCheckAt: number | null = null;
  private lastJudge: { j: Judgement; delta?: number; at: number } | null = null;
  private comboAt = 0;
  private lastCombo = 0;
  private autoplay = false;
  private autoIdx = 0;
  private autoPressed: boolean[] = [];
  private autoRelease: { lane: number; t: number }[] = [];
  private lastEnd: number;
  private aOff: number;
  private vOff: number;

  constructor(
    private canvas: HTMLCanvasElement,
    private audio: AudioEngine,
    private input: LaneInputManager,
    private settings: Settings,
    private song: SongData,
    private chart: ChartData,
    private notes: Note[],
    private buffer: AudioBuffer,
    private onEnd: (r: GameResult) => void,
  ) {
    this.engine = new JudgeEngine(notes, chart.mode);
    this.renderer = new Renderer(canvas, chart.mode);
    this.renderer.setNotes(this.engine.notes);
    this.lastEnd = this.engine.notes.reduce((m, n) => Math.max(m, n.end ?? n.time), 0);
    this.aOff = settings.audioOffset / 1000;
    this.vOff = settings.visualOffset / 1000;
  }

  start() {
    this.renderer.resize();
    this.input.setKeys(this.settings.keys[this.chart.mode]);
    this.input.enabled = true;
    this.audio.setVolumes(this.settings.musicVolume, this.settings.sfxVolume);
    // 演示模式可带 &start=秒 从中段开始，之前的音符按满分预先结算
    const startAt = this.autoplay ? Number(new URLSearchParams(location.search).get('start')) || 0 : 0;
    if (startAt > 0) {
      this.autoStep(startAt - 0.3, false);
      this.engine.update(startAt - 0.35);
      this.engine.events = [];
      this.lastCombo = this.engine.combo;
    }
    this.audio.play(this.buffer, startAt, LEAD_IN);
    this.loop();
  }

  resize() {
    this.renderer.resize();
  }

  private gameTime(perf: number) {
    return this.audio.songTimeAt(perf) - this.aOff;
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    this.audio.tick(now);
    const songT = this.audio.songTimeAt(now);
    const gt = songT - this.aOff;
    const lowFx = this.settings.effects === 'low';
    const realTime = now / 1000;

    if (!this.paused) {
      for (const ev of this.input.drain()) {
        const t = this.gameTime(ev.ts);
        if (ev.type === 'down') {
          this.audio.hit();
          this.engine.press(ev.lane, t);
        } else this.engine.release(ev.lane, t);
      }
      if (this.autoplay) {
        (window as unknown as { __pkT0: number }).__pkT0 = now - (gt + this.aOff) * 1000;
        this.autoStep(gt, true);
      }
      if (this.resumeCheckAt !== null && gt >= this.resumeCheckAt) {
        // 恢复后仍未按住的长条视为中断
        this.engine.holding.forEach((h, lane) => {
          if (h !== null && !this.input.pressed[lane]) this.engine.release(lane, gt);
        });
        this.resumeCheckAt = null;
      }
      if (this.resumeCheckAt === null || gt >= this.resumeCheckAt) this.engine.update(gt);
      let run = this.lastCombo;
      for (const e of this.engine.events) {
        this.renderer.burst(e.lane, e.judgement, realTime, lowFx, e.part === 'tail');
        if (e.part === 'head' || e.judgement === 'miss') this.lastJudge = { j: e.judgement, delta: e.delta, at: realTime };
        if (e.judgement === 'miss') {
          if (run >= 20) {
            this.audio.comboBreak();
            this.renderer.comboBreak(realTime, lowFx);
          }
          run = 0;
        } else {
          run++;
          this.comboAt = realTime;
          if (run % 100 === 0) {
            this.audio.milestone();
            this.renderer.milestone(run, realTime);
          }
        }
      }
      this.lastCombo = this.engine.combo;
      this.engine.events = [];
    }

    const t = this.paused ? this.pausedAt : gt;
    let countdown: number | null = null;
    if (!this.paused) {
      const until = (this.resumeCheckAt ?? 0) - t;
      if (t < 0) countdown = Math.ceil(-t);
      else if (until > 0) countdown = Math.ceil(until);
    }
    this.renderer.draw({
      drawTime: t - this.vOff,
      realTime,
      engine: this.engine,
      pressed: this.autoplay ? this.autoPressed.map(Boolean).concat(Array(8).fill(false)).slice(0, this.chart.mode) : this.input.pressed,
      keyLabels: this.settings.keys[this.chart.mode].map(keyLabel),
      speed: this.settings.speed,
      lowFx,
      title: this.song.title,
      subtitle: `${this.song.subtitle} · ${this.chart.mode}K ${this.chart.difficulty} Lv.${this.chart.level}`,
      progress: t / this.song.duration,
      countdown,
      lastJudge: this.lastJudge,
      comboAt: this.comboAt,
      beat: this.song.bpm > 0 ? (t - this.song.offset / 1000) * (this.song.bpm / 60) : 0,
    });

    if (!this.paused && !this.ended && this.engine.finished && gt > this.lastEnd + 1.5) this.finish();
  };

  private autoStep(until: number, sound: boolean) {
    const ns = this.engine.notes;
    // 按时间顺序交替处理松开与按下，避免同轨长条尾和下一个音符冲突
    for (;;) {
      this.autoRelease.sort((x, y) => x.t - y.t);
      const r = this.autoRelease[0];
      const n = this.autoIdx < ns.length ? ns[this.autoIdx] : null;
      const rt = r && r.t <= until ? r.t : Infinity;
      const nt = n && n.time <= until ? n.time : Infinity;
      if (rt === Infinity && nt === Infinity) break;
      if (rt <= nt) {
        this.autoRelease.shift();
        this.engine.release(r.lane, r.t);
        this.autoPressed[r.lane] = false;
      } else {
        this.autoIdx++;
        if (sound) this.audio.hit();
        this.engine.press(n!.lane, n!.time);
        this.autoPressed[n!.lane] = true;
        this.autoRelease.push({ lane: n!.lane, t: n!.end ?? n!.time + 0.07 });
      }
    }
  }

  pause() {
    if (this.paused || this.ended) return;
    const now = performance.now();
    this.pausedAt = this.gameTime(now);
    this.paused = true;
    this.audio.stop();
    this.input.clear();
    this.input.enabled = false;
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.input.enabled = true;
    const songPos = this.pausedAt + this.aOff;
    if (songPos <= 0) {
      this.audio.play(this.buffer, 0, LEAD_IN);
      this.resumeCheckAt = null;
    } else {
      // 倒计时 3 秒后从暂停处继续；期间画面回放暂停前 3 秒
      this.audio.play(this.buffer, songPos, LEAD_IN);
      this.resumeCheckAt = this.pausedAt;
    }
  }

  private finish() {
    this.ended = true;
    const e = this.engine;
    setTimeout(() => {
      this.destroy();
      this.onEnd({
        score: e.score,
        accuracy: e.accuracy,
        maxCombo: e.maxCombo,
        counts: { ...e.counts },
        early: e.early,
        late: e.late,
        fc: e.fullCombo,
        ap: e.allPerfect,
        units: e.totalUnits,
      });
    }, 600);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.audio.stop();
    this.input.enabled = false;
    this.input.clear();
  }
}
