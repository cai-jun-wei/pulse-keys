import './style.css';
import { AudioEngine, loadFileAudio } from './core/audio';
import { SONGS, chartsOf, toNotes } from './core/content';
import { Game, type GameResult } from './core/game';
import { LaneInputManager } from './core/input';
import { gradeOf } from './core/judge';
import { RESERVED, keyLabel } from './core/keys';
import { DEFAULT_KEYS, bestKey, loadBest, loadSettings, saveSettings, submitBest, type Settings } from './core/storage';
import { renderSong } from './core/synth';
import { MODES, type Mode, type SongData } from './types';

type Screen = 'title' | 'select' | 'settings' | 'game' | 'result';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const audio = new AudioEngine();
const input = new LaneInputManager();
const buffers = new Map<string, AudioBuffer>();
let settings: Settings = loadSettings();
let screen: Screen = 'title';
let songIdx = 0;
let mode: Mode = 4;
let game: Game | null = null;
let loading = false;
let lastResult: { result: GameResult; isNew: boolean } | null = null;
let previewTimer = 0;

input.onImeDetected = () => toast('检测到输入法正在输入，请切换到英文输入');

function show(s: Screen) {
  screen = s;
  document.querySelectorAll('.screen').forEach((el) => el.classList.remove('active'));
  $(`#screen-${s}`).classList.add('active');
  if (s !== 'select') audio.stopPreview();
}

let toastTimer = 0;
function toast(msg: string) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('show'), 2200);
}

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const pct = (v: number) => v.toFixed(2) + '%';

async function bufferOf(song: SongData): Promise<AudioBuffer> {
  const cached = buffers.get(song.id);
  if (cached) return cached;
  const buf = song.audio.type === 'file' ? await loadFileAudio(audio.ctx!, song.audio.url) : await renderSong(song);
  buffers.set(song.id, buf);
  return buf;
}

/* ---------------- 标题 ---------------- */
async function enterFromTitle() {
  if (loading) return;
  loading = true;
  audio.unlock();
  audio.setVolumes(settings.musicVolume, settings.sfxVolume);
  $('#title-prompt').classList.add('hidden');
  const p = $('#title-progress');
  try {
    for (let i = 0; i < SONGS.length; i++) {
      p.textContent = `正在生成音乐 ${i + 1} / ${SONGS.length} …`;
      await bufferOf(SONGS[i]);
    }
  } catch (err) {
    p.textContent = '音乐生成失败：' + (err as Error).message;
    loading = false;
    return;
  }
  loading = false;
  openSelect();
}

/* ---------------- 选曲 ---------------- */
function openSelect() {
  show('select');
  renderSelect();
  schedulePreview();
}

function renderSelect() {
  const best = loadBest();
  const list = $('#song-list');
  list.innerHTML = '';
  SONGS.forEach((s, i) => {
    const li = document.createElement('li');
    li.className = 'song-item' + (i === songIdx ? ' active' : '');
    const b = best[bestKey(s.id, mode)];
    li.innerHTML = `<div class="t">${s.title}<span class="tag">${s.tag}</span></div>
      <div class="s">${s.subtitle} · ${s.bpm} BPM · ${fmtTime(s.duration)}${b ? ` · 最佳 ${b.grade} ${b.score.toLocaleString()}` : ''}</div>`;
    li.onclick = () => selectSong(i);
    li.ondblclick = () => startGame();
    list.appendChild(li);
  });
  const song = SONGS[songIdx];
  const charts = chartsOf(song.id);
  const chart = charts[mode];
  const b = best[bestKey(song.id, mode)];
  const keys = settings.keys[mode];
  $('#song-detail').innerHTML = `
    <div><h1>${song.title}</h1><div class="muted">${song.subtitle} · ${song.artist}</div></div>
    <div class="meta">
      <div>BPM<b>${song.bpm}</b></div>
      <div>时长<b>${fmtTime(song.duration)}</b></div>
      <div>难度<b>${chart ? chart.difficulty : '-'}</b></div>
      <div>物量<b>${chart ? chart.noteCount : '-'}</b></div>
    </div>
    <div class="modes">${MODES.map((m) => {
      const c = charts[m];
      return `<div class="mode${m === mode ? ' active' : ''}" data-mode="${m}"><div class="k">${m}K</div><div class="lv">${c ? `${c.difficulty} Lv.${c.level}` : '暂无谱面'}</div></div>`;
    }).join('')}</div>
    <div>
      <div class="muted" style="margin-bottom:8px">历史最佳（${mode}K）</div>
      ${b ? `<div class="best">
        <div><small>得分</small><b>${b.score.toLocaleString()}</b></div>
        <div><small>评级</small><b>${b.grade}</b></div>
        <div><small>准确率</small><b>${pct(b.accuracy)}</b></div>
        <div><small>最大连击</small><b>${b.maxCombo}</b></div>
      </div><div style="margin-top:8px">${b.ap ? '<span class="badge ap">AP</span>' : ''}${b.fc ? '<span class="badge fc">FC</span>' : ''}</div>` : '<div class="muted">还没有记录</div>'}
    </div>
    <div>
      <div class="muted" style="margin-bottom:8px">键位</div>
      <div class="keys-preview">${keys.map((k, i) => `<span class="${mode === 5 && i === 2 ? 'center' : ''}">${keyLabel(k)}</span>`).join('')}</div>
    </div>
    <div class="start-row">
      <button class="btn" id="btn-start">开始游戏 <kbd>Enter</kbd></button>
      <span class="muted">下落速度 ${settings.speed.toFixed(1)} · 音频偏移 ${settings.audioOffset}ms</span>
    </div>`;
  $('#song-detail').querySelectorAll<HTMLElement>('.mode').forEach((el) => {
    el.onclick = () => setMode(Number(el.dataset.mode) as Mode);
  });
  $('#btn-start').onclick = () => startGame();
}

