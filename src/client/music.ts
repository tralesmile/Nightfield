// Background music, composed on the fly with the Web Audio API (no audio files).
// Day: a bright, bouncy tune over C-Am-F-G. Night: slow minor pads with sparse bells.
// It plays through the same master volume as the sound effects, so the mute button mutes it too.

import { audio } from "./sound.js";

type Mood = "day" | "night" | "none";

const MIDI = (n: number) => 440 * 2 ** ((n - 69) / 12);
// chords as MIDI note lists (root first)
const DAY_CHORDS = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]]; // C Am F G
const NIGHT_CHORDS = [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]]; // Am F Dm E
const DAY_SCALE = [0, 2, 4, 7, 9]; // major pentatonic over C
const NIGHT_SCALE = [0, 3, 5, 7, 10]; // minor pentatonic over A

let mood: Mood = "none";
let bus: GainNode | null = null;
let timer = 0;
let nextBeat = 0; // audio time of the next eighth note
let step = 0; // eighth notes since the mood started
let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function voice(freq: number, t: number, dur: number, type: OscillatorType, vol: number, attack = 0.01, release = 0.2): void {
  const a = audio();
  if (!a || !bus) return;
  const o = a.ac.createOscillator();
  const g = a.ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.setValueAtTime(vol, t + Math.max(attack, dur - release));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + release);
  o.connect(g).connect(bus);
  o.start(t);
  o.stop(t + dur + release + 0.05);
}

function tick(t: number): void {
  const a = audio();
  if (!a || !bus) return;
  if (mood === "day") {
    const beat = 60 / 112 / 2; // eighth note at 112 bpm
    const bar = Math.floor(step / 8) % 4;
    const chord = DAY_CHORDS[bar];
    const e = step % 8;
    if (e === 0 || e === 4) voice(MIDI(chord[0] - 24), t, beat * 1.6, "triangle", 0.16, 0.005, 0.08);
    if (e === 2 || e === 6) for (const n of chord) voice(MIDI(n), t, beat * 0.5, "square", 0.018, 0.005, 0.05);
    // melody: a seeded walk on the pentatonic scale, with rests, repeating every 4 bars
    if (step % 32 === 0) seed = 1 + (Math.floor(step / 32) % 3) * 7919;
    const r = rnd();
    if (r < 0.62) {
      const deg = DAY_SCALE[Math.floor(rnd() * 5)];
      const oct = rnd() < 0.3 ? 84 : 72;
      voice(MIDI(oct + deg), t, beat * (r < 0.15 ? 1.8 : 0.8), "triangle", 0.07, 0.005, 0.12);
    }
    // a soft shaker on the off-beats
    if (e % 2 === 1) {
      const len = Math.floor(a.ac.sampleRate * 0.04);
      const buf = a.ac.createBuffer(1, len, a.ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = a.ac.createBufferSource();
      const hp = a.ac.createBiquadFilter();
      const g = a.ac.createGain();
      hp.type = "highpass"; hp.frequency.value = 6000; g.gain.value = 0.05;
      src.buffer = buf;
      src.connect(hp).connect(g).connect(bus);
      src.start(t);
    }
    return;
  }
  if (mood === "night") {
    const beat = 60 / 66 / 2;
    const bar = Math.floor(step / 8) % 4;
    const chord = NIGHT_CHORDS[bar];
    if (step % 8 === 0) {
      for (const n of chord) voice(MIDI(n - 12), t, beat * 7.5, "sine", 0.05, 1.2, 1.5);
      voice(MIDI(chord[0] - 24), t, beat * 7.5, "triangle", 0.07, 0.8, 1.2);
    }
    if (step % 2 === 0 && rnd() < 0.35) {
      const deg = NIGHT_SCALE[Math.floor(rnd() * 5)];
      voice(MIDI(81 + deg), t, 0.05, "sine", 0.05, 0.005, 1.6);
      voice(MIDI(93 + deg), t, 0.05, "sine", 0.012, 0.005, 1.2);
    }
  }
}

function beatLen(): number {
  return mood === "day" ? 60 / 112 / 2 : 60 / 66 / 2;
}

function schedule(): void {
  const a = audio();
  if (!a || mood === "none") return;
  if (nextBeat < a.ac.currentTime) nextBeat = a.ac.currentTime + 0.05;
  while (nextBeat < a.ac.currentTime + 0.4) {
    tick(nextBeat);
    nextBeat += beatLen();
    step++;
  }
}

/** Switches the music to the given phase's mood, fading the old one out. */
export function setMusic(phase: string): void {
  const next: Mood = phase === "day" ? "day" : phase === "night" ? "night" : "none";
  if (next === mood) return;
  const a = audio();
  if (!a) return;
  if (bus) {
    const old = bus;
    old.gain.setTargetAtTime(0.0001, a.ac.currentTime, 0.6);
    window.setTimeout(() => old.disconnect(), 4000);
  }
  mood = next;
  step = 0;
  bus = a.ac.createGain();
  bus.gain.setValueAtTime(0.0001, a.ac.currentTime);
  bus.gain.setTargetAtTime(next === "night" ? 0.55 : 0.45, a.ac.currentTime + 0.3, 1.2);
  bus.connect(a.master);
  nextBeat = a.ac.currentTime + 0.4;
  if (!timer) timer = window.setInterval(schedule, 100);
}
