// Sound effects made with the Web Audio API: no audio files needed.

export type Sfx =
  | "plant" | "harvest" | "sell" | "steal" | "catch" | "bark" | "chime" | "trap" | "dawn" | "night" | "buy" | "level"
  | "wither" | "exorcise";

let ac: AudioContext | null = null;
let master: GainNode | null = null;
let muted = loadMuted();

function loadMuted(): boolean {
  try { return localStorage.getItem("nf-muted") === "1"; } catch { return false; }
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(m: boolean): void {
  muted = m;
  try { localStorage.setItem("nf-muted", m ? "1" : "0"); } catch { /* private mode */ }
  if (master) master.gain.value = m ? 0 : 0.5;
}

/** The audio context and master volume, once unlocked (the music uses them too). */
export function audio(): { ac: AudioContext; master: GainNode } | null {
  return ac && master ? { ac, master } : null;
}

/** Browsers only allow audio after a user gesture: call this from one. */
export function unlockAudio(): void {
  if (!ac) {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    ac = new Ctx();
    master = ac.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ac.destination);
  }
  if (ac.state === "suspended") void ac.resume();
}

function tone(freq: number, start: number, dur: number, type: OscillatorType, vol: number, slideTo?: number): void {
  if (!ac || !master) return;
  const t = ac.currentTime + start;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(start: number, dur: number, vol: number, freq: number): void {
  if (!ac || !master) return;
  const t = ac.currentTime + start;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const f = ac.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  const g = ac.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start(t);
}

/** Plays a sound effect. `vol` scales it, e.g. by distance from the listener. */
export function play(sfx: Sfx, vol = 1): void {
  if (!ac || muted || vol <= 0) return;
  const v = (x: number) => x * vol;
  switch (sfx) {
    case "plant":
      tone(200, 0, 0.12, "sine", v(0.5), 320);
      noise(0, 0.06, v(0.25), 900);
      break;
    case "harvest":
      tone(523, 0, 0.12, "triangle", v(0.45));
      tone(784, 0.07, 0.18, "triangle", v(0.45));
      break;
    case "buy":
      tone(660, 0, 0.08, "square", v(0.15));
      tone(880, 0.06, 0.1, "square", v(0.15));
      break;
    case "sell":
      tone(988, 0, 0.09, "square", v(0.2));
      tone(1319, 0.08, 0.35, "square", v(0.2));
      noise(0.08, 0.15, v(0.12), 6000);
      break;
    case "steal":
      tone(440, 0, 0.1, "sawtooth", v(0.18), 330);
      tone(330, 0.1, 0.16, "sawtooth", v(0.18), 220);
      break;
    case "catch":
      tone(880, 0, 0.12, "square", v(0.22));
      tone(660, 0.13, 0.12, "square", v(0.22));
      tone(880, 0.26, 0.2, "square", v(0.22));
      break;
    case "bark":
      for (const s of [0, 0.22]) {
        noise(s, 0.08, v(0.5), 700);
        tone(320, s, 0.1, "square", v(0.22), 170);
      }
      break;
    case "chime":
      tone(1568, 0, 0.9, "sine", v(0.3));
      tone(2093, 0.12, 0.9, "sine", v(0.22));
      tone(2637, 0.24, 0.8, "sine", v(0.15));
      break;
    case "trap":
      noise(0, 0.12, v(0.7), 2500);
      tone(120, 0, 0.25, "square", v(0.3), 60);
      break;
    case "dawn":
      [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.14, 0.4, "triangle", v(0.3)));
      break;
    case "level":
      [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.08, 0.3, "square", v(0.14)));
      tone(1568, 0.42, 0.6, "triangle", v(0.25));
      break;
    case "wither":
      // a ghostly downward wail
      tone(620, 0, 0.7, "sine", v(0.28), 180);
      tone(640, 0.05, 0.65, "sine", v(0.18), 200);
      noise(0, 0.4, v(0.12), 400);
      break;
    case "exorcise":
      [784, 988, 1175, 1568].forEach((f, i) => tone(f, i * 0.07, 0.35, "triangle", v(0.25)));
      noise(0, 0.5, v(0.15), 5000);
      break;
    case "night":
      tone(196, 0, 0.8, "sine", v(0.35), 147);
      tone(233, 0.05, 0.8, "sine", v(0.2), 175);
      break;
  }
}