function selectSong(i: number) {
  songIdx = (i + SONGS.length) % SONGS.length;
  renderSelect();
  $('#song-list').children[songIdx]?.scrollIntoView({ block: 'nearest' });
  schedulePreview();
}

function setMode(m: Mode) {
  mode = m;
  renderSelect();
}

function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = window.setTimeout(async () => {
    if (screen !== 'select') return;
    const song = SONGS[songIdx];
    const buf = await bufferOf(song);
    if (screen === 'select' && SONGS[songIdx] === song) audio.playPreview(buf, song.previewStart);
  }, 250);
}

/* ---------------- 游戏 ---------------- */
async function startGame() {
  const song = SONGS[songIdx];
  const chart = chartsOf(song.id)[mode];
  if (!chart) return toast('该模式暂无谱面');
  audio.stopPreview();
  const buf = await bufferOf(song);
  show('game');
  $('#pause-menu').classList.add('hidden');
  game?.destroy();
  game = new Game($('#game-canvas') as HTMLCanvasElement, audio, input, settings, song, chart, toNotes(song, chart), buf, (r) => {
    game = null;
    const isNew = submitBest(bestKey(song.id, mode), {
      score: r.score,
      accuracy: r.accuracy,
      maxCombo: r.maxCombo,
      grade: gradeOf(r.accuracy),
      fc: r.fc,
      ap: r.ap,
      date: new Date().toISOString(),
    });
    lastResult = { result: r, isNew };
    openResult();
  });
  game.start();
}

function pauseGame() {
  if (!game || game.paused) return;
  game.pause();
  $('#pause-menu').classList.remove('hidden');
}

function resumeGame() {
  if (!game) return;
  $('#pause-menu').classList.add('hidden');
  game.resume();
}

function quitGame() {
  game?.destroy();
  game = null;
  openSelect();
}

$('#pause-menu').addEventListener('click', (e) => {
  const act = (e.target as HTMLElement).closest('button')?.dataset.act;
  if (act === 'resume') resumeGame();
  if (act === 'retry') startGame();
  if (act === 'quit') quitGame();
});

