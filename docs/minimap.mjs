import { clamp, COARSE, FINE, number } from "./reference.mjs";
import { rgb, composition } from "./graphics.js";
import { summary } from "./view.js";
import { centerLocus } from "./zoom.mjs";

export function mapRange(g) {
  // A zoomed matrix can show fragments of several rows. The outline covers
  // their outer limits, not a claim that every intervening base was drawn.
  const center = centerLocus(g, true) ?? Math.floor((g.start + g.end - 1) / 2);
  return {
    start: g.start / g.length,
    width: (g.end - g.start) / g.length,
    position: clamp(center, 0, g.length - 1),
  };
}

// Use only data already loaded for the arena. Each pixel covers an equal
// fraction of the reference, even when the last summary is only partly full.
export function stripColor(c, start, end, palette, blend) {
  if (!c.posterBases) {
    return summary(c.tiny ?? c.coarse, c.tiny ? FINE : COARSE, start, end, c.length, palette, blend);
  }
  const counts = [0, 0, 0, 0];
  for (let i = Math.floor(start); i < end; i++) {
    const code = c.posterBases[i];
    if (code < 4) counts[code] += Math.min(end, i + 1) - Math.max(start, i);
  }
  return composition(counts, end - start, palette, blend);
}

export function minimap(seek) {
  const map = document.getElementById("minimap");
  const toggle = document.getElementById("map-toggle");
  const slider = document.getElementById("map-seek");
  const strip = document.getElementById("map-strip");
  const outline = document.getElementById("map-window");
  const marker = document.getElementById("map-marker");
  const position = document.getElementById("map-position");
  const key = "dna-matrix.minimap";
  let enabled = true, previous, dragging = false, current;
  try { enabled = localStorage.getItem(key) !== "0"; } catch {}
  toggle.setAttribute("aria-pressed", String(enabled));

  function locate(pos) {
    const length = Number(slider.max);
    const fraction = pos / Math.max(1, length - 1);
    marker.style.left = fraction * 100 + "%";
    position.textContent = number(pos + 1) + " bp";
    slider.setAttribute("aria-valuetext", position.textContent);
  }
  function draw(c, g, colors, blend) {
    current = { c, g, colors, blend };
    map.hidden = !enabled || !g;
    if (map.hidden) {
      dragging = false;
      return;
    }
    const src = c.posterBases ?? c.tiny ?? c.coarse;
    const scheme = colors.join("") + blend;
    if (previous?.src !== src || previous.scheme !== scheme) {
      const ctx = strip.getContext("2d");
      const image = ctx.createImageData(strip.width, 1);
      const palette = colors.map(rgb);
      for (let x = 0; x < strip.width; x++) {
        const start = x * c.length / strip.width;
        const end = (x + 1) * c.length / strip.width;
        image.data.set(stripColor(c, start, end, palette, blend), 4 * x);
        image.data[4 * x + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
      const name = c.label || c.name;
      document.getElementById("map-name").textContent = name;
      document.getElementById("map-end").textContent = number(c.length) + " bp";
      slider.setAttribute("aria-label", "Position on " + name);
      slider.max = c.length;
      previous = { src, scheme };
    }
    const range = mapRange(g);
    outline.style.left = 100 * range.start + "%";
    outline.style.width = 100 * range.width + "%";
    if (!dragging) {
      slider.value = range.position + 1;
      locate(range.position);
    }
  }
  // Scrub locally, then read one new reference interval on release.
  slider.onpointerdown = () => { dragging = true; };
  slider.onlostpointercapture = slider.onpointerup = slider.onpointercancel = () => { dragging = false; };
  slider.oninput = () => locate(slider.valueAsNumber - 1);
  slider.onkeydown = (e) => {
    if (!["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const direction = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : -1;
    slider.valueAsNumber += direction * Math.max(1, Math.round(Number(slider.max) / 100));
    locate(slider.valueAsNumber - 1);
    seek(slider.valueAsNumber - 1);
  };
  slider.onchange = () => seek(slider.valueAsNumber - 1);
  toggle.onclick = () => {
    enabled = !enabled;
    toggle.setAttribute("aria-pressed", String(enabled));
    try { localStorage.setItem(key, enabled ? "1" : "0"); } catch {}
    if (current) draw(current.c, current.g, current.colors, current.blend);
  };
  return { draw, toggle, get dragging() { return dragging; } };
}
