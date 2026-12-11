export const PATTERN_WINDOW = 256;
const periods = [1, 2, 3, 4, 5, 6, 8, 12, 16, 24, 32];
const pitches = [98, 130.81, 164.81, 196, 220, 261.63, 293.66, 329.63, 392, 440, 523.25];

export function sequencePatterns(bases) {
  const counts = [0, 0, 0, 0];
  let known = 0;
  for (const base of bases) if (base < 4) { counts[base]++; known++; }
  if (!known) return [];
  // Remove expected matches from composition alone. Each lag keeps the same
  // pitch across playback tempos and soundtracks.
  const chance = counts.reduce((sum, n) => sum + (n / known) ** 2, 0);
  return periods.map((lag, i) => {
    let matches = 0, pairs = 0;
    for (let j = lag; j < bases.length; j++) {
      const a = bases[j - lag], b = bases[j];
      if (a >= 4 || b >= 4) continue;
      pairs++;
      if (a === b) matches++;
    }
    const strength = pairs < 8 ? 0 : Math.max(0, (matches / pairs - chance) / Math.max(0.1, 1 - chance));
    return { frequency: pitches[i], strength };
  }).sort((a, b) => b.strength - a.strength).slice(0, 4);
}

function fftPower(samples) {
  const n = samples.length;
  const real = new Float64Array(n), imag = new Float64Array(n);
  for (let i = 0, reversed = 0; i < n; i++) {
    real[reversed] = samples[i];
    let bit = n >> 1;
    while (bit && (reversed & bit)) { reversed ^= bit; bit >>= 1; }
    reversed ^= bit;
  }
  for (let length = 2; length <= n; length *= 2) {
    const half = length / 2;
    for (let offset = 0; offset < half; offset++) {
      const phase = -2 * Math.PI * offset / length;
      const cosine = Math.cos(phase), sine = Math.sin(phase);
      for (let i = offset; i < n; i += length) {
        const j = i + half;
        const r = real[j] * cosine - imag[j] * sine;
        const s = real[j] * sine + imag[j] * cosine;
        real[j] = real[i] - r;
        imag[j] = imag[i] - s;
        real[i] += r;
        imag[i] += s;
      }
    }
  }
  return real.slice(0, n / 2 + 1).map((value, i) =>
    (value * value + imag[i] * imag[i]) * (i === 0 || i === n / 2 ? 1 : 2),
  );
}

export function sequenceSpectrum(bases) {
  let size = 2;
  while (size < bases.length) size *= 2;
  const counts = [0, 0, 0, 0];
  for (const base of bases) if (base < 4) counts[base]++;
  const known = counts.reduce((sum, count) => sum + count, 0);
  const weights = Float64Array.from(bases, (_, i) =>
    0.5 - 0.5 * Math.cos(2 * Math.PI * i / Math.max(1, bases.length - 1)),
  );
  // The four mean-centered indicator tracks contribute independent power.
  // An unknown base contributes zero to every centered track.
  const tracks = counts.map((count, channel) => {
    const mean = known ? count / known : 0;
    const samples = new Float64Array(size);
    for (let i = 0; i < bases.length; i++)
      if (bases[i] < 4) samples[i] = (Number(bases[i] === channel) - mean) * weights[i];
    return fftPower(samples);
  });
  const total = tracks.reduce((sum, track) => track.reduce((sd, p) => sd + p, sum), 0);
  if (total) for (const track of tracks)
    for (let i = 0; i < track.length; i++) track[i] /= total;
  const power = Float64Array.from(tracks[0], (_, i) =>
    tracks.reduce((sum, track) => sum + track[i], 0),
  );
  const peaks = [];
  for (let i = 2; i < power.length; i++) {
    const p = power[i];
    if (p >= 0.015 && p > power[i - 1] && p >= (power[i + 1] ?? 0)) {
      const cycles = i / size;
      peaks.push({
        cycles, power: p, frequency: 110 * (cycles * 32) ** 0.55,
        strength: Math.min(1, Math.sqrt(p * 3)),
      });
    }
  }
  peaks.sort((a, b) => b.power - a.power);
  return { power, tracks, size, peaks: peaks.slice(0, 4) };
}

function resonators(ctx) {
  const output = ctx.createGain();
  output.gain.value = 0;
  output.connect(ctx.destination);
  const voices = Array.from({ length: 4 }, () => {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(gain).connect(output);
    osc.start();
    return { osc, gain };
  });
  return {
    level(target) { output.gain.setTargetAtTime(target, ctx.currentTime, 0.12); },
    tune(peaks) {
      voices.forEach(({ osc, gain }, i) => {
        const peak = peaks[i];
        if (peak) osc.frequency.setTargetAtTime(peak.frequency, ctx.currentTime, 0.16);
        gain.gain.setTargetAtTime((peak?.strength ?? 0) * 0.11, ctx.currentTime, 0.22);
      });
    },
    stop() {
      for (const { osc } of voices) osc.stop();
      output.disconnect();
    },
  };
}

export function secondVoice(ctx, readWindow) {
  const bank = resonators(ctx);
  const ctrl = new AbortController();
  let mode, reading = false;

  async function update() {
    if (!mode || reading || ctrl.signal.aborted) return;
    const version = mode;
    reading = true;
    try {
      const sample = await readWindow(ctrl.signal);
      if (!ctrl.signal.aborted && mode === version)
        bank.tune(version === "fourier" ? sample.spectrum.peaks : sequencePatterns(sample.bases));
    } catch {
      if (!ctrl.signal.aborted && mode === version) bank.tune([]);
    } finally {
      reading = false;
      if (mode !== version) void update();
    }
  }
  const timer = setInterval(() => { void update(); }, 280);
  return {
    configure(version, volume) {
      if (version !== mode) {
        mode = version;
        bank.tune([]);
        void update();
      }
      bank.level(mode ? volume : 0);
    },
    stop() {
      ctrl.abort();
      clearInterval(timer);
      bank.stop();
    },
  };
}

export function playChime(ctx) {
  [659.25, 880, 1046.5].forEach((frequency, i) => {
    const time = ctx.currentTime + i * 0.085;
    const osc = ctx.createOscillator(), env = ctx.createGain();
    osc.frequency.value = frequency;
    env.gain.setValueAtTime(0, time);
    env.gain.linearRampToValueAtTime(0.075, time + 0.02);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.38);
    osc.connect(env).connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.4);
    osc.onended = () => { osc.disconnect(); env.disconnect(); };
  });
}

export function shuffledCopy(bases, random = Math.random) {
  const copy = bases.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
