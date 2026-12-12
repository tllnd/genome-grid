import {
  assemblies,
  libraryEntries,
  loadLibrary,
  BASES,
  clamp,
  number,
  catalog,
  parsePosition,
  referencePreview,
  sequence,
} from "./reference.mjs";
import { paletteGroups, palettes } from "./palettes.mjs";
import {
  surface,
  point,
  geometry,
  intervalSpan,
  hitPanel,
  projectPanels,
} from "./graphics.js";
import { zoomStep, matrixLocus, centerLocus, anchorMatrix, panMatrix } from "./zoom.mjs";
import { landscape } from "./landscape.js";
import { minimap } from "./minimap.mjs";
import { tiltNavigation } from "./tilt.mjs";
import { View } from "./view.js";
import { initial, checked, at } from "./flight.mjs";
import { placeSoundtrack, setDnaReader, restartDnaPlayback, getTempo, setWarpTempo, adjustTempo } from "./soundtrack.js";
import { scoreBase, renderScore } from "./score.mjs";
import { explorerControls } from "./explorer.mjs";
import { playChime, PATTERN_WINDOW, sequenceSpectrum } from "./voice.mjs";
import { spectrumPlot } from "./spectrum-plot.js";
import "./trial.js";
const $ = (id) => document.getElementById(id),
  scene = $("scene"),
  panelFocus = $("panel-focus"),
  home = $("home"),
  viewer = $("viewer"),
  blendColors = $("blend-colors");
new ResizeObserver(([entry]) => {
  const { ctx, w, h } = surface(entry.target);
  if (entry.contentRect.width) landscape(ctx, w, h);
}).observe($("sky"));
const spectrum = spectrumPlot($("sequence-spectrum"));
const tilt = tiltNavigation(scene, steer);
const map = minimap((pos) => {
  if (!state?.chr) return;
  stop();
  clearPan();
  tilt.reset();
  const c = currentChrom();
  // A fitted view cannot pan. Give the first jump the same magnification
  // as opening a position from the arena.
  if (state.span >= c.length) state.span = Math.min(c.length, panelSpan(c));
  Object.assign(state, { pos, selection: null, matrixAnchor: undefined });
  queue();
});
let ref,
  view,
  state,
  frames = [],
  seconds = 3,
  version = 0,
  route = 0,
  cancelFlight,
  latest,
  dirty = false,
  homeGen = 0,
  previewBases = "",
  homeColors = [...palettes.Afterglow];
let noticeTimer,
  activeAnimation = 0,
  transitioning = false,
  drag = null;