/* ---------------- 结算 ---------------- */
function openResult() {
  if (!lastResult) return;
  const { result: r, isNew } = lastResult;
  const song = SONGS[songIdx];
  const chart = chartsOf(song.id)[mode]!;
  const g = gradeOf(r.accuracy);
  show('result');
  $('#result-body').innerHTML = `
    <div>
      <div class="grade grade-${g}">${g}</div>
      <div style="text-align:center;margin-top:12px">${r.ap ? '<span class="badge ap">ALL PERFECT</span>' : r.fc ? '<span class="badge fc">FULL COMBO</span>' : ''}</div>
    </div>
    <div>
      <div class="muted">${song.title} · ${mode}K ${chart.difficulty} Lv.${chart.level}</div>
      <div class="score">${String(r.score).padStart(7, '0')}${isNew ? '<span class="new">NEW BEST</span>' : ''}</div>
      <div class="row" style="gap:32px;margin-top:6px">
        <div><span class="muted">准确率</span> <b>${pct(r.accuracy)}</b></div>
        <div><span class="muted">最大连击</span> <b>${r.maxCombo}</b></div>
        <div><span class="muted">Early / Late</span> <b>${r.early} / ${r.late}</b></div>
      </div>
      <div class="jgrid">
        <div><small style="color:#7df9ff">PERFECT</small><b>${r.counts.perfect}</b></div>
        <div><small style="color:#b98cff">GREAT</small><b>${r.counts.great}</b></div>
        <div><small style="color:#ffd36e">GOOD</small><b>${r.counts.good}</b></div>
        <div><small style="color:#ff5c7a">MISS</small><b>${r.counts.miss}</b></div>
      </div>
      <div class="result-actions">
        <button class="btn" id="btn-retry">重试 <kbd>R</kbd></button>
        <button class="btn ghost" id="btn-back">返回选曲 <kbd>Esc</kbd></button>
      </div>
    </div>`;
  $('#btn-retry').onclick = () => startGame();
  $('#btn-back').onclick = () => openSelect();
}

/* ---------------- 设置 ---------------- */
let bindMode: Mode = 4;
let waitingBind: number | null = null;
const testPressed = new Set<string>();
let testMax = 0;
let calib: { clicks: number[]; taps: number[]; end: number; timer: number } | null = null;

function persist() {
  saveSettings(settings);
  audio.setVolumes(settings.musicVolume, settings.sfxVolume);
}

function openSettings() {
  show('settings');
  bindMode = mode;
  waitingBind = null;
  renderSettings();
}

function slider(id: string, label: string, min: number, max: number, step: number, value: number, fmt: (v: number) => string) {
  return `<div class="row"><label>${label}</label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}"><span class="val" id="${id}-val">${fmt(value)}</span></div>`;
}

