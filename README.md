# Pulse Keys · 节拍轨道

PC 浏览器键盘下落式音游。支持 4K / 5K / 6K，音符包含单点和长条，内置 3 首原创合成电子乐、9 张谱面。

## 快速开始

需要 Node.js 18 或更高版本。

```bash
npm install
npm run dev        # 开发模式，浏览器打开终端里显示的地址
npm run build      # 构建静态网页到 dist/
npm run preview    # 本地预览构建结果
npm test           # 运行判定、输入和谱面数据测试
```

`dist/` 里已经附带一份构建好的版本，只玩游戏不需要 `npm install`：Windows 下双击 `start.bat`，或在项目目录运行 `node serve.mjs`，浏览器会自动打开 http://localhost:4173 。浏览器不允许 `file://` 直接加载模块和音频，所以不能直接双击 `dist/index.html`。

建议使用 Chrome 或 Edge，切换到英文输入法，戴耳机游玩。

## 操作

| 模式 | 默认键位（从左到右） |
|---|---|
| 4K | D F J K |
| 5K | D F Space J K（中间轨道加宽、粉色） |
| 6K | S D F J K L |

- 选曲：↑↓ 选曲，←→ 或 4 / 5 / 6 切换模式，Enter 开始，S 打开设置
- 游戏中：Esc 暂停；暂停菜单里 Enter 继续、R 重新开始、Q 返回选曲
- 结算：R 或 Enter 重试，Esc 返回选曲
- 切换标签页或窗口失去焦点会自动暂停

## 判定与计分

| 判定 | 误差 | 权重 |
|---|---:|---:|
| Perfect | ≤ 45ms | 100% |
| Great | ≤ 90ms | 70% |
| Good | ≤ 135ms | 30% |
| Miss | 漏击，或提前 135～180ms 按下 | 0% |

- 提前超过 180ms 的按键视为空按，不扣分，不消耗音符。
- 同一轨道只判定最早一个未判定的音符。
- 长条分条头、条尾两次判定。按住到条尾或在条尾前 90ms 内松开，条尾记 Perfect；更早松开则中断，条尾记 Miss，不能接回。条头漏击时条尾一起记 Miss。
- 暂停恢复时有 3 秒倒计时；正在按住的长条在倒计时结束前重新按住即可继续。
- 总分按判定单位归一化到 1,000,000，准确率使用相同权重。
- 评级：S ≥ 95%，A ≥ 90%，B ≥ 80%，C ≥ 70%，其余 D。无 Miss 为 FC，全 Perfect 为 AP。

所有判定窗口集中在 `src/core/judge.ts` 的 `WINDOWS`，可统一调整。

## 设置

键位（可自定义，自动保存，冲突时自动交换）、多键测试、下落速度、音乐与打击音效音量、音频偏移（含节拍器校准）、画面偏移、特效强度（降低模式关闭粒子与动画）。设置和每张谱面的最佳成绩保存在浏览器 `localStorage`。

## 项目结构

```
src/
  main.ts            界面流程：标题、选曲、设置、游玩、结算
  style.css
  types.ts           数据类型
  core/
    audio.ts         音频播放与歌曲时钟（统一时间基准）
    synth.ts         由乐谱数据合成音乐（Web Audio）
    judge.ts         判定、连击、计分（纯逻辑，有单元测试）
    input.ts         键盘输入队列与按住状态
    render.ts        Canvas 2D 绘制轨道、音符、特效与 HUD
    game.ts          一局游戏的主循环
    content.ts       自动收集曲目与谱面数据
    storage.ts       设置与成绩的本地存储
    keys.ts          按键名称
  data/
    songs/*.json     曲目信息与乐谱
    charts/*.json    谱面
public/audio/*.ogg   预渲染的音乐
scripts/
  compose.mjs        生成乐谱与谱面
  render-audio.mjs   把乐谱离线渲染为 OGG
tests/               Vitest 测试
```

### 时间同步

音乐时间是唯一时钟：`AudioEngine` 用 `AudioContext.getOutputTimestamp()` 把 `performance.now()` 换算为正在播放的音频时间，并做平滑处理；音符位置、判定和进度都读这个时钟，不按帧数累加。按键时间取 `KeyboardEvent.timeStamp`，所以低帧率下判定也不会偏慢。下落速度只影响画面。

## 添加歌曲和谱面

1. 把音频放到 `public/audio/`。
2. 在 `src/data/songs/` 新建曲目 JSON：

```json
{
  "id": "my-song", "title": "My Song", "subtitle": "副标题", "artist": "作者", "tag": "自定义",
  "bpm": 140, "offset": 0, "duration": 95.5, "previewStart": 30, "order": 10,
  "audio": { "type": "file", "url": "audio/my-song.ogg" }
}
```

3. 在 `src/data/charts/` 为每种模式新建谱面，文件名如 `my-song.4k.json`：

```json
{
  "songId": "my-song", "mode": 4, "difficulty": "HARD", "level": 7, "version": 1, "offset": 0,
  "noteCount": 2, "units": 3,
  "notes": [
    { "lane": 0, "time": 1000 },
    { "lane": 2, "time": 1500, "end": 2400 }
  ]
}
```

时间单位为毫秒；有 `end` 的是长条。`offset` 用于整体微调音符与音乐的对齐。无需修改游戏代码，重新构建即可出现在选曲列表。

### 重新生成内置内容

```bash
npm run compose        # 重新生成乐谱与谱面（scripts/compose.mjs 里可改旋律、难度参数）
npm run render-audio   # 把乐谱渲染为 OGG（需要 playwright 与 ffmpeg，加 --force 覆盖已有文件）
```

内置音乐与谱面均为程序生成的原创内容。
