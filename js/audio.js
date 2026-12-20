// All sound is made in code (no audio files), so the app works offline.

let ctx = null;
let out = null;
let noiseBuffer = null;

// Must first be called from a tap: browsers only start audio after a touch.
export function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
    out = ctx.createGain();
    out.gain.value = 0.9;
    out.connect(ctx.destination);
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state !== 'running') ctx.resume();
  return ctx;
}

export const now = () => ctx.currentTime;

// The audio-clock time of the sound leaving the speaker at screen-time `perf`.
// Taps are compared against this, so speaker delay does not count as "late".
export function heardAt(perf) {
  const stamp = ctx.getOutputTimestamp?.();
  if (stamp && stamp.contextTime > 0 && stamp.performanceTime > 0) {
    return stamp.contextTime + (perf - stamp.performanceTime) / 1000;
  }
  return ctx.currentTime - (ctx.outputLatency || 0);
}

function tone(t, { type = 'sine', from, to, dur, gain }) {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  amp.gain.setValueAtTime(gain, t);
  amp.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(amp).connect(out);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function hiss(t, { filter = 'highpass', freq, dur, gain }) {
  const src = ctx.createBufferSource();
  const band = ctx.createBiquadFilter();
  const amp = ctx.createGain();
  src.buffer = noiseBuffer;
  band.type = filter;
  band.frequency.value = freq;
  amp.gain.setValueAtTime(gain, t);
  amp.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(band).connect(amp).connect(out);
  src.start(t);
  src.stop(t + dur + 0.02);
}

const SOUNDS = {
  click: (t, v) => tone(t, { type: 'square', from: 1100, dur: 0.03, gain: 0.22 * v }),
  clickHi: (t, v) => tone(t, { type: 'square', from: 1650, dur: 0.04, gain: 0.3 * v }),
  block: (t, v) => tone(t, { type: 'triangle', from: 760, to: 700, dur: 0.09, gain: 0.8 * v }),
  kick: (t, v) => tone(t, { from: 150, to: 45, dur: 0.24, gain: 1.0 * v }),
  snare: (t, v) => {
    hiss(t, { freq: 1500, dur: 0.16, gain: 0.7 * v });
    tone(t, { type: 'triangle', from: 200, to: 160, dur: 0.09, gain: 0.5 * v });
  },
  hat: (t, v) => hiss(t, { freq: 7000, dur: 0.05, gain: 0.5 * v }),
  tomHi: (t, v) => tone(t, { from: 270, to: 170, dur: 0.26, gain: 0.85 * v }),
  tomMid: (t, v) => tone(t, { from: 200, to: 125, dur: 0.28, gain: 0.85 * v }),
  tomLo: (t, v) => tone(t, { from: 145, to: 90, dur: 0.3, gain: 0.9 * v }),
  crash: (t, v) => hiss(t, { freq: 4500, dur: 0.9, gain: 0.5 * v }),
  clap: (t, v) => {
    for (const d of [0, 0.012, 0.026]) hiss(t + d, { filter: 'bandpass', freq: 1300, dur: 0.09, gain: 0.6 * v });
  },
};

// when = audio-clock time; 0 or omitted plays right now.
export function play(sound, when = 0, volume = 1) {
  SOUNDS[sound](Math.max(when, ctx.currentTime), volume);
}

// Plays a list of {t, s, v} events on time. Only schedules a moment ahead,
// so stopping takes effect almost immediately. Returns a stop function.
export function schedule(events) {
  const queue = [...events].sort((a, b) => a.t - b.t);
  let i = 0;
  const pump = () => {
    const horizon = ctx.currentTime + 0.15;
    while (i < queue.length && queue[i].t < horizon) {
      play(queue[i].s, queue[i].t, queue[i].v ?? 1);
      i++;
    }
  };
  pump();
  const timer = setInterval(pump, 25);
  return () => clearInterval(timer);
}
