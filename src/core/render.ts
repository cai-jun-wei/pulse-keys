import type { JudgeEngine, Judgement } from './judge';
import type { Note } from '../types';

export const JUDGE_COLOR: Record<Judgement, string> = {
  perfect: '#7df9ff',
  great: '#b98cff',
  good: '#ffd36e',
  miss: '#ff5c7a',
};
export const JUDGE_TEXT: Record<Judgement, string> = { perfect: 'PERFECT', great: 'GREAT', good: 'GOOD', miss: 'MISS' };

const LANE_COLORS: Record<number, string[]> = {
  4: ['#5f8bff', '#b66bff', '#b66bff', '#5f8bff'],
  5: ['#5f8bff', '#b66bff', '#ff6bcf', '#b66bff', '#5f8bff'],
  6: ['#b66bff', '#5f8bff', '#45d4ff', '#45d4ff', '#5f8bff', '#b66bff'],
};

interface Burst {
  lane: number;
  t: number;
  j: Judgement;
  tail: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  col: string;
  size: number;
}

export interface FrameState {
  /** 用于绘制的游戏时间（已含画面偏移） */
  drawTime: number;
  realTime: number;
  engine: JudgeEngine;
  pressed: boolean[];
  keyLabels: string[];
  speed: number;
  lowFx: boolean;
  title: string;
  subtitle: string;
  progress: number;
  countdown: number | null;
  lastJudge: { j: Judgement; delta?: number; at: number } | null;
  comboAt: number;
  /** 当前拍数（含小数），用于随节拍的脉动 */
  beat: number;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  private dpr = 1;
  private bursts: Burst[] = [];
  private laneX: number[] = [];
  private laneW: number[] = [];
  private fieldX = 0;
  private fieldW = 0;
  judgeY = 0;
  private maxHold = 0;
  private notes: Note[] = [];
  private particles: Particle[] = [];
  private lastFrame = 0;
  private pressAt: number[] = [];
  private releaseAt: number[] = [];
  private prevPressed: boolean[] = [];
  private hitAt: { t: number; j: Judgement }[] = [];
  private shake = { amp: 0, at: 0 };
  private linePulse = 0;
  private breakAt = -10;
  private mile: { n: number; at: number } | null = null;

  constructor(private canvas: HTMLCanvasElement, private lanes: number) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  setNotes(notes: Note[]) {
    this.notes = notes;
    this.maxHold = notes.reduce((m, n) => Math.max(m, n.end !== undefined ? n.end - n.time : 0), 0);
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
    const base = Math.max(58, Math.min(100, this.h * 0.105, (this.w * 0.62) / this.lanes));
    const widths = Array.from({ length: this.lanes }, (_, i) => (this.lanes === 5 && i === 2 ? base * 1.4 : base));
    this.fieldW = widths.reduce((a, b) => a + b, 0);
    this.fieldX = Math.round((this.w - this.fieldW) / 2);
    let x = this.fieldX;
    this.laneX = [];
    this.laneW = widths;
    for (const wd of widths) {
      this.laneX.push(x);
      x += wd;
    }
    this.judgeY = Math.round(this.h - Math.max(86, this.h * 0.15));
  }

