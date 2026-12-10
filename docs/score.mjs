import { BASES, libraryEntries, referencePreview, sequence } from "./reference.mjs";

// Gene Arukah's nucleotide mapping and pad harmonics, adapted under MIT.
// Copyright (c) 2026 Md. Ismiel Hossen Abir / Kore Amitz. See vendor/Gene-Arukah-LICENSE.txt.
export const notes = {
  A: [261.63, "C4"], T: [329.63, "E4"], G: [392, "G4"], C: [440, "A4"],
};
const beat = 0.5;

export async function scoreBase(id, ref, state, step, signal) {
  signal.throwIfAborted();
  const focus = state?.chr ? state : state?.camera.approach;
  if (!ref || !focus) {
    const bases = await referencePreview(id);
    const index = step % bases.length;
    const entry = libraryEntries.get(id);
    return { base: bases[index], chr: entry.chromosomes[0], pos: entry.previewStart + index };
  }
  const chr = ref.chromosomes.find((c) => c.name === focus.chr);
  const range = state.selection;
  const inRange = range && range[0] <= focus.pos && focus.pos < range[1];
  const start = inRange ? range[0] : Math.floor(focus.pos);
  const end = inRange ? range[1] : chr.length;
  const pos = start + step % (end - start);
  const base = chr.posterBases
    ? chr.posterBases[pos]
    : (await sequence(ref, chr, pos, pos + 1, signal))[0];
  return { base: BASES[base], chr: chr.name, pos };
}

// The same envelopes, stereo delay and note clock drive both audio contexts.
function instrument(ctx, endTime) {
  const master = ctx.createGain();
  master.gain.value = 0.7;
  if (endTime) {
    master.gain.setValueAtTime(0.7, Math.max(0, endTime - 0.12));
    master.gain.linearRampToValueAtTime(0, endTime);
  }
  master.connect(ctx.destination);
  const echo = ctx.createDelay();
  echo.delayTime.value = beat * 0.75;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.28;
  const pan = ctx.createStereoPanner();
  pan.pan.value = 0.55;
  echo.connect(feedback).connect(echo);
  feedback.connect(pan).connect(master);

  function tone(time, freq, level, attack, decay, position) {
    const osc = ctx.createOscillator();
    osc.frequency.value = freq;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, time);
    env.gain.linearRampToValueAtTime(level, time + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, time + decay);
    env.gain.linearRampToValueAtTime(0, time + decay + 0.02);
    const stereo = ctx.createStereoPanner();
    stereo.pan.value = position;
    osc.connect(env).connect(stereo);
    stereo.connect(master);
    stereo.connect(echo);
    osc.onended = () => { osc.disconnect(); env.disconnect(); stereo.disconnect(); };
    osc.start(time);
    osc.stop(time + decay + 0.02);
  }

  return (base, step, time) => {
    const note = notes[base];
    if (!note) return;
    const [f] = note;
    const position = [-0.45, -0.15, 0.15, 0.45][step % 4];
    tone(time, f, 0.18, 0.024, 0.86, position);
    tone(time, f * 2, 0.045, 0.012, 0.45, -position);
    if (step % 4 === 0) {
      for (const [ratio, volume] of [[1, 0.16], [1.5, 0.07], [2, 0.04]])
        tone(time, f * ratio / 4, volume, 0.28, 2.2, -position);
    }
  };
}

export function playScore(readBase, showNote, onError) {
  const ctx = new AudioContext();
  const play = instrument(ctx);
  const ctrl = new AbortController();
  let timer;
  async function run() {
    await ctx.resume();
    let time = ctx.currentTime + 0.04;
    let step = 0;
    async function tick() {
      const note = await readBase(step, step * beat, ctrl.signal);
      if (ctrl.signal.aborted) return;
      time = Math.max(time, ctx.currentTime + 0.01);
      play(note.base, step++, time);
      showNote(note);
      time += beat;
      timer = setTimeout(() => tick().catch(failed), Math.max(0, time - ctx.currentTime - 0.06) * 1000);
    }
    if (!ctrl.signal.aborted) await tick();
  }
  function failed(error) {
    if (!ctrl.signal.aborted) onError(error);
  }
  run().catch(failed);
  return () => {
    ctrl.abort();
    clearTimeout(timer);
    void ctx.close();
  };
}

export async function renderScore(seconds, readBase, signal) {
  const sampleRate = 48000;
  const ctx = new OfflineAudioContext(2, Math.round(seconds * sampleRate), sampleRate);
  const play = instrument(ctx, seconds);
  for (let step = 0; step * beat < seconds; step++) {
    signal.throwIfAborted();
    const time = step * beat;
    const note = await readBase(step, time, signal);
    play(note.base, step, time);
  }
  signal.throwIfAborted();
  const buffer = await ctx.startRendering();
  signal.throwIfAborted();
  return buffer;
}
