// Six eighth notes to a bar. The bass note is followed by three open strings.
const voicings = {
  D:  [38, 57, 62, 66], A_Cs: [37, 57, 61, 64], Bm: [35, 54, 59, 62],
  G:  [43, 55, 59, 62], D_Fs: [42, 57, 62, 66], Em: [40, 55, 59, 64],
  A:  [45, 57, 61, 64], Fs:   [42, 54, 58, 61],
};
type Bar = [keyof typeof voicings, ...number[]];

// The two phrases answer each other, with a quieter eight-bar instrumental break.
// Zeros extend a note. An empty bar leaves space for the accompaniment.
const score: Bar[] = [
  ["D", 66, 0, 69, 74, 0, 73], ["A_Cs", 71, 69, 0, 64],
  ["Bm", 66, 0, 69, 71, 0, 74], ["G", 71, 0, 69, 67],
  ["D_Fs", 66, 0, 62, 69, 0, 66], ["Em", 64, 0, 66, 67, 0, 71],
  ["A", 69, 0, 64, 61, 0, 64], ["D", 62],
  ["G", 71, 0, 74, 79, 0, 78], ["A", 76, 0, 73, 69],
  ["Fs", 70, 0, 73, 78, 0, 76], ["Bm", 74, 0, 73, 71],
  ["Em", 67, 0, 71, 76, 0, 74], ["G", 71, 0, 69, 67, 0, 66],
  ["A", 64, 0, 69, 73, 0, 76], ["D", 74],
  ["Bm"], ["D_Fs", 69, 0, 66, 64], ["G"], ["D", 66, 0, 64, 62],
  ["Em"], ["G", 67, 0, 71, 69], ["A"], ["A", 61, 0, 64, 69],
];
const beat = 60 / (66 * 3);
const barDuration = 6 * beat;
const frequency = (note: number) => 440 * 2 ** ((note - 69) / 12);