  burst(lane: number, j: Judgement, t: number, lowFx: boolean, tail = false) {
    this.bursts.push({ lane, t, j, tail });
    if (j === 'miss') {
      if (!lowFx) this.kick(3, t);
      return;
    }
    this.hitAt[lane] = { t, j };
    this.linePulse = t;
    if (lowFx) return;
    const cx = this.laneX[lane] + this.laneW[lane] / 2;
    const n = (j === 'perfect' ? 22 : j === 'great' ? 14 : 7) >> (tail ? 1 : 0);
    const col = JUDGE_COLOR[j];
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.95;
      const v = 260 + Math.random() * 520;
      this.particles.push({
        x: cx + (Math.random() - 0.5) * this.laneW[lane] * 0.5,
        y: this.judgeY,
        vx: Math.cos(a) * v * 0.6,
        vy: Math.sin(a) * v,
        life: 0,
        max: 0.35 + Math.random() * 0.3,
        col: Math.random() < 0.35 ? '#ffffff' : col,
        size: 2 + Math.random() * 2.5,
      });
    }
  }

  milestone(n: number, t: number) {
    this.mile = { n, at: t };
  }

  comboBreak(t: number, lowFx: boolean) {
    this.breakAt = t;
    if (!lowFx) this.kick(7, t);
  }

  private kick(amp: number, t: number) {
    const cur = this.shake.amp * Math.max(0, 1 - (t - this.shake.at) / 0.25);
    this.shake = { amp: Math.max(cur, amp), at: t };
  }

  /** 每像素秒数换算：速度 5 时音符约 0.9 秒落到判定线 */
  private pps(speed: number) {
    return speed * this.h * 0.17;
  }

  draw(s: FrameState) {
    const c = this.ctx;
    const { w, h } = this;
    const dt = this.lastFrame ? Math.min(0.05, Math.max(0, s.realTime - this.lastFrame)) : 0;
    this.lastFrame = s.realTime;
    for (let i = 0; i < this.lanes; i++) {
      if (s.pressed[i] && !this.prevPressed[i]) this.pressAt[i] = s.realTime;
      if (!s.pressed[i] && this.prevPressed[i]) this.releaseAt[i] = s.realTime;
      this.prevPressed[i] = s.pressed[i];
    }
    // 长条按住时，判定线上持续冒火花
    if (!s.lowFx) {
      s.engine.holding.forEach((idx, lane) => {
        if (idx === null) return;
        const cx = this.laneX[lane] + this.laneW[lane] / 2;
        const col = LANE_COLORS[this.lanes][lane];
        const k = dt * 60;
        for (let i = 0; i < 2 * k; i++) {
          if (Math.random() > k) continue;
          this.particles.push({
            x: cx + (Math.random() - 0.5) * this.laneW[lane] * 0.55,
            y: this.judgeY,
            vx: (Math.random() - 0.5) * 120,
            vy: -180 - Math.random() * 260,
            life: 0,
            max: 0.25 + Math.random() * 0.2,
            col: Math.random() < 0.5 ? '#ffffff' : col,
            size: 1.5 + Math.random() * 2,
          });
        }
      });
    }
    for (const p of this.particles) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 1400 * dt;
      p.vx *= 1 - 2.5 * dt;
    }
    this.particles = this.particles.filter((p) => p.life < p.max);
    if (this.particles.length > 600) this.particles.splice(0, this.particles.length - 600);

    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const beatK = s.lowFx ? 0 : Math.pow(1 - (((s.beat % 1) + 1) % 1), 3);

    // 背景
    const bg = c.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0b0a1c');
    bg.addColorStop(1, '#05050d');
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    // 外围装饰：网格与光晕，只在轨道外
    c.save();
    c.strokeStyle = 'rgba(120,110,255,0.06)';
    c.lineWidth = 1;
    const gs = 48;
    const scroll = ((s.realTime * 30) % gs + gs) % gs;
    for (let y = -gs + scroll; y < h; y += gs) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(w, y);
      c.stroke();
    }
    for (let x = 0; x < w; x += gs) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, h);
      c.stroke();
    }
    const glow = c.createRadialGradient(w / 2, this.judgeY, 0, w / 2, this.judgeY, w * 0.6);
    glow.addColorStop(0, `rgba(110,80,255,${0.16 + 0.12 * beatK})`);
    glow.addColorStop(1, 'rgba(110,80,255,0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, w, h);
    c.restore();

    // 震屏：只作用于轨道与特效，HUD 不动
    const shakeAmp = this.shake.amp * Math.max(0, 1 - (s.realTime - this.shake.at) / 0.25);
    c.save();
    if (shakeAmp > 0.1) c.translate((Math.random() - 0.5) * 2 * shakeAmp, (Math.random() - 0.5) * 2 * shakeAmp);

    // 轨道面板
    c.fillStyle = 'rgba(8,8,20,0.92)';
    c.fillRect(this.fieldX, 0, this.fieldW, h);
    const colors = LANE_COLORS[this.lanes];
    for (let i = 0; i < this.lanes; i++) {
      if (this.lanes === 5 && i === 2) {
        c.fillStyle = 'rgba(255,107,207,0.05)';
        c.fillRect(this.laneX[i], 0, this.laneW[i], h);
      }
      // 按下时光柱全亮，松开后 0.15 秒淡出；刚按下的一瞬更亮
      let beam = 0;
      if (s.pressed[i]) beam = 0.36 + 0.3 * Math.max(0, 1 - (s.realTime - (this.pressAt[i] ?? 0)) / 0.1);
      else if (this.releaseAt[i] !== undefined) beam = 0.36 * Math.max(0, 1 - (s.realTime - this.releaseAt[i]) / 0.15);
      if (beam > 0.005) {
        const g = c.createLinearGradient(0, this.judgeY, 0, this.judgeY - h * 0.5);
        g.addColorStop(0, hexA(colors[i], beam));
        g.addColorStop(1, hexA(colors[i], 0));
        c.fillStyle = g;
        c.fillRect(this.laneX[i], 0, this.laneW[i], this.judgeY);
      }
    }
    c.strokeStyle = 'rgba(255,255,255,0.07)';
    c.lineWidth = 1;
    for (let i = 1; i < this.lanes; i++) {
      c.beginPath();
      c.moveTo(this.laneX[i] + 0.5, 0);
      c.lineTo(this.laneX[i] + 0.5, h);
      c.stroke();
    }
    // 边框霓虹
    c.save();
    c.shadowColor = '#7b5cff';
    c.shadowBlur = s.lowFx ? 0 : 14 + 16 * beatK;
    c.strokeStyle = '#7b5cff';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(this.fieldX, 0);
    c.lineTo(this.fieldX, h);
    c.moveTo(this.fieldX + this.fieldW, 0);
    c.lineTo(this.fieldX + this.fieldW, h);
    c.stroke();
    c.restore();

    this.drawNotes(s, colors);

    // 判定线
    c.save();
    const lp = s.lowFx ? 0 : Math.max(0, 1 - (s.realTime - this.linePulse) / 0.12);
    c.shadowColor = '#9fd8ff';
    c.shadowBlur = s.lowFx ? 0 : 12 + 18 * lp;
    c.fillStyle = lp > 0 ? '#ffffff' : '#d9ecff';
    const lh = 4 + 3 * lp;
    c.fillRect(this.fieldX, this.judgeY - lh / 2, this.fieldW, lh);
    c.restore();

    // 键位提示
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let i = 0; i < this.lanes; i++) {
      const x = this.laneX[i];
      const down = s.pressed[i] && !s.lowFx ? 3 : 0;
      const y = this.judgeY + 14 + down;
      const bh = Math.min(48, h - y - 14);
      const inset = s.pressed[i] && !s.lowFx ? 7 : 5;
      c.fillStyle = s.pressed[i] ? hexA(colors[i], 0.55) : 'rgba(255,255,255,0.05)';
      roundRect(c, x + inset, y, this.laneW[i] - inset * 2, bh, 8);
      c.fill();
      // 命中闪光：键帽按判定颜色亮一下
      const ha = this.hitAt[i];
      const hk = ha && !s.lowFx ? Math.max(0, 1 - (s.realTime - ha.t) / 0.18) : 0;
      if (hk > 0) {
        c.fillStyle = hexA(JUDGE_COLOR[ha!.j], 0.6 * hk);
        c.fill();
      }
      c.strokeStyle = hk > 0 ? '#ffffff' : hexA(colors[i], s.pressed[i] ? 1 : 0.45);
      c.lineWidth = 1.5 + hk * 1.5;
      c.stroke();
      c.fillStyle = s.pressed[i] ? '#fff' : 'rgba(230,230,255,0.75)';
      c.font = '600 15px "Segoe UI", system-ui, sans-serif';
      c.fillText(s.keyLabels[i], x + this.laneW[i] / 2, y + bh / 2);
    }

    this.drawBursts(s);
    this.drawParticles();
    c.restore();
    this.drawHud(s);
  }

  private drawNotes(s: FrameState, colors: string[]) {
    const c = this.ctx;
    const pps = this.pps(s.speed);
    const top = s.drawTime + (this.judgeY + 40) / pps;
    const from = s.drawTime - this.maxHold - 0.4;
    // 二分查找第一个可能可见的音符
    let lo = 0;
    let hi = this.notes.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (this.notes[m].time < from) lo = m + 1;
      else hi = m;
    }
    const nh = Math.max(12, Math.round(this.h * 0.02));
    for (let i = lo; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time > top) break;
      const st = s.engine.states[i];
      const x = this.laneX[n.lane];
      const lw = this.laneW[n.lane];
      const col = colors[n.lane];
      const yHead = this.judgeY - (n.time - s.drawTime) * pps;
      if (n.end === undefined) {
        if (st.head !== null) continue;
        if (yHead > this.h + nh) continue;
        this.drawTap(x, lw, yHead, nh, col);
        continue;
      }
      if (st.tail !== null && st.head !== 'miss' && st.tail !== 'miss') continue;
      const holding = s.engine.holding[n.lane] === i;
      const dead = st.head === 'miss' || st.tail === 'miss';
      const yTail = this.judgeY - (n.end - s.drawTime) * pps;
      if (yTail > this.h + nh) continue;
      const yH = holding ? this.judgeY : yHead;
      const bw = lw * 0.62;
      const bx = x + (lw - bw) / 2;
      c.fillStyle = dead ? 'rgba(120,120,140,0.28)' : hexA(col, holding ? 0.62 : 0.4);
      c.fillRect(bx, yTail, bw, Math.max(0, yH - yTail));
      if (holding && !s.lowFx) {
        c.fillStyle = 'rgba(255,255,255,0.18)';
        c.fillRect(bx + bw * 0.3, yTail, bw * 0.4, Math.max(0, yH - yTail));
      }
      // 条尾
      c.fillStyle = dead ? 'rgba(150,150,170,0.5)' : hexA(col, 0.9);
      roundRect(c, bx - 3, yTail - 4, bw + 6, 8, 3);
      c.fill();
      // 条头
      if (!holding || dead) this.drawTap(x, lw, yH, nh, dead ? '#6b6b80' : col, true);
      else this.drawTap(x, lw, this.judgeY, nh, col, true);
    }
  }

  private drawTap(x: number, lw: number, y: number, nh: number, col: string, head = false) {
    const c = this.ctx;
    const pad = 4;
    c.fillStyle = col;
    roundRect(c, x + pad, y - nh / 2, lw - pad * 2, nh, 4);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.fillRect(x + pad + 3, y - nh / 2 + 2, lw - pad * 2 - 6, 2);
    if (head) {
      c.strokeStyle = 'rgba(255,255,255,0.85)';
      c.lineWidth = 1.5;
      roundRect(c, x + pad, y - nh / 2, lw - pad * 2, nh, 4);
      c.stroke();
    }
  }

  private drawBursts(s: FrameState) {
    const c = this.ctx;
    const life = 0.4;
    this.bursts = this.bursts.filter((b) => s.realTime - b.t < life);
    for (const b of this.bursts) {
      const p = (s.realTime - b.t) / life;
      const q = 1 - p;
      const lx = this.laneX[b.lane];
      const lw = this.laneW[b.lane];
      const cx = lx + lw / 2;
      const col = JUDGE_COLOR[b.j];
      if (b.j === 'miss') {
        const g = c.createLinearGradient(0, this.judgeY, 0, this.judgeY - 120);
        g.addColorStop(0, hexA(col, 0.4 * q));
        g.addColorStop(1, hexA(col, 0));
        c.fillStyle = g;
        c.fillRect(lx, this.judgeY - 120, lw, 120);
        continue;
      }
      if (s.lowFx) {
        c.fillStyle = hexA(col, 0.35 * q);
        c.fillRect(lx, this.judgeY - 30, lw, 30);
        continue;
      }
      c.save();
      c.globalCompositeOperation = 'lighter';
      // 光柱：Perfect / Great 往上冲一道
      if ((b.j === 'perfect' || b.j === 'great') && !b.tail) {
        const ph = this.h * (b.j === 'perfect' ? 0.42 : 0.28) * (0.7 + 0.3 * q);
        const pw = lw * (0.9 - 0.5 * p);
        const g = c.createLinearGradient(0, this.judgeY, 0, this.judgeY - ph);
        g.addColorStop(0, hexA(col, 0.55 * q));
        g.addColorStop(1, hexA(col, 0));
        c.fillStyle = g;
        c.fillRect(cx - pw / 2, this.judgeY - ph, pw, ph);
      }
      // 中心白光
      const core = q * q;
      const r = lw * (0.45 + 0.6 * p);
      const rg = c.createRadialGradient(cx, this.judgeY, 0, cx, this.judgeY, r);
      rg.addColorStop(0, `rgba(255,255,255,${0.9 * core})`);
      rg.addColorStop(0.35, hexA(col, 0.6 * core));
      rg.addColorStop(1, hexA(col, 0));
      c.fillStyle = rg;
      c.fillRect(cx - r, this.judgeY - r, r * 2, r * 2);
      // 扩散环
      const ease = 1 - Math.pow(q, 3);
      c.strokeStyle = hexA(col, q);
      c.lineWidth = 4 * q + 1;
      c.beginPath();
      c.ellipse(cx, this.judgeY, lw * (0.3 + ease * 0.5), 8 + ease * 26, 0, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
  }

  private drawParticles() {
    const c = this.ctx;
    if (!this.particles.length) return;
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      const a = 1 - p.life / p.max;
      c.fillStyle = hexA(p.col, a);
      const sz = p.size * (0.6 + 0.4 * a);
      // 拖尾：沿速度方向拉长
      const sp = Math.hypot(p.vx, p.vy) || 1;
      const len = Math.min(14, sp * 0.012);
      c.save();
      c.translate(p.x, p.y);
      c.rotate(Math.atan2(p.vy, p.vx));
      c.fillRect(-len, -sz / 2, len + sz, sz);
      c.restore();
    }
    c.restore();
  }

  private drawHud(s: FrameState) {
    const c = this.ctx;
    const { w, h } = this;
    const cx = this.fieldX + this.fieldW / 2;
    // 进度条
    c.fillStyle = 'rgba(255,255,255,0.08)';
    c.fillRect(this.fieldX, 0, this.fieldW, 4);
    c.fillStyle = '#8a6bff';
    c.fillRect(this.fieldX, 0, this.fieldW * Math.max(0, Math.min(1, s.progress)), 4);

    // 左上：曲目
    c.textAlign = 'left';
    c.textBaseline = 'top';
    c.fillStyle = '#ffffff';
    c.font = '700 20px "Segoe UI", system-ui, sans-serif';
    c.fillText(s.title, 24, 22);
    c.fillStyle = 'rgba(200,200,255,0.65)';
    c.font = '500 14px "Segoe UI", system-ui, sans-serif';
    c.fillText(s.subtitle, 24, 50);

    // 右上：分数与准确率
    c.textAlign = 'right';
    c.fillStyle = '#ffffff';
    c.font = '700 32px "Consolas", "Segoe UI", monospace';
    c.fillText(String(s.engine.score).padStart(7, '0'), w - 24, 18);
    c.fillStyle = '#9fe9ff';
    c.font = '600 16px "Consolas", "Segoe UI", monospace';
    c.fillText(s.engine.accuracy.toFixed(2) + '%', w - 24, 58);

    // 连击（轨道中上部）
    const combo = s.engine.combo;
    if (combo >= 2) {
      const k = Math.max(0, 1 - (s.realTime - s.comboAt) / 0.14);
      const pop = s.lowFx ? 1 : 1 + 0.3 * k * k;
      c.save();
      c.translate(cx, h * 0.24 - (s.lowFx ? 0 : 6 * k));
      c.scale(pop, pop);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const tier = combo >= 300 ? '#ffd36e' : combo >= 100 ? '#7df9ff' : '#ffffff';
      if (!s.lowFx && combo >= 50) {
        c.shadowColor = tier;
        c.shadowBlur = 10 + 14 * k;
      }
      c.fillStyle = tier;
      c.font = '800 46px "Segoe UI", system-ui, sans-serif';
      c.fillText(String(combo), 0, 0);
      c.shadowBlur = 0;
      c.fillStyle = 'rgba(190,170,255,0.7)';
      c.font = '600 13px "Segoe UI", system-ui, sans-serif';
      c.fillText('COMBO', 0, 30);
      c.restore();
    }

    // 判定文字
    const lj = s.lastJudge;
    if (lj && s.realTime - lj.at < 0.5) {
      const age = s.realTime - lj.at;
      const a = age < 0.35 ? 1 : 1 - (age - 0.35) / 0.15;
      // 先放大再回弹（easeOutBack），Miss 改为向下掉
      const e = Math.min(1, age / 0.14);
      const back = 1 + 2.7 * Math.pow(e - 1, 3) + 1.7 * Math.pow(e - 1, 2);
      const sc = s.lowFx ? 1 : lj.j === 'miss' ? 1 : 1.55 - 0.55 * back;
      const dy = s.lowFx ? 0 : lj.j === 'miss' ? age * 40 : -age * 12;
      c.save();
      c.globalAlpha = a;
      c.translate(cx, h * 0.36 + dy);
      c.scale(sc, sc);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      if (!s.lowFx && lj.j !== 'miss') {
        c.shadowColor = JUDGE_COLOR[lj.j];
        c.shadowBlur = lj.j === 'perfect' ? 18 : 10;
      }
      c.fillStyle = JUDGE_COLOR[lj.j];
      c.font = `800 ${lj.j === 'perfect' ? 34 : 30}px "Segoe UI", system-ui, sans-serif`;
      c.fillText(JUDGE_TEXT[lj.j], 0, 0);
      c.shadowBlur = 0;
      if (lj.delta !== undefined && (lj.j === 'great' || lj.j === 'good' || (lj.j === 'miss' && lj.delta < 0))) {
        const early = lj.delta < 0;
        c.font = '700 13px "Segoe UI", system-ui, sans-serif';
        c.fillStyle = early ? '#7fb2ff' : '#ff9f7f';
        c.fillText(`${early ? 'EARLY' : 'LATE'} ${Math.round(Math.abs(lj.delta) * 1000)}ms`, 0, 26);
      }
      c.restore();
    }

    // 断连：四周泛红
    const bk = Math.max(0, 1 - (s.realTime - this.breakAt) / 0.45);
    if (bk > 0) {
      const vg = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
      vg.addColorStop(0, 'rgba(255,40,80,0)');
      vg.addColorStop(1, `rgba(255,40,80,${0.35 * bk})`);
      c.fillStyle = vg;
      c.fillRect(0, 0, w, h);
    }
    // 连击里程碑：100 / 200 / 300 …
    if (this.mile) {
      const age = s.realTime - this.mile.at;
      if (age > 1) this.mile = null;
      else {
        const k = 1 - age;
        if (!s.lowFx) {
          c.fillStyle = `rgba(125,249,255,${0.12 * Math.max(0, 1 - age / 0.2)})`;
          c.fillRect(this.fieldX, 0, this.fieldW, h);
        }
        const e = Math.min(1, age / 0.18);
        const sc = s.lowFx ? 1 : 0.6 + 0.4 * (1 - Math.pow(1 - e, 3));
        c.save();
        c.globalAlpha = Math.min(1, k * 2);
        c.translate(cx, h * 0.15 - age * 20);
        c.scale(sc, sc);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.shadowColor = '#7df9ff';
        c.shadowBlur = s.lowFx ? 0 : 20;
        c.fillStyle = '#ffffff';
        c.font = 'italic 900 34px "Segoe UI", system-ui, sans-serif';
        c.fillText(`${this.mile.n} COMBO!`, 0, 0);
        c.restore();
      }
    }

    if (s.countdown !== null) {
      c.save();
      c.fillStyle = 'rgba(5,5,13,0.35)';
      c.fillRect(0, 0, w, h);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#ffffff';
      c.font = '800 96px "Segoe UI", system-ui, sans-serif';
      c.fillText(String(s.countdown), cx, h * 0.45);
      c.restore();
    }
  }
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`;
}
