// 把乐谱数据离线合成为 OGG 音频文件（public/audio），并把曲目的音频位置指向该文件。
// 需要：npm i -D playwright && npx playwright install chromium，以及系统中的 ffmpeg。
// 用法：npm run render-audio
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const songsDir = resolve(root, 'src/data/songs');
const outDir = resolve(root, 'public/audio');
mkdirSync(outDir, { recursive: true });

const server = await createServer({ root, server: { port: 5199 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto('http://localhost:5199/scripts/render.html');
await page.waitForFunction(() => 'renderToWav' in window);

for (const f of readdirSync(songsDir).filter((x) => x.endsWith('.json'))) {
  const path = resolve(songsDir, f);
  const song = JSON.parse(readFileSync(path, 'utf8'));
  if (!song.events?.length) continue;
  if (!process.argv.includes('--force') && song.audio?.type === 'file' && existsSync(resolve(root, 'public', song.audio.url))) continue;
  const t = Date.now();
  const b64 = await page.evaluate((id) => window.renderToWav(id), song.id);
  const wav = resolve(outDir, `${song.id}.wav`);
  writeFileSync(wav, Buffer.from(b64, 'base64'));
  const ogg = resolve(outDir, `${song.id}.ogg`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-c:a', 'libvorbis', '-q:a', '6', ogg]);
  execFileSync('rm', [wav]);
  song.audio = { type: 'file', url: `audio/${song.id}.ogg` };
  writeFileSync(path, JSON.stringify(song));
  console.log(`${song.id} → public/audio/${song.id}.ogg (${((Date.now() - t) / 1000).toFixed(1)}s)`);
}
await browser.close();
await server.close();
