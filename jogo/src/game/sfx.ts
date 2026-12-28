// Efeitos sonoros sintetizados com WebAudio (sem arquivos de áudio).
import type { SoundName } from "./engine";

let ctx: AudioContext | null = null;
let muted = false;

export function setMuted(m: boolean) {
  muted = m;
}
export function isMuted() {
  return muted;
}

function ensureCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
  const ac = ensureCtx();
  if (!ac || muted) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(dur: number, vol: number, filterFreq: number, delay = 0) {
  const ac = ensureCtx();
  if (!ac || muted) return;
  const t0 = ac.currentTime + delay;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = filterFreq;
  const gain = ac.createGain();
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(gain).connect(ac.destination);
  src.start(t0);
}

export function playSound(name: SoundName) {
  if (muted) return;
  switch (name) {
    case "swing":
      noise(0.14, 0.1, 2400);
      break;
    case "hit":
      noise(0.1, 0.16, 700);
      tone(140, 0.1, "triangle", 0.12, 70);
      break;
    case "crit":
      noise(0.16, 0.2, 3200);
      tone(880, 0.16, "square", 0.06, 440);
      break;
    case "dash":
      noise(0.2, 0.1, 1200);
      break;
    case "special":
      tone(220, 0.45, "sawtooth", 0.1, 660);
      noise(0.4, 0.12, 1800);
      break;
    case "hurt":
      tone(180, 0.2, "sawtooth", 0.14, 90);
      break;
    case "die":
      tone(320, 0.5, "triangle", 0.14, 60);
      noise(0.35, 0.1, 500);
      break;
    case "coin":
      tone(1320, 0.09, "square", 0.05);
      tone(1760, 0.14, "square", 0.05, undefined, 0.06);
      break;
    case "potion":
      tone(520, 0.25, "sine", 0.12, 880);
      break;
    case "levelup":
      [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.32, "triangle", 0.12, undefined, i * 0.1));
      break;
    case "chest":
      tone(392, 0.2, "triangle", 0.12);
      tone(587, 0.3, "triangle", 0.12, undefined, 0.12);
      noise(0.15, 0.06, 900);
      break;
    case "key":
      tone(1046, 0.2, "sine", 0.12);
      tone(1568, 0.35, "sine", 0.1, undefined, 0.12);
      break;
    case "gate":
      tone(70, 0.9, "sawtooth", 0.16, 45);
      noise(0.8, 0.1, 300);
      break;
    case "boss":
      tone(98, 1.1, "sawtooth", 0.18, 65);
      tone(147, 1.1, "sawtooth", 0.12, 98, 0.08);
      break;
    case "bolt":
      noise(0.12, 0.07, 3000);
      break;
    case "heavy":
      noise(0.22, 0.14, 520);
      tone(96, 0.28, "triangle", 0.16, 48);
      break;
    case "dagger":
      noise(0.08, 0.09, 4200);
      tone(1560, 0.08, "sine", 0.05, 980);
      break;
    case "staff":
      tone(740, 0.24, "sine", 0.1, 1320);
      tone(1108, 0.3, "triangle", 0.06, 1760, 0.05);
      noise(0.18, 0.05, 2600);
      break;
    case "spear":
      noise(0.13, 0.1, 3100);
      tone(520, 0.12, "triangle", 0.06, 260);
      break;
    case "scythe":
      noise(0.26, 0.12, 1500);
      tone(330, 0.3, "sawtooth", 0.05, 165);
      break;
    case "slam":
      tone(60, 0.4, "sine", 0.28, 32);
      noise(0.3, 0.16, 240);
      break;
  }
}