function renderSettings() {
  const keys = settings.keys[bindMode];
  $('#settings-body').innerHTML = `
    <div class="card">
      <h3>键位</h3>
      <div class="seg" id="bind-modes">${MODES.map((m) => `<button data-m="${m}" class="${m === bindMode ? 'on' : ''}">${m}K</button>`).join('')}</div>
      <div class="bind-row">${keys.map((k, i) => `<button class="bind${waitingBind === i ? ' waiting' : ''}${bindMode === 5 && i === 2 ? ' center' : ''}" data-lane="${i}">${waitingBind === i ? '按键…' : keyLabel(k)}<small>轨道 ${i + 1}</small></button>`).join('')}</div>
      <div class="row"><button class="btn ghost small" id="bind-reset">恢复默认</button><span class="desc">点击轨道后按下新按键；与同模式其他轨道重复时自动交换。</span></div>
    </div>
    <div class="card">
      <h3>多键测试（${bindMode}K）</h3>
      <div class="keytest" id="keytest">${keys.map((k) => `<div data-code="${k}" class="${testPressed.has(k) ? 'on' : ''}">${keyLabel(k)}</div>`).join('')}</div>
      <div class="desc" id="keytest-info">同时按住多个键，检查是否都能亮起。本次最多同时识别 <b>${testMax}</b> 个键。部分键盘存在按键冲突，可换键位规避。</div>
    </div>
    <div class="card">
      <h3>游玩</h3>
      ${slider('speed', '下落速度', 1, 10, 0.5, settings.speed, (v) => v.toFixed(1))}
      <div class="row"><label>特效强度</label><div class="seg" id="fx-seg"><button data-fx="full" class="${settings.effects === 'full' ? 'on' : ''}">完整</button><button data-fx="low" class="${settings.effects === 'low' ? 'on' : ''}">降低</button></div></div>
      <div class="desc">「降低」会关闭粒子、光晕和缩放动画，判定仍以文字显示。下落速度只改变画面，不改变音乐与判定时间。</div>
    </div>
    <div class="card">
      <h3>音量</h3>
      ${slider('music', '音乐', 0, 1, 0.05, settings.musicVolume, (v) => Math.round(v * 100) + '%')}
      ${slider('sfx', '打击音效', 0, 1, 0.05, settings.sfxVolume, (v) => Math.round(v * 100) + '%')}
    </div>
    <div class="card" style="grid-column: 1 / -1">
      <h3>延迟补偿</h3>
      ${slider('aoff', '音频偏移', -200, 200, 1, settings.audioOffset, (v) => v + 'ms')}
      ${slider('voff', '画面偏移', -100, 100, 1, settings.visualOffset, (v) => v + 'ms')}
      <div class="row"><button class="btn small" id="calib-start">开始校准</button><span class="calib-box" id="calib-box">跟着节拍器按任意键：先听 4 拍预备，再按 8 拍。</span></div>
      <div class="desc">音频偏移：总是判定为 LATE 时调大，总是 EARLY 时调小，会同时影响判定与画面。画面偏移：只移动音符显示位置，用于音符看起来与判定线不同步的情况。</div>
    </div>`;

  $('#bind-modes').querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.onclick = () => { bindMode = Number(b.dataset.m) as Mode; waitingBind = null; testMax = 0; renderSettings(); }));
  $('#settings-body').querySelectorAll<HTMLButtonElement>('.bind').forEach((b) => (b.onclick = () => { waitingBind = Number(b.dataset.lane); renderSettings(); }));
  $('#bind-reset').onclick = () => { settings.keys[bindMode] = [...DEFAULT_KEYS[bindMode]]; persist(); renderSettings(); };
  $('#fx-seg').querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.onclick = () => { settings.effects = b.dataset.fx as Settings['effects']; persist(); renderSettings(); }));
  const bindSlider = (id: string, apply: (v: number) => void, fmt: (v: number) => string) => {
    const el = $(`#${id}`) as HTMLInputElement;
    el.oninput = () => { const v = Number(el.value); apply(v); $(`#${id}-val`).textContent = fmt(v); persist(); };
    el.onkeydown = (e) => e.stopPropagation();
  };
  bindSlider('speed', (v) => (settings.speed = v), (v) => v.toFixed(1));
  bindSlider('music', (v) => (settings.musicVolume = v), (v) => Math.round(v * 100) + '%');
  bindSlider('sfx', (v) => { settings.sfxVolume = v; audio.hit(); }, (v) => Math.round(v * 100) + '%');
  bindSlider('aoff', (v) => (settings.audioOffset = v), (v) => v + 'ms');
  bindSlider('voff', (v) => (settings.visualOffset = v), (v) => v + 'ms');
  $('#calib-start').onclick = (e) => { (e.target as HTMLElement).blur(); startCalibration(); };
}

function updateKeyTest() {
  const box = document.getElementById('keytest');
  if (!box) return;
  box.querySelectorAll<HTMLElement>('div').forEach((d) => d.classList.toggle('on', testPressed.has(d.dataset.code!)));
  const keys = settings.keys[bindMode];
  const n = keys.filter((k) => testPressed.has(k)).length;
  testMax = Math.max(testMax, n);
  const info = document.getElementById('keytest-info');
  if (info) info.innerHTML = `同时按住多个键，检查是否都能亮起。本次最多同时识别 <b>${testMax}</b> 个键。部分键盘存在按键冲突，可换键位规避。`;
}

function startCalibration() {
  if (calib) return;
  audio.unlock();
  const ctx = audio.ctx!;
  const interval = 0.5;
  const t0 = ctx.currentTime + 0.6;
  const clicks: number[] = [];
  for (let i = 0; i < 12; i++) {
    const t = t0 + i * interval;
    audio.click(t, i % 4 === 0);
    if (i >= 4) clicks.push(t);
  }
  const box = $('#calib-box');
  box.textContent = '预备…';
  const end = t0 + 12 * interval + 0.3;
  calib = { clicks, taps: [], end, timer: 0 };
  const tickUi = () => {
    if (!calib) return;
    const now = ctx.currentTime;
    if (now < t0 + 4 * interval) box.textContent = `预备 ${Math.min(4, Math.floor((now - t0) / interval) + 1)} …`;
    else if (now < end) box.textContent = `跟拍按键：已记录 ${calib.taps.length} / 8`;
    else return finishCalibration();
    calib.timer = requestAnimationFrame(tickUi);
  };
  tickUi();
}

function calibTap(e: KeyboardEvent) {
  if (!calib) return;
  audio.tick(performance.now());
  const t = audio.ctxAt(e.timeStamp);
  let best = Infinity;
  for (const c of calib.clicks) if (Math.abs(t - c) < Math.abs(best)) best = t - c;
  if (Math.abs(best) < 0.25) calib.taps.push(best);
}

