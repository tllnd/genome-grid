import { BASES, number } from "./reference.mjs";
import { surface } from "./graphics.js";

const traces = ["#4b8177", "#a56522", "#a63e62", "#57539e"];
export function spectrumPlot(figure) {
  const chart = figure.querySelector("canvas");
  const interval = figure.querySelector("#spectrum-interval");
  const peak = figure.querySelector("#spectrum-peak");
  let latest, rendered, timer, pending = false, generation = 0;

  function paint() {
    if (!rendered?.sample || figure.hidden || !chart.clientWidth) return;
    const { spectrum } = rendered.sample;
    const { ctx, w, h } = surface(chart);
    const left = 33, right = w - 9, top = 14, bottom = h - 31;
    const max = Math.max(0.02, ...spectrum.power.subarray(1));
    const limit = Math.ceil(max * 50) / 50;
    const pct = (value) => (value * 100).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "%";

    ctx.clearRect(0, 0, w, h);
    ctx.font = "10px ui-monospace, monospace";
    ctx.fillStyle = "#47584b";
    ctx.strokeStyle = "#a2b0a2";
    for (const ratio of [0, 0.5, 1]) {
      const y = bottom - ratio * (bottom - top);
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
      ctx.stroke();
      ctx.fillText(pct(ratio * limit), 1, y + 3);
    }
    ctx.fillText("0", left, bottom + 13);
    ctx.textAlign = "center";
    ctx.fillText("0.25", (left + right) / 2, bottom + 13);
    ctx.fillText("Cycles / base", (left + right) / 2, h - 2);
    ctx.textAlign = "right";
    ctx.fillText("0.5", right, bottom + 13);
    ctx.textAlign = "left";
    function line(power, color, width) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 1; i < power.length; i++) {
        const x = left + (2 * i / spectrum.size) * (right - left);
        const y = bottom - power[i] / limit * (bottom - top);
        if (i === 1) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    spectrum.tracks.forEach((power, i) => line(power, traces[i], 1));
    line(spectrum.power, "#132a24", 1.5);
  }
  new ResizeObserver(paint).observe(chart);

  function schedule() {
    if (!latest || timer || pending || latest.key === rendered?.key) return;
    timer = setTimeout(async () => {
      timer = 0;
      const source = latest, own = generation;
      if (!source) return;
      pending = true;
      try {
        const sample = await source.read();
        if (own !== generation) return;
        rendered = { key: source.key, sample };
        interval.textContent = source.chr + ":" + number(source.start + 1) + "–" +
          number(source.start + sample.bases.length);
        const strongest = sample.spectrum.peaks[0];
        peak.textContent = strongest
          ? "Strongest peak · " + (1 / strongest.cycles).toFixed(1) + " bp period"
          : "No strong periodic peak";
        chart.setAttribute("aria-label", "Sequence Fourier power spectrum, " +
          interval.textContent + ". " + peak.textContent + ". Tracks for " + [...BASES.slice(0, 4)].join(", ") + " and combined power.");
        chart.hidden = false;
        paint();
      } catch {
        if (own === generation) {
          rendered = { key: source.key };
          interval.textContent = "Sequence spectrum unavailable";
          peak.textContent = "";
          chart.hidden = true;
        }
      } finally {
        pending = false;
        schedule();
      }
    }, 125);
  }

  return {
    update(source) {
      latest = source;
      figure.hidden = false;
      schedule();
    },
    clear() {
      generation++;
      latest = rendered = undefined;
      clearTimeout(timer);
      timer = 0;
      figure.hidden = true;
    },
  };
}
