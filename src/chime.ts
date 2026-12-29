let ctx: AudioContext | null = null;

/** Browsers only allow sound after a click, so call this from a button before playChime(). */
export function unlockChime() {
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
  } catch {
    /* no sound on this device */
  }
}

/** Two short rising notes. */
export function playChime() {
  if (!ctx || ctx.state !== "running") return;
  [659, 988].forEach((freq, i) => {
    const t = ctx!.currentTime + i * 0.14;
    const osc = ctx!.createOscillator();
    const gain = ctx!.createGain();
    osc.type = "triangle";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    osc.connect(gain).connect(ctx!.destination);
    osc.start(t);
    osc.stop(t + 0.5);
  });
}