function finishCalibration() {
  if (!calib) return;
  const taps = [...calib.taps].sort((a, b) => a - b);
  calib = null;
  if (taps.length < 4) {
    $('#calib-box').textContent = '有效按键太少，请重新校准。';
    return;
  }
  const median = taps[Math.floor(taps.length / 2)];
  settings.audioOffset = Math.max(-200, Math.min(200, Math.round(median * 1000)));
  persist();
  renderSettings();
  $('#calib-box').textContent = `校准完成：音频偏移设为 ${settings.audioOffset}ms（${taps.length} 次有效按键）`;
}

function captureBind(e: KeyboardEvent) {
  e.preventDefault();
  if (e.code === 'Escape') {
    waitingBind = null;
    renderSettings();
    return;
  }
  if (RESERVED.has(e.code)) return toast('该按键不能用作轨道按键');
  const keys = settings.keys[bindMode];
  const lane = waitingBind as number;
  const other = keys.indexOf(e.code);
  if (other >= 0 && other !== lane) keys[other] = keys[lane];
  keys[lane] = e.code;
  waitingBind = null;
  persist();
  renderSettings();
}

/* ---------------- 全局键盘 ---------------- */
window.addEventListener('keydown', (e) => {
  if (screen === 'game') {
    if (e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat) game && (game.paused ? resumeGame() : pauseGame());
      return;
    }
    if (game?.paused) {
      if (e.code === 'Enter') resumeGame();
      else if (e.code === 'KeyR') startGame();
      else if (e.code === 'KeyQ') quitGame();
      return;
    }
    input.keydown(e);
    return;
  }
  if (e.isComposing || e.key === 'Process') toast('检测到输入法正在输入，请切换到英文输入');
  if (screen === 'title') {
    if (!e.repeat) enterFromTitle();
    return;
  }
  if (screen === 'select') {
    if (e.code === 'ArrowUp') { e.preventDefault(); selectSong(songIdx - 1); }
    else if (e.code === 'ArrowDown') { e.preventDefault(); selectSong(songIdx + 1); }
    else if (e.code === 'ArrowLeft') setMode(MODES[(MODES.indexOf(mode) + 2) % 3]);
    else if (e.code === 'ArrowRight') setMode(MODES[(MODES.indexOf(mode) + 1) % 3]);
    else if (e.code === 'Digit4' || e.code === 'Digit5' || e.code === 'Digit6') setMode(Number(e.code.slice(5)) as Mode);
    else if (e.code === 'Enter') { e.preventDefault(); if (!e.repeat) startGame(); }
    else if (e.code === 'KeyS') openSettings();
    else if (e.code === 'Space') e.preventDefault();
    return;
  }
  if (screen === 'settings') {
    if (waitingBind !== null) return captureBind(e);
    if (calib && e.code !== 'Escape') {
      e.preventDefault();
      if (!e.repeat) calibTap(e);
      return;
    }
    if (e.code === 'Escape') {
      if (calib) { cancelAnimationFrame(calib.timer); calib = null; renderSettings(); return; }
      openSelect();
      return;
    }
    if (e.code === 'Space') e.preventDefault();
    testPressed.add(e.code);
    updateKeyTest();
    return;
  }
  if (screen === 'result') {
    if (e.code === 'KeyR' || e.code === 'Enter') { e.preventDefault(); if (!e.repeat) startGame(); }
    else if (e.code === 'Escape') openSelect();
  }
});

window.addEventListener('keyup', (e) => {
  if (screen === 'game') input.keyup(e);
  if (screen === 'settings') {
    testPressed.delete(e.code);
    updateKeyTest();
  }
});

$('#screen-title').addEventListener('click', () => enterFromTitle());
$('#btn-settings').onclick = () => openSettings();
$('#btn-settings-back').onclick = () => openSelect();

// 切换标签页或窗口失去焦点：自动暂停并清理按键状态
const onLoseFocus = () => {
  if (screen === 'game') pauseGame();
  testPressed.clear();
  updateKeyTest();
};
window.addEventListener('blur', onLoseFocus);
document.addEventListener('visibilitychange', () => document.hidden && onLoseFocus());
window.addEventListener('resize', () => game?.resize());
