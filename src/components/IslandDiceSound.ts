// Frequency (Hz), amplitude and decay time (ms) of each inharmonic mode.
// Short, bright edge contacts give way to the lower thud of the felt tabletop.
const modes = [
  [[374, .2, 6], [699, .21, 6], [1345, .27, 5], [2381, .35, 8], [3630, .3, 5],
    [4825, .26, 4], [6470, .23, 4], [8370, .16, 3]],
  [[303, .22, 6], [581, .22, 7], [1161, .3, 6], [2135, .32, 7], [2960, .28, 5],
    [4193, .36, 6], [5630, .26, 5], [7517, .18, 3]],
  [[173, .44, 14], [317, .30, 10], [736, .25, 7], [1601, .26, 5],
    [2541, .27, 6], [3993, .20, 4], [5148, .15, 3]],
];

function contact(ctx: AudioContext, index: number) {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.ceil(rate * .12), rate);
  const samples = buffer.getChannelData(0);
  for (const [frequency, strength, decay] of modes[index]) {
    if (frequency > rate * .44) continue;
    const step = 2 * Math.PI * frequency / rate;
    const damping = Math.exp(-1000 / (rate * decay));
    let amplitude = strength;
    for (let i = 0; i < samples.length && amplitude > .0001; i++) {
      samples[i] += amplitude * Math.sin(step * i);
      amplitude *= damping;
    }
  }

  // Filtered noise for the first few milliseconds of hard surface contact.
  let peak = 0, noise = 0;
  const grit = index === 2 ? .42 : 1.1;
  for (let i = 0; i < samples.length; i++) {
    const ms = i * 1000 / rate;
    noise = .45 * noise + .55 * (2 * Math.random() - 1);
    samples[i] = (samples[i] + grit * noise * Math.exp(-ms / 2.8)) * Math.min(1, ms / .12);
    peak = Math.max(peak, Math.abs(samples[i]));
  }
  for (let i = 0; i < samples.length; i++) samples[i] /= peak;
  return buffer;
}

export function createDiceSound() {
  let context: AudioContext | undefined;
  let buffers: AudioBuffer[] = [];
  let muted = false;
  let disposed = false;
  let lastHit = -Infinity;
  let pending: { index: number; volume: number; until: number } | undefined;
  const voices = new Map<AudioBufferSourceNode, GainNode>();

  function unlock() {
    if (disposed || typeof AudioContext === "undefined") return;
    muted = false;
    try {
      if (!context) {
        context = new AudioContext({ latencyHint: "interactive" });
        // WebKit can still be resuming during the first tap. Never queue old throws.
        context.onstatechange = () => {
          if (context?.state !== "running" || !pending) return;
          if (performance.now() < pending.until) hit(pending.index, pending.volume);
          pending = undefined;
        };
      }
      if (context.state !== "running") void context.resume().catch(() => {});
    } catch { /* Audio can be disabled at the browser level. */ }
  }

  function tap(ctx: AudioContext, index: number, volume: number, pan: number, at: number) {
    const source = ctx.createBufferSource();
    const level = ctx.createGain();
    const position = ctx.createStereoPanner();
    source.buffer = buffers[index] ??= contact(ctx, index);
    source.playbackRate.value = .89 + Math.random() * .20;
    level.gain.value = volume;
    position.pan.value = pan;
    source.connect(level).connect(position).connect(ctx.destination);
    voices.set(source, level);
    source.onended = () => {
      voices.delete(source);
      source.disconnect();
      level.disconnect();
      position.disconnect();
    };
    source.start(at);
  }

  function hit(index: number, volume = 1) {
    const ctx = context;
    if (!ctx || muted || disposed || !modes[index] || !(volume > 0)) return;
    if (ctx.state !== "running") {
      pending = { index, volume, until: performance.now() + 140 };
      return;
    }
    pending = undefined;
    const now = ctx.currentTime;
    // Avoid a burst of overlapping sounds after a slow frame.
    if (now - lastHit < .026) return;
    lastHit = now;
    const force = Math.min(1, volume);
    const pan = (index === 0 ? -.32 : index === 1 ? .32 : 0) + (Math.random() - .5) * .28;
    tap(ctx, index, force * (index === 2 ? .46 : .59), pan, now);
    // A glancing corner often touches the second die a few milliseconds later.
    if (index !== 2 && Math.random() < .38 + force * .6) {
      tap(ctx, 1 - index, force * (.12 + Math.random() * .13), -pan, now + .009 + Math.random() * .013);
    }
  }

  function mute() {
    muted = true;
    pending = undefined;
    lastHit = -Infinity;
    if (!context) return;
    const now = context.currentTime;
    for (const [source, level] of voices) {
      level.gain.setTargetAtTime(0, now, .001);
      source.stop(now + .006);
    }
  }

  function dispose() {
    disposed = true;
    mute();
    voices.clear();
    if (context) {
      context.onstatechange = null;
      if (context.state !== "closed") void context.close().catch(() => {});
      context = undefined;
    }
    buffers = [];
  }
  return { unlock, hit, mute, dispose };
}
