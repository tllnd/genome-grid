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
import { zoomStep, pointerLocus } from "./zoom.mjs";
import { View } from "./view.js";
import { initial, checked, at } from "./flight.mjs";
import { placeSoundtrack, setDnaReader, restartDnaPlayback } from "./soundtrack.js";
import { scoreBase, renderScore } from "./score.mjs";
const $ = (id) => document.getElementById(id),
  scene = $("scene"),
  home = $("home"),
  viewer = $("viewer"),
  blendColors = $("blend-colors");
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
  homeColors = [...palettes["Field notes"]];
let noticeTimer,
  activeAnimation = 0,
  drag = null;
const param = () => new URLSearchParams(location.hash.slice(1));
const clone = (s) => structuredClone(s);
const visible = () => !viewer.hidden;
const blendKey = "dna-matrix.blend-colors";
if (blendColors) {
  try {
    blendColors.checked = localStorage.getItem(blendKey) === "1";
  } catch {
    // The checkbox still works for this visit when storage is unavailable.
  }
  blendColors.onchange = () => {
    try {
      localStorage.setItem(blendKey, blendColors.checked ? "1" : "0");
    } catch {
      // Keep the in-memory choice.
    }
  };
}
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
  $("view-name").textContent = state.chr || "Genome arena";
  $("mode-label").textContent = state.chr ? "Sequence matrix" : "Genome arena";
  $("chrom").value = state.chr || "";
  $("arena-btn").hidden = !state.chr;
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
  const serial = ++route,
    p = param(),
    id = p.get("genome");
  stop();
  view?.clear();
  version++;
  latest = null;
  ref = null;
  view = null;
  state = null;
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
    const blend = p.has("blend") ? p.get("blend") === "1" : blendColors?.checked;
    view = new View(ref, blend);
    state = initial(id, palettes["Field notes"]);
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
function stop(keepZoomTarget = false) {
  if (zoomFrame) cancelAnimationFrame(zoomFrame);
  zoomFrame = 0;
  zoomRemaining = 0;
  if (!keepZoomTarget) zoomTarget = null;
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
async function render(sample) {
  if (!visible() || !state || !ref) return;
  const stamp = ++version,
    s = sample?.state || clone(state),
    own = view;
  let loadingTimer;
  try {
    if (s.chr)
      loadingTimer = setTimeout(() => {
        if (version !== stamp || !visible()) return;
        const c = ref.chromosomes.find((c) => c.name === s.chr),
          { w, h } = surface(scene);
        const g = geometry(w, h, c.length, s);
        own.drawOverview(scene, s, c, g);
        latest = null;
        $("stage-hint").textContent = c.name + " · Loading interval…";
        $("scale").textContent = "65,536 bp / summary";
      }, 100);
    const result = await own.draw(
      scene,
      s,
      () => version === stamp && visible(),
    );
    if (!result || stamp !== version) return;
    latest = result;
    $("stage-hint").textContent = result.hint;
    $("scale").textContent = result.scale;
    $("row-label").textContent = result.exact
      ? "Bases per row"
      : "Cells per row";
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
      const { ctx, w, h } = surface(scene);
      ctx.fillStyle = "#14231e";
      ctx.fillRect(0, 0, w, h);
      $("stage-hint").textContent = "Reference unavailable";
      $("scale").textContent = "";
      message(
        "Could not load this reference interval. Click the canvas to retry.",
        true,
      );
      $("notice").dataset.retry = "1";
    }
  } finally {
    clearTimeout(loadingTimer);
  }
}
function queue() {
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
  const step = async (now) => {
    if (ticket !== activeAnimation || !visible()) return;
    const t = clamp((now - begin) / 500, 0, 1);
    await render(at(old, next, t, ref));
    if (ticket === activeAnimation && t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function selectChr(name, pos, span, selection = null) {
  const c = ref.chromosomes.find((v) => v.name === name);
  const { approach, ...camera } = state.camera;
  if (!c) {
    animate({ ...state, camera, chr: null, selection: null });
    return;
  }
  animate({
    ...state,
    chr: name,
    camera,
    pos: clamp(Math.floor(pos ?? c.length / 2), 0, c.length - 1),
    span: clamp(span ?? c.length, 16, c.length),
    selection,
  });
}
$("chrom").onchange = (e) => selectChr(e.target.value);
$("arena-btn").onclick = () => selectChr("");
$("jump").onsubmit = (e) => {
  e.preventDefault();
  try {
    const { c, start, end } = parsePosition($("coord").value, ref.chromosomes);
    const { w, h } = surface(scene);
    message("");
    selectChr(
      c.name,
      (start + end - 1) / 2,
      intervalSpan(w, h, c.length, state, start, end),
      [start, end],
    );
  } catch (e) {
    fail(e);
  }
};
$("scheme").onchange = (e) =>
  change({ ...state, colors: [...palettes[e.target.value]] });
function width(n) {
  if (!Number.isFinite(n)) return;
  change({ ...state, rows: clamp(Math.round(n), 8, 512) });
}
$("rows").onchange = (e) => width(e.target.valueAsNumber);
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
function zoom(factor, x, y) {
  if (
    !state ||
    (!state.chr && !view?.panels) ||
    !Number.isFinite(factor) ||
    factor <= 0
  )
    return;
  const { w, h } = surface(scene);
  const centered = x === undefined;
  x ??= w / 2;
  y ??= h / 2;
  if (!zoomFrame) stop(true);
  // Lock the genomic locus throughout a wheel or pinch gesture, including the
  // instant the inspector switches from the arena to the chromosome.
  if (
    !zoomTarget ||
    Math.hypot(x - zoomTarget.x, y - zoomTarget.y) > 5 ||
    zoomTarget.centered !== centered
  ) {
    const roomPanels = projectPanels(w, h, ref, state);
    const a = state.camera.approach;
    if (state.chr) {
      const c = currentChrom();
      zoomTarget = {
        c,
        pos: centered ? state.pos : pointerLocus(state, c, x, y, w, h),
        x,
        y,
        centered,
      };
    } else {
      let p = a
        ? roomPanels.find((p) => p.c.name === a.chr)
        : hitPanel(roomPanels, x, y);
      if (!p && centered)
        p = roomPanels.reduce(
          (best, p) =>
            !best ||
            Math.hypot(x - p.x, y - p.y) < Math.hypot(x - best.x, y - best.y)
              ? p
              : best,
          null,
        );
      zoomTarget = p
        ? {
            c: p.c,
            pos:
              a?.pos ??
              view.panelPosition(p, centered ? p.x : x, centered ? p.y : y),
            x,
            y,
            centered,
          }
        : null;
    }
  }
  const delta = Math.log(factor);
  if (Math.sign(delta) !== Math.sign(zoomRemaining)) zoomRemaining = 0;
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
    const panels = projectPanels(w, h, ref, { ...state, camera }, false);
    const name = state.chr ?? approach?.chr ?? zoomTarget?.c.name;
    let panel = panels.find((p) => p.c.name === name);
    if (
      state.chr &&
      !panel &&
      state.span * Math.exp(step) > currentChrom().length
    ) {
      // A coordinate jump can select a sequence behind a rotated arena camera.
      state.camera = { yaw: 0, pitch: 0, distance: 0 };
      panel = projectPanels(w, h, ref, state, false).find(
        (p) => p.c.name === name,
      );
    }
    zoomStep(state, step, zoomTarget, panel, w, h);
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
let pinchDistance = 0;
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
scene.onpointerdown = (e) => {
  if (!state) return;
  stop();
  scene.focus();
  scene.setPointerCapture(e.pointerId);
  if (e.pointerType === "touch") {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size > 1) {
      drag = null;
      pinchDistance = touchPair()?.d ?? 0;
      return;
    }
  }
  drag = {
    x: e.clientX,
    y: e.clientY,
    pos: state.pos,
    camera: { ...state.camera },
    moved: false,
    g: latest?.g,
  };
};
scene.onpointermove = (e) => {
  if (touches.has(e.pointerId)) {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pair = touchPair();
    if (pair) {
      if (pinchDistance) zoom(pinchDistance / pair.d, pair.x, pair.y);
      pinchDistance = pair.d;
      return;
    }
  }
  if (!drag) return;
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 3) drag.moved = true;
  if (!drag.moved) return;
  if (!state.chr) {
    state.camera.yaw = clamp(drag.camera.yaw - dx * 0.0018, -1, 1);
    state.camera.pitch = clamp(drag.camera.pitch + dy * 0.005, -2, 2);
  } else if (drag.g) {
    const g = drag.g;
    state.pos = clamp(
      drag.pos -
        (Math.round(dy / g.sy) * g.wrap + Math.round(dx / g.sx)) * g.bin,
      0,
      currentChrom().length - 1,
    );
  }
  queue();
};
scene.onpointercancel = (e) => {
  touches.delete(e.pointerId);
  pinchDistance = 0;
  drag = null;
};
scene.onpointerup = (e) => {
  touches.delete(e.pointerId);
  pinchDistance = 0;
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
    const p = hitPanel(latest.panels || [], x, y, true);
    if (p)
      selectChr(
        p.c.name,
        view.panelPosition(p, x, y),
        Math.max(2000, p.c.length / 32),
      );
  } else if (latest.g) {
    const g = latest.g;
    if (x < g.left || x >= g.left + g.pw || y < g.top || y >= g.top + g.ph)
      return;
    const row = Math.floor((y - g.top) / g.sy + g.y0),
      col = Math.floor((x - g.left) / g.sx + g.x0);
    if ((row * g.wrap + col) * g.bin >= g.length || col >= g.wrap) return;
    const pos = point(latest.g, x, y);
    change({
      ...state,
      pos,
      selection: [pos, Math.min(pos + latest.g.bin, currentChrom().length)],
    });
  }
};
scene.onkeydown = (e) => {
  if (e.key === "Escape") {
    selectChr("");
    return;
  }
  if (["+", "=", "-"].includes(e.key)) {
    e.preventDefault();
    zoom(e.key === "-" ? 2 : 0.5);
    return;
  }
  if (!e.key.startsWith("Arrow")) return;
  e.preventDefault();
  stop();
  const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft"),
    dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
  if (state.chr && latest?.g) {
    const g = latest.g;
    state.pos = clamp(
      state.pos + (dx + dy * g.wrap) * g.bin,
      0,
      currentChrom().length - 1,
    );
  } else if (!state.chr) {
    state.camera.yaw = clamp(state.camera.yaw + dx * 0.05, -1, 1);
    state.camera.pitch = clamp(state.camera.pitch + dy * 0.1, -2, 2);
  }
  queue();
};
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
  return scoreBase(id, ref || await catalog(id), state, step, signal);
});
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
  async function makeScore() {
    ctrl.signal.throwIfAborted();
    message("Rendering DNA soundtrack…", true);
    return renderScore(total, flightScoreReader(stops, out.ref, total), ctrl.signal);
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
new ResizeObserver(() => {
  if (visible()) queue();
}).observe(scene);
window.addEventListener("hashchange", openRoute);
homePalette();
openRoute();
