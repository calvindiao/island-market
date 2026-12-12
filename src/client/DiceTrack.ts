import type { ShakeFrame } from "../shared/protocol";

// Keep the stream off React's render path. Sender timestamps are monotonic
// but have a different origin on every device. Buffer just over one frame.
export class DiceTrack {
  private frames: ShakeFrame[] = [];
  private offset = Infinity;
  private cursor = -Infinity;

  push(frame: ShakeFrame, now: number) {
    if (frame.t <= (this.frames.at(-1)?.t ?? -1)) return;
    const delay = now - frame.t;
    this.offset = Math.min(delay, this.offset + 1);
    this.frames.push(frame);
    if (this.frames.length > 8) this.frames.shift();
  }

  sample(now: number) {
    this.cursor = Math.max(this.cursor, now - this.offset - 65);
    while (this.frames.length > 1 && this.frames[1].t <= this.cursor) this.frames.shift();
    const [a, b = a] = this.frames;
    if (!a) return;
    const mix = a === b ? 0 : Math.max(0, (this.cursor - a.t) / (b.t - a.t));
    return { a, b, mix };
  }

  // Include the very last flick, which can fall between two network frames.
  finish(release: ShakeFrame, now: number) {
    this.push(release, now);
    return Math.max(now, Math.min(now + 65, release.t + this.offset + 65));
  }
}