function noise(ctx: AudioContext, seconds: number, decay: number) {
  const buffer = ctx.createBuffer(2, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  for (let side = 0; side < 2; side++) {
    const data = buffer.getChannelData(side);
    for (let i = 0; i < data.length; i++) {
      data[i] = (2 * Math.random() - 1) * (1 - i / data.length) ** decay;
    }
  }
  return buffer;
}

// Independent swells of low surf and brighter, shorter foam wash.
function shoreline(ctx: AudioContext, output: AudioNode) {
  const water = noise(ctx, 4, 0);
  function waves(hz: number, period: number, volume: number, offset: number) {
    const surf = ctx.createBufferSource();
    surf.buffer = water;
    surf.loop = true;
    const color = ctx.createBiquadFilter();
    color.type = "bandpass";
    color.frequency.value = hz;
    color.Q.value = .8;
    const level = ctx.createGain();
    level.gain.value = volume;
    const tide = ctx.createOscillator();
    tide.frequency.value = 1 / period;
    const depth = ctx.createGain();
    depth.gain.value = volume * .72;
    tide.connect(depth).connect(level.gain);
    surf.connect(color).connect(level).connect(output);
    surf.start(0, offset);
    tide.start();
  }
  waves(350, 9.6, .12, 0);
  waves(1750, 7.3, .031, 1.4);
  waves(4200, 12.5, .011, 2.7);
}

export function createHarborScore() {
  const ctx = new AudioContext();
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  shoreline(ctx, master);

  // Only the instruments pass through the short stereo reverb.
  const room = ctx.createConvolver();
  room.buffer = noise(ctx, 1.6, 3);
  const reflections = ctx.createGain();
  reflections.gain.value = .25;
  room.connect(reflections).connect(master);
  function channel(pan: number) {
    const source = ctx.createStereoPanner();
    source.pan.value = pan;
    source.connect(room);
    source.connect(master);
    return source;
  }
  const guitar = channel(-.22);
  const melody = channel(.16);
  const buoy = channel(.55);
  const strings = ctx.createPeriodicWave([0, 0, 0, 0, 0, 0], [0, 1, .36, .17, .08, .035]);
  const whistle = ctx.createPeriodicWave([0, 0, 0, 0, 0], [0, 1, .1, .09, .024]);
  const vibrato = ctx.createOscillator();
  const depth = ctx.createGain();
  vibrato.frequency.value = 4.9;
  depth.gain.value = 6;
  vibrato.connect(depth);
  vibrato.start();

  function note(output: AudioNode, at: number, hz: number, volume: number, duration: number, wave?: PeriodicWave) {
    const tone = ctx.createOscillator();
    const envelope = ctx.createGain();
    if (wave) tone.setPeriodicWave(wave);
    tone.frequency.value = hz;
    const held = wave === whistle;
    const gain = envelope.gain;
    gain.setValueAtTime(0, at);
    gain.linearRampToValueAtTime(volume, at + (held ? .072 : .008));
    if (held) {
      depth.connect(tone.detune);
      tone.detune.setValueAtTime(-24, at);
      tone.detune.linearRampToValueAtTime(0, at + .09);
      tone.detune.setValueAtTime(0, at + duration - .13);
      tone.detune.linearRampToValueAtTime(-16, at + duration);
      gain.linearRampToValueAtTime(volume * .72, at + duration - .1);
    }
    gain.exponentialRampToValueAtTime(.0001, at + duration);
    tone.connect(envelope).connect(output);
    tone.start(at);
    tone.stop(at + duration);
    tone.onended = () => {
      if (held) depth.disconnect(tone.detune);
      tone.disconnect();
      envelope.disconnect();
    };
  }

  function playBar(index: number, at: number) {
    const [chord, ...line] = score[index % score.length];
    const notes = voicings[chord];
    const answer = index % (2 * score.length) >= score.length;
    const interlude = index % score.length >= 16;
    const pattern = answer ? [0, 2, 3, 1, 3, 2] : [0, 1, 2, 3, 2, 1];
    const accents = [.145, .06, .069, .095, .066, .053];
    pattern.forEach((string, pulse) => {
      if (interlude && (pulse === 1 || pulse === 5)) return;
      const pick = at + pulse * beat + (pulse % 3 === 1 ? .014 : 0);
      const hz = frequency(notes[string]);
      note(guitar, pick, hz, accents[pulse], string === 0 ? 2.6 : 1.55, strings);
      // Pick attack rings higher and dies away faster than the body of the string.
      note(guitar, pick, hz * 3.004, accents[pulse] * .22, .29);
    });
    line.forEach((pitch, pulse) => {
      if (!pitch) return;
      const next = line.findIndex((n, i) => i > pulse && n > 0);
      const length = (next < 0 ? 6 - pulse : next - pulse) * beat;
      const flute = !interlude && (index % score.length < 8) === answer;
      const start = at + pulse * beat + .018;
      if (flute) note(melody, start, frequency(pitch), .06, length, whistle);
      else {
        note(melody, start, frequency(pitch), .119, 1.9, strings);
        note(melody, start, frequency(pitch) * 2.005, .026, .56);
      }
    });
    if (index % score.length === 16) {
      // A lightly inharmonic bronze bell sounds across the break.
      note(buoy, at + .15, 587, .042, 4);
      note(buoy, at + .15, 1183, .019, 2.3);
      note(buoy, at + .15, 1587, .008, 1.4);
    }
  }

  let nextBar = ctx.currentTime + .08;
  let index = 0;
  let timer: number | undefined;
  let suspendTimer: number | undefined;
  function schedule() {
    const now = ctx.currentTime;
    if (nextBar < now) nextBar = now + .04;
    if (nextBar < now + .8) {
      playBar(index++, nextBar);
      nextBar += barDuration;
    }
  }
  return {
    playing: () => ctx.state === "running" && timer !== undefined,
    play() {
      window.clearTimeout(suspendTimer);
      if (timer === undefined) {
        master.gain.setTargetAtTime(.72, ctx.currentTime, .05);
        schedule();
        timer = window.setInterval(schedule, 300);
      }
      return ctx.resume();
    },
    pause() {
      window.clearInterval(timer);
      window.clearTimeout(suspendTimer);
      timer = undefined;
      master.gain.setTargetAtTime(0, ctx.currentTime, .008);
      // Fade before suspending. Audio time stops, preserving the exact bar position.
      suspendTimer = window.setTimeout(() => void ctx.suspend().catch(() => {}), 50);
    },
    dispose() {
      window.clearInterval(timer);
      window.clearTimeout(suspendTimer);
      void ctx.close().catch(() => {});
    },
  };
}
