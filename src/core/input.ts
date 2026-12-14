export interface LaneInput {
  type: 'down' | 'up';
  lane: number;
  /** event.timeStamp（performance.now 时间域） */
  ts: number;
}

/**
 * 游戏内键盘输入：维护每条轨道的按住状态，忽略系统重复事件，
 * 把按下/松开事件连同原始时间戳排队，交给游戏循环按顺序判定。
 */
export class LaneInputManager {
  private map = new Map<string, number>();
  pressed: boolean[] = [];
  queue: LaneInput[] = [];
  enabled = false;
  onImeDetected?: () => void;

  setKeys(codes: string[]) {
    this.map.clear();
    codes.forEach((c, i) => this.map.set(c, i));
    this.pressed = codes.map(() => false);
    this.queue = [];
  }

  /** 返回 true 表示事件已作为轨道输入处理 */
  keydown(e: KeyboardEvent): boolean {
    if (e.isComposing || e.key === 'Process') this.onImeDetected?.();
    const lane = this.map.get(e.code);
    if (lane === undefined) return false;
    e.preventDefault();
    if (!this.enabled || e.repeat || this.pressed[lane]) return true;
    this.pressed[lane] = true;
    this.queue.push({ type: 'down', lane, ts: e.timeStamp });
    return true;
  }

  keyup(e: KeyboardEvent): boolean {
    const lane = this.map.get(e.code);
    if (lane === undefined) return false;
    e.preventDefault();
    if (!this.pressed[lane]) return true;
    this.pressed[lane] = false;
    if (this.enabled) this.queue.push({ type: 'up', lane, ts: e.timeStamp });
    return true;
  }

  /** 失去焦点/暂停时清空按键状态 */
  clear() {
    this.pressed = this.pressed.map(() => false);
    this.queue = [];
  }

  drain(): LaneInput[] {
    const q = this.queue;
    this.queue = [];
    return q.sort((a, b) => a.ts - b.ts);
  }
}
