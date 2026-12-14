import type { ScoreEvent, SongData } from '../types';

const SR = 44100;
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** 用 OfflineAudioContext 把乐谱数据离线合成为一段音频 */
export async function renderSong(song: SongData): Promise<AudioBuffer> {
  const events = song.events ?? [];
  const spb = 60 / song.bpm;
  const off = song.offset / 1000;
  const len = Math.ceil(song.duration * SR) + SR;
  const ctx = new OfflineAudioContext(2, len, SR);

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  comp.attack.value = 0.004;
  comp.release.value = 0.2;
  const master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(comp).connect(ctx.destination);

  // 主旋律与琶音的延迟效果
  const delay = ctx.createDelay(1);
  delay.delayTime.value = spb * 0.75;
  const fb = ctx.createGain();
  fb.gain.value = 0.28;
  const wet = ctx.createGain();
  wet.gain.value = 0.22;
  delay.connect(fb).connect(delay);
  delay.connect(wet).connect(master);

  const noise = ctx.createBuffer(1, SR, SR);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  const pans = new Map<string, StereoPannerNode>();
  const bus = (name: string, pan: number) => {
    let p = pans.get(name);
    if (!p) {
      p = ctx.createStereoPanner();
      p.pan.value = pan;
      p.connect(master);
      pans.set(name, p);
    }
    return p;
  };

  const env = (g: GainNode, t: number, a: number, peak: number, d: number, s: number, rel: number, end: number) => {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setTargetAtTime(peak * s, t + a, d / 3);
    g.gain.setValueAtTime(peak * s, Math.max(t + a, end));
    g.gain.setTargetAtTime(0, Math.max(t + a, end), rel / 3);
  };

  const play = (e: ScoreEvent) => {
    const t = off + e.t * spb;
    const dur = e.d * spb;
    switch (e.i) {
      case 'kick': {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.setValueAtTime(160, t);
        o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
        g.gain.setValueAtTime(1.0 * e.v, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
        o.connect(g).connect(bus('c', 0));
        o.start(t);
        o.stop(t + 0.4);
        break;
      }
      case 'snare': {
        const n = ctx.createBufferSource();
        n.buffer = noise;
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = 1900;
        f.Q.value = 0.7;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.55 * e.v, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        n.connect(f).connect(g).connect(bus('c', 0));
        n.start(t);
        n.stop(t + 0.22);
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(210, t);
        o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.35 * e.v, t);
        og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
        o.connect(og).connect(bus('c', 0));
        o.start(t);
        o.stop(t + 0.12);
        break;
      }
      case 'hat': {
        const n = ctx.createBufferSource();
        n.buffer = noise;
        const f = ctx.createBiquadFilter();
        f.type = 'highpass';
        f.frequency.value = 7500;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.22 * e.v, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
        n.connect(f).connect(g).connect(bus('h', 0.25));
        n.start(t);
        n.stop(t + 0.06);
        break;
      }
      case 'bass': {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = mtof(e.p);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.Q.value = 6;
        f.frequency.setValueAtTime(900, t);
        f.frequency.exponentialRampToValueAtTime(220, t + Math.min(dur, 0.3));
        const g = ctx.createGain();
        env(g, t, 0.005, 0.32 * e.v, 0.1, 0.7, 0.05, t + dur);
        o.connect(f).connect(g).connect(bus('c', 0));
        o.start(t);
        o.stop(t + dur + 0.1);
        break;
      }
      case 'pad': {
        const g = ctx.createGain();
        env(g, t, 0.35, 0.045 * e.v, 0.5, 0.8, 0.4, t + dur - 0.1);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 1300;
        f.connect(g).connect(bus('p', -0.2));
        for (const det of [-9, 9]) {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = mtof(e.p);
          o.detune.value = det;
          o.connect(f);
          o.start(t);
          o.stop(t + dur + 0.5);
        }
        break;
      }
      case 'arp': {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = mtof(e.p);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(3200, t);
        f.frequency.exponentialRampToValueAtTime(500, t + 0.12);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.07 * e.v, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + Math.max(0.12, dur * 0.9));
        const p = bus('a', 0.35);
        o.connect(f).connect(g);
        g.connect(p);
        g.connect(delay);
        o.start(t);
        o.stop(t + dur + 0.05);
        break;
      }
      case 'lead': {
        const g = ctx.createGain();
        env(g, t, 0.01, 0.14 * e.v, 0.15, 0.75, 0.12, t + dur - 0.02);
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.Q.value = 3;
        f.frequency.setValueAtTime(4200, t);
        f.frequency.setTargetAtTime(2200, t, 0.15);
        f.connect(g);
        g.connect(bus('l', -0.1));
        g.connect(delay);
        for (const [type, det] of [['sawtooth', -7], ['sawtooth', 7], ['square', 0]] as const) {
          const o = ctx.createOscillator();
          o.type = type;
          o.frequency.value = mtof(e.p);
          o.detune.value = det;
          const og = ctx.createGain();
          og.gain.value = type === 'square' ? 0.5 : 1;
          o.connect(og).connect(f);
          o.start(t);
          o.stop(t + dur + 0.3);
        }
        break;
      }
    }
  };

  for (const e of events) play(e);
  return ctx.startRendering();
}
