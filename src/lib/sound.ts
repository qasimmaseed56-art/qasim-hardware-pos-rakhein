// Short tones for the counter, made by the browser itself (no sound files). Remembered on each device: on until turned off.
const KEY = "qh_sound";
const EVENT = "qh-sound";

export const soundOn = () => { try { return localStorage.getItem(KEY) !== "0"; } catch { return true; } };
export function setSoundOn(on: boolean) {
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* not remembered */ }
  window.dispatchEvent(new Event(EVENT));
}
export function subscribeSound(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

type Tone = [hz: number, start: number, seconds: number];
const SOUNDS = {
  key: { type: "sine", volume: 0.05, tones: [[660, 0, 0.04]] },
  add: { type: "sine", volume: 0.12, tones: [[1320, 0, 0.07]] },                                   // like a scanner
  error: { type: "square", volume: 0.05, tones: [[220, 0, 0.14], [180, 0.17, 0.2]] },
  done: { type: "sine", volume: 0.13, tones: [[784, 0, 0.1], [988, 0.1, 0.1], [1319, 0.2, 0.22]] },
} satisfies Record<string, { type: OscillatorType; volume: number; tones: Tone[] }>;

let ctx: AudioContext | null = null;

export function playSound(name: keyof typeof SOUNDS) {
  if (typeof window === "undefined" || !soundOn()) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    const { type, volume, tones } = SOUNDS[name];
    for (const [hz, start, seconds] of tones) {
      const t = ctx.currentTime + start;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = hz;
      // Fades out, so it ends without a click.
      gain.gain.setValueAtTime(volume, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + seconds);
    }
  } catch { /* no sound on this device: nothing else changes */ }
}
