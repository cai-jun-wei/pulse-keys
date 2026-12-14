/**
 * 音频引擎：负责播放与「歌曲时间」时钟。
 * 歌曲时间由 AudioContext 的输出时间换算而来，并用 performance.now() 平滑插值，
 * 音符位置、输入判定和进度条都读这一个时钟。
 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  musicGain!: GainNode;
  sfxGain!: GainNode;
  previewGain!: GainNode;
  private source: AudioBufferSourceNode | null = null;
  private preview: AudioBufferSourceNode | null = null;
  private hitBuf: AudioBuffer | null = null;
  /** 歌曲第 0 秒对应的 AudioContext 时间 */
  private startCtx = 0;
  /** ctxTime ≈ perf/1000 + est */
  private est: number | null = null;

  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.musicGain = this.ctx.createGain();
      this.musicGain.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.connect(this.ctx.destination);
      this.previewGain = this.ctx.createGain();
      this.previewGain.connect(this.musicGain);
      this.hitBuf = this.makeHit();
    }
    if (this.ctx.state !== 'running') void this.ctx.resume();
  }

  setVolumes(music: number, sfx: number) {
    if (!this.ctx) return;
    this.musicGain.gain.value = music;
    this.sfxGain.gain.value = sfx;
  }

  private makeHit(): AudioBuffer {
    // 打击音：低频「咚」+ 高频「哒」+ 一点噪声颗粒，约 90ms
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 0.09);
    const b = ctx.createBuffer(1, len, sr);
    const d = b.getChannelData(0);
    let ph = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const f = 70 + 150 * Math.exp(-t * 60);
      ph += (2 * Math.PI * f) / sr;
      const body = Math.sin(ph) * Math.exp(-t * 38) * 0.75;
      const click = Math.sin(2 * Math.PI * 2400 * t) * Math.exp(-t * 260) * 0.35;
      const noise = (Math.random() * 2 - 1) * Math.exp(-t * 140) * 0.28;
      d[i] = Math.tanh((body + click + noise) * 1.4) * 0.7;
    }
    return b;
  }

  hit() {
    if (!this.ctx || !this.hitBuf) return;
    const s = this.ctx.createBufferSource();
    s.buffer = this.hitBuf;
    s.connect(this.sfxGain);
    s.start();
  }

  /** 连击里程碑（每 100 连）：一串上行的亮音 */
  milestone() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const notes = [1046.5, 1318.5, 1568, 2093];
    notes.forEach((f, i) => {
      const when = ctx.currentTime + i * 0.045;
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, when);
      g.gain.exponentialRampToValueAtTime(0.18, when + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, when + 0.35);
      o.connect(g).connect(this.sfxGain);
      o.start(when);
      o.stop(when + 0.4);
    });
  }

  /** 断连（连击 ≥ 20 时 Miss）：一声短促的下滑 */
  comboBreak() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(420, t);
    o.frequency.exponentialRampToValueAtTime(90, t + 0.22);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(f).connect(g).connect(this.sfxGain);
    o.start(t);
    o.stop(t + 0.3);
  }

  /** 原始的 performance → AudioContext 输出时间映射 */
  private rawCtxAt(perfMs: number): number {
    const ctx = this.ctx!;
    const ts = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
    if (ts && ts.performanceTime && ts.contextTime !== undefined && ts.performanceTime > 0) {
      return ts.contextTime + (perfMs - ts.performanceTime) / 1000;
    }
    const lat = (ctx as AudioContext & { outputLatency?: number }).outputLatency || ctx.baseLatency || 0;
    return ctx.currentTime - lat + (perfMs - performance.now()) / 1000;
  }

  /** 每帧调用一次，平滑时钟估计，去除音频块造成的跳动 */
  tick(perfMs: number) {
    if (!this.ctx) return;
    const raw = this.rawCtxAt(perfMs) - perfMs / 1000;
    if (this.est === null || Math.abs(raw - this.est) > 0.03) this.est = raw;
    else this.est += (raw - this.est) * 0.05;
  }

  ctxAt(perfMs: number): number {
    if (!this.ctx) return 0;
    if (this.est === null) this.tick(perfMs);
    return perfMs / 1000 + (this.est as number);
  }

  /** 给定 performance 时间戳（如 event.timeStamp）对应的歌曲时间（秒） */
  songTimeAt(perfMs: number): number {
    return this.ctxAt(perfMs) - this.startCtx;
  }

  /** 在 delay 秒后从歌曲的 from 秒处开始播放，此前歌曲时间为负数（倒计时） */
  play(buffer: AudioBuffer, from: number, delay: number) {
    this.stop();
    const ctx = this.ctx!;
    const when = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    s.connect(this.musicGain);
    s.start(when, Math.max(0, from));
    this.source = s;
    // startCtx 以输出时钟为准：when 时刻的样本在 when + 输出延迟后被听到，
    // 而 rawCtxAt 已经扣除了输出延迟，所以这里直接使用 when。
    this.startCtx = when - from;
    this.est = null;
  }

  stop() {
    if (this.source) {
      try {
        this.source.stop();
      } catch {
        /* 已停止 */
      }
      this.source.disconnect();
      this.source = null;
    }
  }

  playPreview(buffer: AudioBuffer, start: number, length = 14) {
    this.stopPreview();
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.loopStart = start;
    s.loopEnd = Math.min(buffer.duration, start + length);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, ctx.currentTime);
    g.gain.linearRampToValueAtTime(0.8, ctx.currentTime + 0.6);
    s.connect(g).connect(this.previewGain);
    s.start(ctx.currentTime, start);
    this.preview = s;
    (s as AudioBufferSourceNode & { _g?: GainNode })._g = g;
  }

  stopPreview() {
    if (!this.preview || !this.ctx) return;
    const s = this.preview as AudioBufferSourceNode & { _g?: GainNode };
    const t = this.ctx.currentTime;
    s._g?.gain.cancelScheduledValues(t);
    s._g?.gain.setValueAtTime(s._g.gain.value, t);
    s._g?.gain.linearRampToValueAtTime(0, t + 0.25);
    try {
      s.stop(t + 0.3);
    } catch {
      /* 已停止 */
    }
    this.preview = null;
  }

  /** 在 AudioContext 时间 when 播放一次节拍器声（校准用） */
  click(when: number, accent = false) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.value = accent ? 1760 : 1320;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.06);
    o.connect(g).connect(this.musicGain);
    o.start(when);
    o.stop(when + 0.08);
  }
}

export async function loadFileAudio(ctx: BaseAudioContext, url: string): Promise<AudioBuffer> {
  const res = await fetch(url);
  return ctx.decodeAudioData(await res.arrayBuffer());
}