const param = () => new URLSearchParams(location.hash.slice(1));
const clone = (s) => structuredClone(s);
const visible = () => !viewer.hidden;
const blendKey = "dna-matrix.blend-colors";
try {
  blendColors.checked = localStorage.getItem(blendKey) === "1";
} catch {
  // The checkbox still works for this visit when storage is unavailable.
}
function saveBlend(enabled) {
  blendColors.checked = enabled;
  try {
    localStorage.setItem(blendKey, enabled ? "1" : "0");
  } catch {
    // Keep the in-memory choice.
  }
}
blendColors.onchange = () => saveBlend(blendColors.checked);
function viewHash(params, blend = blendColors?.checked) {
  return new URLSearchParams({ ...params, blend: blend ? "1" : "0" }).toString();
}
function message(s, persist = false) {
  clearTimeout(noticeTimer);
  $("notice").textContent = s;
  if (!persist)
    noticeTimer = setTimeout(() => ($("notice").textContent = ""), 4500);
}
function fail(e) {
  if (e.name !== "AbortError") message(e.message || String(e), true);
}
let chimeContext;
const explorer = explorerControls(() => queue(), () => {
  if (chimeContext?.state === "running") playChime(chimeContext);
});
function unlockChime() {
  if (!$("discovery-chime").checked || !window.AudioContext) return;
  chimeContext ??= new AudioContext();
  if (chimeContext.state !== "running") void chimeContext.resume().catch(() => {});
}
document.addEventListener("pointerdown", unlockChime);
document.addEventListener("keydown", unlockChime);
$("discovery-chime").addEventListener("change", unlockChime);
function choice(select, values) {
  select.replaceChildren(
    ...values.map(([value, text]) => new Option(text, value)),
  );
}
function paletteName(colors) {
  return (
    Object.keys(palettes).find((k) => palettes[k].join() === colors.join()) ||
    "Custom"
  );
}
function swatches(parent, colors, onChange) {
  parent.replaceChildren(
    ...[2, 1, 3, 0, 4].map((i) => {
      const label = document.createElement("label"),
        input = document.createElement("input");
      input.type = "color";
      input.value = colors[i];
      input.setAttribute("aria-label", "Color for " + BASES[i]);
      input.addEventListener("input", () => onChange(i, input.value));
      label.append(input, BASES[i]);
      return label;
    }),
  );
}
function selectPalette(el, colors) {
  const name = paletteName(colors);
  if (!el.options.length) {
    for (const [label, presets] of Object.entries(paletteGroups)) {
      const group = document.createElement("optgroup");
      group.label = label;
      for (const preset of Object.keys(presets))
        group.append(new Option(preset, preset));
      el.append(group);
    }
  }
  const custom = el.querySelector('option[value="Custom"]');
  if (name === "Custom" && !custom) el.add(new Option(name, name));
  if (name !== "Custom") custom?.remove();
  el.value = name;
}
const previewWidth = 61;
const previewHeight = 8;
function paintPreview() {
  const canvas = $("preview"),
    ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < previewBases.length; i++) {
    ctx.fillStyle = homeColors[BASES.indexOf(previewBases[i])];
    ctx.fillRect(i % previewWidth, Math.floor(i / previewWidth), 1, 1);
  }
}
function selectedGenome() {
  return document.querySelector("[name=genome]:checked").value;
}
function sampleInterval(id) {
  const entry = libraryEntries.get(id);
  return {
    chr: entry.chromosomes[0],
    start: entry.previewStart,
    end: entry.previewStart + previewWidth * previewHeight,
  };
}
async function preview() {
  const generation = ++homeGen,
    id = selectedGenome();
  const button = $("preview-open"),
    label = $("preview-locus");
  previewBases = "";
  paintPreview();
  button.disabled = true;
  label.textContent = "Loading…";
  try {
    const bases = await referencePreview(id);
    if (generation !== homeGen) return;
    previewBases = bases;
    paintPreview();
    const { chr, start, end } = sampleInterval(id);
    label.textContent =
      chr + ":" + number(start + 1) + "–" + number(end) + " ↗";
    button.disabled = false;
  } catch {
    if (generation === homeGen) label.textContent = "Preview unavailable";
  }
}
$("preview-open").onclick = () => {
  const id = selectedGenome(),
    { chr, start, end } = sampleInterval(id);
  const viewState = initial(id, homeColors);
  Object.assign(viewState, {
    chr,
    pos: Math.floor((start + end - 1) / 2),
    rows: previewWidth,
    span: 1830,
    selection: [start, end],
  });
  location.hash = viewHash({
    genome: id,
    view: JSON.stringify(viewState),
  });
};
document.addEventListener("keydown", (event) => {
  if (
    visible() ||
    $("guide").open ||
    $("library").open ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey
  )
    return;
  const onMenu =
    event.target === document.body || event.target.matches('[name="genome"]');
  if (onMenu && event.key === "Enter") {
    event.preventDefault();
    $("launch").requestSubmit();
  }
  if (event.key === "?" && onMenu) {
    event.preventDefault();
    $("guide").showModal();
  }
  if (
    event.target === document.body &&
    ["ArrowDown", "ArrowUp"].includes(event.key)
  ) {
    event.preventDefault();
    const options = Array.from(
      document.querySelectorAll('[name="genome"]:not(:disabled)'),
    );
    const current = options.findIndex((input) => input.checked);
    const step = event.key === "ArrowDown" ? 1 : -1;
    const next = options[(current + step + options.length) % options.length];
    next.focus();
    next.click();
  }
});
$("home-help").onclick = () => $("guide").showModal();
function selectLibraryGenome(id) {
  const entry = libraryEntries.get(id),
    extra = $("extra-genome"),
    input = extra.querySelector("input");
  const featured = ["hg38", "sacCer3"].includes(id);
  extra.hidden = featured;
  input.disabled = featured;
  if (!featured) {
    input.value = id;
    extra.querySelector("span").textContent = entry.name;
    extra.querySelector("small").textContent = id;
  }
  const radio = Array.from(document.querySelectorAll("[name=genome]")).find(
    (el) => !el.disabled && el.value === id,
  );
  radio.checked = true;
  $("library").close();
  radio.focus();
  preview();
}
function filterLibrary() {
  const value = $("library-filter").value.trim().toLowerCase();
  const group = $("library-group").value;
  const entries = Array.from(libraryEntries.values())
    .filter((e) => {
      const groups = [e.group];
      if (e.group === "Trees") groups.push("Plants");
      if (e.group === "Phages") groups.push("Viruses");
      if (e.group === "Fungi" && e.id !== "sacCer3") groups.push("Mushrooms");
      return (
        (!group || groups.includes(group)) &&
        [e.name, e.id, e.scientific, ...groups].some((s) =>
          s.toLowerCase().includes(value),
        )
      );
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  $("library-results").replaceChildren(
    ...entries.map((e) => {
      const b = document.createElement("button"),
        build = document.createElement("small");
      build.textContent = e.id;
      b.append(e.name, build);
      b.onclick = () => selectLibraryGenome(e.id);
      return b;
    }),
  );
  $("library-status").textContent = entries.length
    ? entries.length + (entries.length === 1 ? " assembly" : " assemblies")
    : "No matching assemblies";
}
$("browse-genomes").onclick = async () => {
  $("library-filter").value = "";
  $("library-group").value = "";
  $("library-results").replaceChildren();
  $("library-status").textContent = "Loading…";
  $("library").showModal();
  $("library-filter").focus();
  try {
    await loadLibrary();
    filterLibrary();
  } catch (e) {
    $("library-status").textContent = e.message;
  }
};
$("library-group").onchange = filterLibrary;
$("library-filter").oninput = filterLibrary;
$("library-filter").onkeydown = (e) => {
  const first = $("library-results").querySelector("button");
  if (first && ["ArrowDown", "Enter"].includes(e.key)) {
    e.preventDefault();
    if (e.key === "Enter") first.click();
    else first.focus();
  }
};
$("library-close").onclick = () => $("library").close();
function homePalette() {
  selectPalette($("home-palette"), homeColors);
  swatches($("home-colors"), homeColors, (i, v) => {
    homeColors[i] = v;
    selectPalette($("home-palette"), homeColors);
    paintPreview();
  });
  paintPreview();
}
$("home-palette").onchange = (e) => {
  homeColors = [...palettes[e.target.value]];
  homePalette();
};
document
  .querySelectorAll("[name=genome]")
  .forEach((el) => (el.onchange = preview));
$("launch").onsubmit = (e) => {
  e.preventDefault();
  const id = selectedGenome();
  location.hash = viewHash({
    genome: id,
    colors: homeColors.map((c) => c.slice(1)).join("."),
  });
};
$("home-btn").onclick = () => {
  location.hash = "";
};
$("guide-link").onclick = (e) => {
  e.preventDefault();
  $("guide").showModal();
};
$("guide").querySelector("button").onclick = () => $("guide").close();
const currentChrom = () => ref.chromosomes.find((c) => c.name === state.chr);
const key = () => "dna-matrix.flight.v1." + ref.id;
function docPath() {
  return {
    format: "dna-matrix-flight",
    version: 1,
    assembly: ref.id,
    seconds,
    frames,
  };
}
function readPath(doc) {
  if (
    doc?.format !== "dna-matrix-flight" ||
    doc.version !== 1 ||
    doc.assembly !== ref.id ||
    !Array.isArray(doc.frames) ||
    doc.frames.length > 60 ||
    !Number.isInteger(doc.seconds) ||
    doc.seconds < 1 ||
    doc.seconds > 15
  )
    throw new Error(
      "Open a version 1 flight for the currently selected assembly (up to 60 stops).",
    );
  const valid = doc.frames.map((s) => checked(s, ref));
  return { frames: valid, seconds: doc.seconds };
}
function persist() {
  try {
    localStorage.setItem(key(), JSON.stringify(docPath()));
  } catch {
    message(
      "Browser storage unavailable. Download your path to keep it.",
      true,
    );
  }
}
function syncControls() {
  $("view-name").textContent = state.chr || "";
  $("view-blend").checked = view.blend;
  $("mode-label").textContent = state.chr ? "Sequence matrix" : "Genome arena";
  $("chrom").value = state.chr || "";
  $("arena-btn").hidden = !state.chr;
  map.toggle.hidden = !state.chr;
  if (!state.chr) map.draw();
  $("detail-controls").hidden = !state.chr;
  $("rows").value = state.rows;
  $("motif").value = state.motif;
  selectPalette($("scheme"), state.colors);
  swatches($("view-colors"), state.colors, (i, v) => {
    stop();
    state.colors[i] = v;
    selectPalette($("scheme"), state.colors);
    queue();
  });
}
function flightList() {
  $("frame-count").textContent = frames.length + "/60";
  $("flight-actions").hidden = !frames.length;
  $("play").disabled = frames.length < 2;
  $("video").disabled = frames.length < 2;
  $("duration").value = seconds;
  $("frames").replaceChildren(
    ...frames.map((s, i) => {
      const li = document.createElement("li");
      const add = (text, label, action, disabled = false) => {
        const b = document.createElement("button");
        b.textContent = text;
        b.title = label;
        b.setAttribute("aria-label", label);
        b.disabled = disabled;
        b.onclick = action;
        li.append(b);
      };
      add(
        i + 1 + " · " + (s.chr ? s.chr + ":" + number(s.pos + 1) : "Arena"),
        "Go to stop " + (i + 1),
        () => change(clone(s)),
      );
      add(
        "↑",
        "Move stop earlier",
        () => {
          stop();
          [frames[i - 1], frames[i]] = [frames[i], frames[i - 1]];
          persist();
          flightList();
        },
        i === 0,
      );
      add("×", "Remove stop " + (i + 1), () => {
        stop();
        frames.splice(i, 1);
        persist();
        flightList();
      });
      return li;
    }),
  );
}
async function openRoute() {
  tilt.disable();
  spectrum.clear();
  const serial = ++route,
    p = param(),
    id = p.get("genome");
  stop();
  clearPan();
  if (exploringFullscreen) toggleFullscreen();
  view?.clear();
  version++;
  latest = null;
  map.draw();
  ref = null;
  view = null;
  state = null;
  void explorer.open(null);
  message("");
  placeSoundtrack($(id ? "arena-soundtrack" : "home-soundtrack"));
  $("viewer-header").hidden = !id;
  if (!id) {
    home.hidden = false;
    viewer.hidden = true;
    document.title = "Genome Grid — Genome explorer";
    preview();
    return;
  }
  home.hidden = true;
  viewer.hidden = false;
  try {
    const r = await catalog(id);
    if (serial !== route) return;
    ref = r;
    void explorer.open(ref);
    const blend = p.has("blend") ? p.get("blend") === "1" : blendColors?.checked;
    view = new View(ref, blend);
    state = initial(id, palettes.Afterglow);
    const color = p
      .get("colors")
      ?.split(".")
      .map((s) => "#" + s);
    if (color?.length === 5 && color.every((c) => /^#[a-f\d]{6}$/i.test(c)))
      state.colors = color;
    $("assembly-name").textContent = assemblies[id];
    $("chrom-label").textContent =
      r.unit === "chromosome" ? "Chromosome" : "Sequence";
    $("reference-note").textContent = [
      r.scope,
      r.rna ? "RNA reference · U shown as T" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    $("coord").placeholder =
      id === "hg38" ? "chr1:10,001–12,000" : r.chromosomes[0].name + ":1–2,000";
    choice($("chrom"), [
      ["", "All " + r.unit + "s"],
      ...ref.chromosomes.map((c) => [
        c.name,
        (c.label && c.label !== c.name
          ? c.label + " (" + c.name + ")"
          : c.name) +
          " · " +
          number(c.length) +
          " bp",
      ]),
    ]);
    frames = [];
    seconds = 3;
    try {
      const raw = localStorage.getItem(key());
      if (raw) ({ frames, seconds } = readPath(JSON.parse(raw)));
    } catch {
      message("Saved flight could not be read.", true);
    }
    if (p.has("view")) {
      try {
        state = checked(JSON.parse(p.get("view")), ref);
      } catch {
        message("Invalid view link. Showing the assembly arena.", true);
      }
    }
    syncControls();
    flightList();
    document.title = assemblies[id] + " — Genome Grid";
    await render();
    if (serial !== route) return;
    const own = view;
    own
      .loadSmall()
      .then(() => {
        if (view === own && visible()) queue();
      })
      .catch(fail);
  } catch (e) {
    if (!state) {
      $("view-name").textContent = "Unavailable";
      $("assembly-name").textContent = "Reference";
      $("chrom").replaceChildren();
    }
    fail(e);
  }
}
let zoomFrame = 0,
  zoomRemaining = 0,
  zoomTarget = null;
function stopZoom(keepZoomTarget = false) {
  if (zoomFrame) cancelAnimationFrame(zoomFrame);
  zoomFrame = 0;
  zoomRemaining = 0;
  if (!keepZoomTarget) zoomTarget = null;
}
function stop(keepZoomTarget = false) {
  stopZoom(keepZoomTarget);
  transitioning = false;
  activeAnimation++;
  if (cancelFlight) {
    cancelFlight.abort();
    cancelFlight = null;
    $("play").textContent = "Replay";
    $("video").textContent = "Export video";
    $("video-format").disabled = false;
    $("video-resolution").disabled = false;
  }
}
function updateRowScale(g) {
  $("row-scale").textContent =
    `${number(g.bin)} ${g.bin === 1 ? "base" : "bases"} per cell · ${number(g.wrap * g.bin)} bp per row`;
}
async function render(sample) {
  if (!visible() || !state || !ref) return;
  clearPanelFocus();
  const stamp = ++version,
    s = sample?.state || clone(state),
    own = view;
  let loadingTimer;
  const warpedFrame = warping && Boolean(s.chr);
  if (warpedFrame) warpStamp = stamp;
  try {
    if (s.chr && !warpedFrame)
      loadingTimer = setTimeout(() => {
        if (version !== stamp || !visible()) return;
        const c = ref.chromosomes.find((c) => c.name === s.chr),
          { w, h, fullBleed } = surface(scene);
        const g = geometry(w, h, c.length, s, fullBleed);
        own.drawOverview(scene, s, c, g);
        map.draw(c, g, s.colors, own.blend);
        updateRowScale(g);
        latest = null;
        $("stage-hint").textContent = c.name + " · Loading interval…";
        explorer.draw(s.chr, centerLocus(g, true), g, false);
        $("scale").textContent = "65,536 bp / summary";
      }, 100);
    const result = await own.draw(
      scene,
      s,
      () => version === stamp && visible(),
    );
    if (!result || stamp !== version) return;
    latest = result;
    if (result.g) map.draw(result.c, result.g, s.colors, own.blend);
    else map.draw();
    const center = result.g ? centerLocus(result.g, true) : null;
    if (!exploringFullscreen) spectrum.update(patternSource(s, center), s.colors);
    $("stage-hint").textContent = center === null
      ? result.hint : s.chr + ":" + number(center + 1);
    $("scale").textContent = result.scale;
    if (result.g) updateRowScale(result.g);
    explorer.draw(s.chr, center, result.g, result.exact);
    $("motif-info").textContent = !s.motif
      ? ""
      : result.exact
        ? "Exact matches highlighted"
        : "Zoom to individual bases to see matches.";
    if ($("notice").dataset.retry) {
      message("");
      delete $("notice").dataset.retry;
    }
  } catch (e) {
    if (stamp === version && e.name !== "AbortError") {
      latest = null;
      map.draw();
      const { ctx, w, h } = surface(scene);
      ctx.fillStyle = "#070f1b";
      ctx.fillRect(0, 0, w, h);
      $("stage-hint").textContent = "Reference unavailable";
      $("scale").textContent = "";
      explorer.clearView();
      $("row-scale").textContent = "";
      message(
        "Could not load this reference interval. Click the canvas to retry.",
        true,
      );
      $("notice").dataset.retry = "1";
    }
  } finally {
    clearTimeout(loadingTimer);
    if (warpStamp === stamp) {
      warpStamp = 0;
      if (warpPending) {
        warpPending = false;
        queue();
      }
    }
  }
}
let warpStamp = 0, warpPending = false;
function queue(fromPan = false) {
  if (fromPan && warping && warpStamp === version && warpStamp) {
    warpPending = true;
    return;
  }
  warpPending = false;
  version++;
  if (dirty) return;
  dirty = true;
  requestAnimationFrame(() => {
    dirty = false;
    render();
  });
}
function change(next) {
  stop();
  state = next;
  syncControls();
  queue();
}
function animate(next) {
  stop();
  tilt.reset();
  const ticket = activeAnimation,
    old = clone(state);
  latest = null;
  state = next;
  syncControls();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    queue();
    return;
  }
  const begin = performance.now();
  transitioning = true;
  const step = async (now) => {
    if (ticket !== activeAnimation || !visible()) return;
    const t = clamp((now - begin) / 500, 0, 1);
    await render(at(old, next, t, ref));
    if (ticket === activeAnimation && t < 1) requestAnimationFrame(step);
    else if (ticket === activeAnimation) transitioning = false;
  };
  requestAnimationFrame(step);
}
function panelSpan(c) {
  return Math.max(2000, c.length / 32);
}
function selectChr(name, pos, span, selection = null) {
  clearPan();
  const c = ref.chromosomes.find((v) => v.name === name);
  const { approach, ...camera } = state.camera;
  if (!c) {
    animate({ ...state, camera, chr: null, selection: null });
    return;
  }
  const next = {
    ...state,
    chr: name,
    camera,
    matrixAnchor: undefined,
    pos: clamp(Math.floor(pos ?? c.length / 2), 0, c.length - 1),
    span: clamp(span ?? c.length, 16, c.length),
    selection,
    showSelectionFrame: true,
  };
  if (pos !== undefined) {
    const { w, h, fullBleed } = surface(scene);
    const g = geometry(w, h, c.length, next, fullBleed);
    anchorMatrix(next, g, { base: next.pos + 0.5, rowFraction: 0.5 },
      g.left + g.pw / 2, g.top + g.ph / 2);
  }
  animate(next);
}
$("chrom").onchange = (e) => selectChr(e.target.value);
$("arena-btn").onclick = () => selectChr("");
$("jump").onsubmit = (e) => {
  e.preventDefault();
  try {
    const { c, start, end } = parsePosition($("coord").value, ref.chromosomes);
    const { w, h, fullBleed } = surface(scene);
    message("");
    selectChr(
      c.name,
      (start + end - 1) / 2,
      intervalSpan(w, h, c.length, state, start, end, fullBleed),
      [start, end],
    );
  } catch (e) {
    fail(e);
  }
};
$("view-blend").onchange = (e) => {
  if (!view) return;
  stop();
  view.blend = e.target.checked;
  saveBlend(view.blend);
  const params = param();
  params.set("blend", view.blend ? "1" : "0");
  history.replaceState(history.state, "", "#" + params);
  queue();
};
$("scheme").onchange = (e) =>
  change({ ...state, colors: [...palettes[e.target.value]] });
function width(n) {
  if (!state?.chr || !Number.isFinite(n)) return;
  const next = { ...state, rows: clamp(Math.round(n), 8, 512) };
  if (next.rows === state.rows) {
    $("rows").value = state.rows;
    return;
  }
  const { w, h, fullBleed } = surface(scene);
  const old = geometry(w, h, currentChrom().length, state, fullBleed);
  if (!next.matrixAnchor)
    anchorMatrix(next, old, matrixLocus(old, old.left + old.pw / 2, old.top + old.ph / 2),
      old.left + old.pw / 2, old.top + old.ph / 2);
  const { fullRowSpan } = geometry(w, h, currentChrom().length, next, fullBleed);
  if (next.span < fullRowSpan) {
    next.span = fullRowSpan;
    next.showSelectionFrame = false;
  }
  next.pos = centerLocus(geometry(w, h, currentChrom().length, next, fullBleed));
  change(next);
}
$("rows").onchange = (e) => width(e.target.valueAsNumber);
$("rows").onkeydown = (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    width(e.target.valueAsNumber);
  }
};
$("row-less").onclick = () => width(state.rows - 1);
$("row-more").onclick = () => width(state.rows + 1);
$("motif").oninput = (e) => {
  const v = e.target.value.toUpperCase();
  if (!/^[ACGTN]*$/.test(v)) {
    e.target.setCustomValidity("Use A, C, G, T, or N.");
    e.target.reportValidity();
    return;
  }
  e.target.value = v;
  e.target.setCustomValidity("");
  stop();
  state.motif = v;
  queue();
};
$("copy").onclick = async () => {
  const url = new URL(location.href);
  url.hash = viewHash({ genome: ref.id, view: JSON.stringify(state) }, view.blend);
  try {
    await navigator.clipboard.writeText(url.href);
    message("View link copied.");
  } catch {
    location.hash = url.hash;
    message("View link is in the address bar.");
  }
};
function zoom(factor, x, y, origin) {
  if (
    !state ||
    (!state.chr && !view?.panels) ||
    !Number.isFinite(factor) ||
    factor <= 0
  )
    return;
  state.showSelectionFrame = false;
  const { w, h, fullBleed } = surface(scene);
  const centered = x === undefined;
  x ??= w / 2;
  y ??= h / 2;
  if (!zoomFrame) stop(true);
  // Lock the genomic locus throughout a wheel or pinch gesture, including the
  // instant the inspector switches from the arena to the chromosome.
  if (
    !zoomTarget ||
    (!origin && (x !== zoomTarget.x || y !== zoomTarget.y)) ||
    zoomTarget.centered !== centered
  ) {
    const roomPanels = projectPanels(w, h, ref, state, true, fullBleed);
    const a = state.camera.approach;
    if (state.chr) {
      const c = currentChrom();
      const g = geometry(w, h, c.length, state, fullBleed);
      const locus = matrixLocus(g, origin?.x ?? x, origin?.y ?? y);
      zoomTarget = {
        c,
        locus,
        pos: Math.floor(locus.base),
        x,
        y,
        centered,
      };
    } else {
      const ox = origin?.x ?? x, oy = origin?.y ?? y;
      let p = a
        ? roomPanels.find((p) => p.c.name === a.chr)
        : hitPanel(roomPanels, ox, oy);
      if (!p && centered)
        p = roomPanels.reduce(
          (best, p) =>
            !best ||
            Math.hypot(x - p.x, y - p.y) < Math.hypot(x - best.x, y - best.y)
              ? p
              : best,
          null,
        );
      if (p) {
        const px = centered ? p.x : ox, py = centered ? p.y : oy;
        const pos = a?.pos ?? view.panelPosition(p, px, py);
        const posterU = (px - p.x) / p.w + 0.5;
        zoomTarget = {
          c: p.c, pos, x, y, centered,
          locus: a?.anchor ? { base: a.anchor.base, rowFraction: a.anchor.rowFraction }
            : { base: pos + 0.5, rowFraction: 0.5 },
          posterU: a?.anchor?.posterU ?? posterU,
          posterV: a?.anchor?.posterV ?? (py - p.y + p.h / 2 - p.skew * posterU) / p.h,
        };
      } else zoomTarget = null;
    }
  }
  if (origin && zoomTarget) Object.assign(zoomTarget, { x, y });
  const delta = Math.log(factor);
  zoomRemaining = clamp(zoomRemaining + delta, -22, 22);
  if (zoomFrame) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let lastTime = performance.now() - 16;
  function tick(now) {
    const dt = clamp(now - lastTime, 1, 65);
    lastTime = now;
    const step =
      reduced || Math.abs(zoomRemaining) < 0.008
        ? zoomRemaining
        : zoomRemaining * (1 - Math.exp(-dt / 48));
    zoomRemaining -= step;
    const old = state.chr,
      { approach, ...camera } = state.camera;
    const panels = projectPanels(w, h, ref, { ...state, camera }, false, fullBleed);
    const name = state.chr ?? approach?.chr ?? zoomTarget?.c.name;
    let panel = panels.find((p) => p.c.name === name);
    if (
      state.chr &&
      !panel &&
      state.span * Math.exp(step) > currentChrom().length
    ) {
      // A coordinate jump can select a sequence behind a rotated arena camera.
      state.camera = { yaw: 0, pitch: 0, distance: 0 };
      panel = projectPanels(w, h, ref, state, false, fullBleed).find(
        (p) => p.c.name === name,
      );
    }
    if (old && panel && zoomTarget && zoomTarget.posterU === undefined &&
        state.span * Math.exp(step) > panel.c.length)
      Object.assign(zoomTarget, view.posterAnchor(panel, zoomTarget.pos, state.colors));
    zoomStep(state, step, zoomTarget, panel, w, h, fullBleed);
    if (old !== state.chr) {
      latest = null;
      syncControls();
    }
    if (!state.chr && !state.camera.approach && step > 0) zoomTarget = null;
    queue();
    zoomFrame = zoomRemaining ? requestAnimationFrame(tick) : 0;
  }
  zoomFrame = requestAnimationFrame(tick);
}
$("minus").onclick = () => zoom(2.3);
$("plus").onclick = () => zoom(1 / 2.3);
$("reset").onclick = () => {
  tilt.reset();
  if (state.chr) selectChr(state.chr);
  else change({ ...state, camera: { yaw: 0, pitch: 0, distance: 0 } });
};
scene.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const b = scene.getBoundingClientRect();
    zoom(
      Math.exp(
        clamp(
          e.deltaY *
            (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? b.height : 1),
          -150,
          150,
        ) * 0.009,
      ),
      e.clientX - b.left,
      e.clientY - b.top,
    );
  },
  { passive: false },
);
const touches = new Map();
let pinch = null;
function touchPair() {
  if (touches.size !== 2) return null;
  const [a, b] = touches.values(),
    box = scene.getBoundingClientRect();
  return {
    x: (a.x + b.x) / 2 - box.left,
    y: (a.y + b.y) / 2 - box.top,
    d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
  };
}
// Use the same projected face for hover and click. Keep the highlight in
// the interface so moving the pointer never redraws a frame or enters a video.
function panelAt(x, y) {
  if (!latest?.panels) return;
  const face = hitPanel(latest.panels, x, y);
  if (face) return { panel: face, pos: view.panelPosition(face, x, y) };
  const panel = hitPanel(latest.panels, x, y, true);
  if (panel) return { panel };
}
function clearPanelFocus() {
  if (panelFocus.hidden) return;
  panelFocus.hidden = true;
  scene.classList.remove("on-panel");
  if (latest?.panels) {
    $("stage-hint").textContent = latest.hint;
    $("scale").textContent = latest.scale;
  }
}
function previewPanel(e) {
  if (e.pointerType === "touch" || !state || state.chr || state.camera.approach ||
      cancelFlight || zoomFrame) return;
  const target = panelAt(e.offsetX, e.offsetY);
  if (!target) return clearPanelFocus();
  const { panel: p, pos } = target;
  const name = p.c.label || p.c.name;
  panelFocus.hidden = false;
  Object.assign(panelFocus.style, {
    width: p.w + "px", height: p.h + "px",
    transform: `matrix(1,${p.skew / p.w},0,1,${p.x - p.w / 2},${p.y - p.h / 2})`,
  });
  scene.classList.add("on-panel");
  $("stage-hint").textContent = pos === undefined
    ? name + " · Click to fit"
    : name + ":" + number(pos + 1) + " · Click to open";
  $("scale").textContent = number(p.c.length) + " bp";
}
scene.onpointerleave = clearPanelFocus;
scene.onpointerdown = (e) => {
  if (!state) return;
  clearPanelFocus();
  stop();
  scene.focus();
  scene.setPointerCapture(e.pointerId);
  if (e.pointerType === "touch") {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size > 1) {
      drag = null;
      pinch = touchPair();
      return;
    }
  }
  drag = {
    x: e.clientX,
    y: e.clientY,
    camera: { ...state.camera },
    moved: false,
    g: state.chr || state.camera.approach?.anchor ? currentGeometry() : null,
  };
};
scene.onpointermove = (e) => {
  if (touches.has(e.pointerId)) {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pair = touchPair();
    if (pair) {
      if (pinch) zoom(pinch.d / pair.d, pair.x, pair.y, pinch);
      pinch = pair;
      return;
    }
  }
  if (!drag) return previewPanel(e);
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 3) drag.moved = true;
  if (!drag.moved) return;
  if (!state.chr) {
    const approach = drag.camera.approach;
    if (state.camera.approach?.anchor && approach?.anchor) {
      const a = approach.anchor;
      state.camera.approach = { ...approach, anchor: {
        ...a, u: clamp(a.u + dx / drag.g.pw, 0, 1), v: clamp(a.v + dy / drag.g.ph, 0, 1),
      } };
    } else {
      state.camera.yaw = clamp(drag.camera.yaw - dx * 0.0018, -1, 1);
      state.camera.pitch = clamp(drag.camera.pitch + dy * 0.005, -2, 2);
    }
  } else if (drag.g) {
    const g = drag.g;
    state.showSelectionFrame = false;
    panMatrix(state, g, -dx / g.sx, -dy / g.sy);
  }
  queue();
};
scene.onpointercancel = (e) => {
  touches.delete(e.pointerId);
  pinch = null;
  drag = null;
};
scene.onpointerup = (e) => {
  touches.delete(e.pointerId);
  pinch = null;
  if (!drag) return;
  const moved = drag.moved;
  drag = null;
  if (moved) return;
  const b = scene.getBoundingClientRect(),
    x = e.clientX - b.left,
    y = e.clientY - b.top;
  if (!latest) {
    queue();
    return;
  }
  if (!state.chr) {
    const target = panelAt(x, y);
    if (!target) return;
    const { panel: { c }, pos } = target;
    if (pos === undefined) selectChr(c.name);
    else selectChr(c.name, pos, panelSpan(c));
  } else if (latest.g) {
    const g = latest.g;
    if (x < g.left || x >= g.left + g.pw || y < g.top || y >= g.top + g.ph)
      return;
    const row = Math.floor((y - g.top) / g.sy + g.y0),
      col = Math.floor((x - g.left) / g.sx + g.x0);
    const base = (row * g.wrap + col) * g.bin;
    if (row < 0 || row >= g.totalRows || base < 0 || base >= g.length) return;
    const pos = point(latest.g, x, y);
    change({
      ...state,
      pos,
      matrixAnchor: undefined,
      selection: [pos, Math.min(pos + latest.g.bin, currentChrom().length)],
      showSelectionFrame: true,
    });
  }
};
const directions = new Map([
  ["a", [-1, 0]], ["d", [1, 0]], ["w", [0, -1]], ["s", [0, 1]],
  ["arrowleft", [-1, 0]], ["arrowright", [1, 0]],
  ["arrowup", [0, -1]], ["arrowdown", [0, 1]],
]);
const held = new Map();
let panFrame = 0, lastPanTime = 0, shiftHeld = false;
let warping = false, exploringFullscreen = false;
function updateWarp() {
  const next = Boolean(state?.chr && held.size && shiftHeld);
  if (warping && !next) queue();
  warping = next;
  setWarpTempo(warping);
}
function fullscreenUI(enabled) {
  stopZoom();
  drag = null;
  exploringFullscreen = enabled;
  scene.dataset.fullBleed = String(enabled);
  if (enabled) spectrum.clear();
  viewer.classList.toggle("exploring", enabled);
  $("fullscreen").querySelector("span").textContent = enabled ? "Exit full screen" : "Full screen";
  $("fullscreen").setAttribute("aria-pressed", String(enabled));
  scene.focus({ preventScroll: true });
  queue();
}
function toggleFullscreen() {
  if (exploringFullscreen) {
    fullscreenUI(false);
    if (document.fullscreenElement === viewer) void document.exitFullscreen().catch(() => {});
  } else {
    fullscreenUI(true);
    void viewer.requestFullscreen?.().catch(() => {});
  }
}
$("fullscreen").onclick = toggleFullscreen;
document.addEventListener("fullscreenchange", () => {
  if (exploringFullscreen && !document.fullscreenElement) fullscreenUI(false);
});
const currentGeometry = () => {
  const { w, h, fullBleed } = surface(scene);
  const c = state.chr ? currentChrom()
    : ref.chromosomes.find((c) => c.name === state.camera.approach?.chr);
  return geometry(w, h, c.length, state, fullBleed);
};
function move(dx, dy) {
  state.showSelectionFrame = false;
  panMatrix(state, currentGeometry(), dx, dy);
  queue(true);
}
function steer(dx, dy) {
  if (!visible() || !state || transitioning || cancelFlight || zoomFrame ||
      state.camera.approach || drag || touches.size || held.size || map.dragging ||
      document.querySelector("dialog[open]")) return;
  zoomTarget = null;
  if (state.chr) {
    const g = currentGeometry();
    if (g.nx >= g.columns) dx = 0;
    if (g.ny >= g.totalRows || state.span >= g.length) dy = 0;
    if (!dx && !dy) return;
    state.showSelectionFrame = false;
    // As in fullscreen, don't let a sustained tilt scroll beyond the ends.
    panMatrix(state, { ...g, fullBleed: true }, dx * 18, dy * 18);
  } else {
    const camera = state.camera;
    camera.yaw = clamp(camera.yaw + dx * 0.42, -1, 1);
    camera.pitch = clamp(camera.pitch - dy * 1.1, -2, 2);
  }
  queue(true);
}
function setShift(value) {
  if (shiftHeld === value) return;
  shiftHeld = value;
  lastPanTime = performance.now();
  updateWarp();
}
function clearPan() {
  cancelAnimationFrame(panFrame);
  panFrame = 0;
  held.clear();
  setShift(false);
  updateWarp();
}
function panTick(now) {
  panFrame = 0;
  if (!held.size || !visible() || !state?.chr) return clearPan();
  let dx = 0, dy = 0;
  for (const [key, start] of held) {
    const elapsed = Math.max(0, now - Math.max(lastPanTime, start + (shiftHeld ? 0 : 160)));
    const distance = 12 * (shiftHeld ? 1000 : 1) * elapsed / 1000;
    const [x, y] = directions.get(key);
    dx += x * distance;
    dy += y * distance;
  }
  lastPanTime = now;
  if (dx || dy) move(dx, dy);
  panFrame = requestAnimationFrame(panTick);
}
const editing = (el) => el.closest("input, textarea, select, [contenteditable], dialog[open]");
document.addEventListener("keydown", (e) => {
  if (!state || !visible() || e.isComposing ||
      e.ctrlKey || e.metaKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if (editing(e.target) && !(key === "m" && e.target === $("map-seek"))) return;
  if (e.key === "Escape" && (exploringFullscreen || e.target === scene)) {
    e.preventDefault();
    if (exploringFullscreen) toggleFullscreen();
    else selectChr("");
    return;
  }
  if (key === "m" && state.chr && !exploringFullscreen) {
    e.preventDefault();
    if (!e.repeat) map.toggle.click();
    return;
  }
  if (key === "f") {
    e.preventDefault();
    if (!e.repeat) toggleFullscreen();
    return;
  }
  if (key === "q" || key === "e") {
    if (!state.chr) return;
    e.preventDefault();
    width(state.rows + (key === "q" ? -1 : 1));
    return;
  }
  if (key === "z" || key === "c") {
    e.preventDefault();
    adjustTempo(key === "z" ? -5 : 5);
    return;
  }
  if (key === "shift") setShift(true);
  if (["+", "=", "-"].includes(e.key)) {
    if (e.target !== scene) return;
    e.preventDefault();
    zoom(e.key === "-" ? 2 : 0.5);
    return;
  }
  if (!directions.has(key)) return;
  if (key.startsWith("arrow") && e.target !== scene) return;
  if (!state.chr && !key.startsWith("arrow")) return;
  e.preventDefault();
  const [dx, dy] = directions.get(key);
  if (state.chr) {
    if (e.repeat || held.has(key)) return;
    stop();
    setShift(e.shiftKey);
    const now = performance.now();
    held.set(key, now);
    updateWarp();
    move(dx, dy);
    if (!panFrame) {
      lastPanTime = now;
      panFrame = requestAnimationFrame(panTick);
    }
  } else {
    stop();
    state.camera.yaw = clamp(state.camera.yaw + dx * 0.05, -1, 1);
    state.camera.pitch = clamp(state.camera.pitch + dy * 0.1, -2, 2);
    queue();
  }
});
document.addEventListener("keyup", (e) => {
  if (held.delete(e.key.toLowerCase())) updateWarp();
  if (e.key === "Shift") setShift(e.shiftKey);
});
window.addEventListener("blur", clearPan);
document.addEventListener("focusin", (e) => { if (editing(e.target)) clearPan(); });
$("add").onclick = () => {
  stop();
  if (frames.length >= 60) {
    message("This path already has 60 keyframes.");
    return;
  }
  frames.push(clone(state));
  persist();
  flightList();
};
$("duration").onchange = (e) => {
  stop();
  seconds = clamp(Math.round(e.target.valueAsNumber) || 3, 1, 15);
  e.target.value = seconds;
  persist();
};
function download(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
$("save").onclick = () =>
  download(
    new Blob([JSON.stringify(docPath(), null, 2)], {
      type: "application/json",
    }),
    "genome-grid-" + ref.id + ".json",
  );
$("import").onchange = async (e) => {
  try {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 200000) throw new Error("Flight path file is too large.");
    const r = readPath(JSON.parse(await file.text()));
    stop();
    frames = r.frames;
    seconds = r.seconds;
    persist();
    flightList();
    if (frames.length) change(clone(frames[0]));
  } catch (e) {
    fail(e);
  } finally {
    $("import").value = "";
  }
};
const along = (stops, t, assembly = ref) => {
  const k = t * (stops.length - 1),
    i = Math.min(stops.length - 2, Math.floor(k));
  return at(stops[i], stops[i + 1], k - i, assembly);
};
let replayScore;
function flightScoreReader(stops, assembly, duration) {
  return (step, time, signal) => {
    const sample = along(stops, clamp(time / duration, 0, 1), assembly);
    return scoreBase(assembly.id, assembly, sample.state, step, signal);
  };
}
setDnaReader(async (step, time, signal) => {
  if (replayScore) return replayScore(step, time, signal);
  if (!visible()) return scoreBase(selectedGenome(), null, null, step, signal);
  const id = param().get("genome");
  const sample = warping ? { ...state, selection: null } : state;
  return scoreBase(id, ref || await catalog(id), sample, warping ? 0 : step, signal);
}, async (signal) => {
  signal.throwIfAborted();
  const center = state?.chr ? centerLocus(currentGeometry(), true) : null;
  const sample = await patternSource(state, center).read();
  signal.throwIfAborted();
  return sample;
});
let patternCache;
function patternSource(viewState, center) {
  const focus = viewState?.chr ? viewState : viewState?.camera.approach;
  const assembly = ref;
  const id = assembly?.id ?? selectedGenome();
  const chr = focus && assembly?.chromosomes.find((c) => c.name === focus.chr);
  const entry = libraryEntries.get(id);
  const start = chr
    ? clamp(Math.floor(center ?? focus.pos) - PATTERN_WINDOW / 2, 0, Math.max(0, chr.length - PATTERN_WINDOW))
    : entry.previewStart;
  const key = chr ? id + "/" + chr.name + "/" + start : id + "/preview";
  return {
    key, start, chr: chr?.name ?? entry.chromosomes[0],
    read() {
      if (patternCache?.key === key) return patternCache.result;
      const result = (async () => {
        const bases = chr ? await sequence(assembly, chr, start, start + PATTERN_WINDOW)
          : Uint8Array.from((await referencePreview(id)).slice(0, PATTERN_WINDOW), (base) => BASES.indexOf(base));
        return { bases, spectrum: sequenceSpectrum(bases) };
      })().catch((error) => {
        if (patternCache?.result === result) patternCache = undefined;
        throw error;
      });
      patternCache = { key, result };
      return result;
    },
  };
}
$("play").onclick = () => {
  if (cancelFlight) {
    stop();
    queue();
    return;
  }
  stop();
  const stops = clone(frames),
    total = (stops.length - 1) * seconds * 1000,
    ctrl = new AbortController();
  cancelFlight = ctrl;
  replayScore = flightScoreReader(stops, ref, total / 1000);
  ctrl.signal.addEventListener("abort", () => { replayScore = null; }, { once: true });
  restartDnaPlayback();
  $("play").textContent = "Stop";
  const start = performance.now();
  const tick = async (now) => {
    if (ctrl.signal.aborted) return;
    const t = clamp((now - start) / total, 0, 1),
      sample = along(stops, t);
    const next = sample.state;
    const controlsChanged =
      state.chr !== next.chr ||
      state.rows !== next.rows ||
      state.motif !== next.motif ||
      state.colors.join() !== next.colors.join();
    state = clone(next);
    if (controlsChanged) syncControls();
    await render(sample);
    if (ctrl.signal.aborted) return;
    if (t < 1) requestAnimationFrame(tick);
    else {
      stop();
      state = clone(stops.at(-1));
      syncControls();
      queue();
    }
  };
  requestAnimationFrame(tick);
};
$("video").onclick = async () => {
  if (cancelFlight) {
    stop();
    message("Stopped.");
    queue();
    return;
  }
  const total = (frames.length - 1) * seconds;
  if (total > 120) {
    message(
      "Video export supports up to 120 seconds per clip. Shorten the transitions or remove stops.",
    );
    return;
  }
  stop();
  const ctrl = new AbortController();
  cancelFlight = ctrl;
  const out = new View(ref, view.blend),
    stops = clone(frames),
    id = ref.id,
    format = $("video-format").value,
    resolution = $("video-resolution").value;
  const dna = $("soundtrack-choice").value === "dna";
  const tempo = getTempo();
  async function makeScore() {
    ctrl.signal.throwIfAborted();
    message("Rendering DNA soundtrack…", true);
    return renderScore(total, flightScoreReader(stops, out.ref, total), ctrl.signal, tempo);
  }
  ctrl.signal.addEventListener("abort", () => out.clear(), { once: true });
  $("video").textContent = "Cancel";
  $("video-format").disabled = true;
  $("video-resolution").disabled = true;
  message("Preparing video…", true);
  try {
    const { renderVideo, videoConfig } = await import("./video.js");
    const config = await videoConfig(format, resolution);
    ctrl.signal.throwIfAborted();
    await out.loadSmall();
    const video = await renderVideo(
      total,
      async (canvas, t) => {
        ctrl.signal.throwIfAborted();
        const sample = along(stops, t, out.ref);
        await out.draw(canvas, sample.state, () => !ctrl.signal.aborted);
      },
      ctrl.signal,
      (i, n) => message(`Rendering ${config.height}p · ${i} / ${n} frames…`, true),
      format,
      dna ? makeScore : undefined,
      config,
    );
    ctrl.signal.throwIfAborted();
    download(video, "genome-grid-" + id + "." + format);
    message(`Video rendered at ${config.width} × ${config.height}.`);
  } catch (e) {
    if (!ctrl.signal.aborted) fail(e);
  } finally {
    out.clear();
    if (cancelFlight === ctrl) stop();
  }
};
let sceneSize;
new ResizeObserver(([entry]) => {
  const { width, height } = entry.contentRect;
  if (width === sceneSize?.width && height === sceneSize?.height) return;
  sceneSize = { width, height };
  if (visible()) {
    stopZoom();
    drag = null;
    queue();
  }
}).observe(scene);
window.addEventListener("hashchange", openRoute);
homePalette();
openRoute();
