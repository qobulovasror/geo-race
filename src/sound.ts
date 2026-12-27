/** Every sound is made on the spot, so there is nothing to download. */
type Note = [hz: number, at: number, seconds: number, volume?: number];

export const CUES = {
  tick: [[620, 0, 0.07, 0.5]],
  go: [[930, 0, 0.28]],
  found: [[523, 0, 0.14], [659, 0.1, 0.14], [784, 0.2, 0.14], [1047, 0.3, 0.4]],
  join: [[660, 0, 0.1, 0.6], [880, 0.09, 0.18, 0.6]],
  chat: [[780, 0, 0.06, 0.4], [1040, 0.07, 0.1, 0.4]],
  rival: [[440, 0, 0.12, 0.6], [349, 0.11, 0.22, 0.6]],
  wrong: [[196, 0, 0.16], [147, 0.14, 0.3]],
  win: [[523, 0, 0.16], [659, 0.14, 0.16], [784, 0.28, 0.16], [1047, 0.42, 0.3], [784, 0.66, 0.14], [1047, 0.8, 0.6]],
  end: [[523, 0, 0.2, 0.7], [440, 0.18, 0.2, 0.7], [523, 0.36, 0.45, 0.7]],
} satisfies Record<string, Note[]>;

export function ring(ctx: BaseAudioContext, out: AudioNode, cue: keyof typeof CUES): void {
  for (const [hz, at, seconds, volume = 1] of CUES[cue] as Note[]) {
    const start = ctx.currentTime + at;
    const tone = new OscillatorNode(ctx, { type: 'triangle', frequency: hz });
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume * 0.35, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    tone.connect(gain).connect(out);
    tone.start(start);
    tone.stop(start + seconds);
  }
}

let ctx: AudioContext | null = null;
let master: GainNode;
let motor: OscillatorNode;
let motorGain: GainNode;
let muted = false;
let volume = 1;

/** Browsers allow sound only after a click or key press; call this from one. On a phone the first touch is not enough. */
export function unlock(): void {
  if (ctx) return void (ctx.state !== 'running' && ctx.resume());
  ctx = new AudioContext();
  master = new GainNode(ctx, { gain: level() });
  master.connect(ctx.destination);
  motor = new OscillatorNode(ctx, { type: 'sawtooth', frequency: 60 });
  motorGain = new GainNode(ctx, { gain: 0 });
  motor.connect(new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 260 })).connect(motorGain).connect(master);
  motor.start();
}

export function play(cue: keyof typeof CUES): void {
  if (ctx?.state === 'running') ring(ctx, master, cue);
}

/** Call every frame; null when there is no flying to hear. */
export function engine(kmPerSecond: number | null): void {
  if (!ctx) return;
  motorGain.gain.setTargetAtTime(kmPerSecond === null ? 0 : 0.09, ctx.currentTime, 0.15);
  if (kmPerSecond !== null) motor.frequency.setTargetAtTime(38 + kmPerSecond * 0.11, ctx.currentTime, 0.1);
}

const level = () => (muted ? 0 : 0.6 * volume);

export function mute(on: boolean): void {
  muted = on;
  if (ctx) master.gain.setTargetAtTime(level(), ctx.currentTime, 0.02);
}

/** From 0 to 1. */
export function setVolume(to: number): void {
  volume = to;
  mute(muted);
}

/** A hidden tab draws nothing, so the motor would drone on forever. */
document.addEventListener('visibilitychange', () => void (document.hidden ? ctx?.suspend() : ctx?.resume()));
