import { geneIndex, parseAnnotations } from "./annotations.mjs";
import { number } from "./reference.mjs";

function* visibleRanges(g) {
  const left = Math.floor(g.x0);
  const right = Math.ceil(g.x0 + g.nx);
  for (let row = g.first; row < g.last; row++) {
    const start = Math.max(0, (row * g.wrap + left) * g.bin);
    const end = Math.min(g.length, (row * g.wrap + right) * g.bin);
    if (start < end) yield [start, end];
  }
}

export function* drawnRanges(g) {
  if (g.bin === 1) yield* visibleRanges(g);
}

export function geneInView(g, [start, end]) {
  if (!g) return false;
  for (const [a, b] of visibleRanges(g)) {
    if (a >= end) break;
    if (b > start) return true;
  }
  return false;
}

export class Coverage {
  constructor(chromosomes = {}) {
    this.chromosomes = chromosomes;
    this.count = Object.values(chromosomes).flat().reduce((sum, [a, b]) => sum + b - a, 0);
  }
  record(chr, ranges) {
    const list = this.chromosomes[chr] ??= [];
    for (let [a, b] of ranges) {
      let lo = 0, hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (list[mid][1] < a) lo = mid + 1;
        else hi = mid;
      }
      let i = lo, count = 0;
      while (i < list.length && list[i][0] <= b) {
        const [start, end] = list[i++];
        a = Math.min(a, start);
        b = Math.max(b, end);
        count += end - start;
      }
      const extra = b - a - count;
      if (extra) {
        list.splice(lo, i - lo, [a, b]);
        this.count += extra;
      }
    }
  }
}

const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem("dna-matrix." + key)) ?? fallback; }
    catch { return fallback; }
  },
  set(key, value) {
    try {
      localStorage.setItem("dna-matrix." + key, JSON.stringify(value));
      return true;
    } catch { return false; }
  },
};
async function customAnnotation(assembly, data) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("dna-matrix-annotations", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("assemblies");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const update = data !== undefined;
      const tx = db.transaction("assemblies", update ? "readwrite" : "readonly");
      const table = tx.objectStore("assemblies");
      const request = !update ? table.get(assembly) : data ? table.put(data, assembly) : table.delete(assembly);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}

async function* readLines(stream) {
  let rest = "";
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (rest + value).split("\n");
      rest = lines.pop();
      for (const line of lines) yield line.replace(/\r$/, "");
    }
    if (rest) yield rest.replace(/\r$/, "");
  } finally { await reader.cancel(); }
}

async function getJSON(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("Could not load bundled annotations.");
  return response.json();
}
const summary = (count, total) => {
  if (!total) return number(count);
  const percent = count / total * 100;
  const display = percent && percent < 0.01
    ? percent.toLocaleString("en-US", { maximumSignificantDigits: 2 }) : percent.toFixed(2);
  return number(count) + " (" + display + "%)";
};

export function explorerControls(onChange, onDiscover) {
  const $ = (id) => document.getElementById(id);
  const toggle = $("explorer"), chime = $("discovery-chime");
  const controls = $("explorer-controls"), label = $("gene-label");
  const caption = label.parentElement;
  const highlighted = new Map();
  toggle.checked = store.get("explorer-enabled", false);
  chime.checked = store.get("discovery-chime", false);
  let ref, bundled, set, coverage, found, chr, lookup, load, generation = 0;
  let saveTimer, savedBases = 0, savedGenes = 0;
  let labelKey;

  function placeControls() {
    const slot = $(toggle.checked ? "explorer-top" : "explorer-default");
    if (controls.parentElement === slot) return;
    const focus = document.activeElement;
    if (slot.moveBefore) slot.moveBefore(controls, null);
    else slot.append(controls);
    if (controls.contains(focus) && document.activeElement !== focus)
      focus.focus({ preventScroll: true });
    if (toggle.checked) slot.closest(".inspector").scrollTop = 0;
  }
  placeControls();

  function counters() {
    $("explorer-progress").hidden = !toggle.checked;
    caption.classList.toggle("explorer-active", toggle.checked && Boolean(ref));
    if (!ref) return;
    const bases = ref.chromosomes.reduce((sum, c) => sum + c.length, 0);
    const genes = Object.values(set?.counts ?? {}).reduce((sum, n) => sum + n, 0);
    const basesText = summary(coverage.count, bases) + " bases explored";
    const genesText = summary(found.size, genes) + " genes found";
    $("bases-explored").textContent = $("hud-bases").textContent = basesText;
    $("genes-found").textContent = $("hud-genes").textContent = genesText;
  }
  function showGenes(match) {
    const inside = new Map((match?.inside ?? []).map((hit) => [hit.gene[2], hit]));
    const nearest = match?.nearest ?? [];
    const parts = [];
    for (const [id, gene] of highlighted) {
      const suffix = inside.get(id)?.inCds ? " (coding segment)"
        : nearest.some((hit) => hit[2] === id) ? " · " + number(match.distance) + " bp away" : "";
      parts.push([gene[3], true, suffix]);
      inside.delete(id);
    }
    for (const { gene, inCds } of inside.values())
      parts.push([gene[3], false, inCds ? " (coding segment)" : ""]);
    const names = nearest.filter((gene) => !highlighted.has(gene[2])).map((gene) => gene[3]);
    if (names.length) parts.push(["Nearest " + names.join(" / ") + " · " + number(match.distance) + " bp"]);
    const key = JSON.stringify(parts);
    if (labelKey === key) return;
    labelKey = key;
    const items = [];
    for (const [name, highlight, suffix] of parts) {
      if (items.length) items.push(" · ");
      if (highlight) {
        const text = document.createElement("mark");
        text.className = "discovered-gene";
        text.textContent = name;
        items.push(text);
      } else items.push(name);
      if (suffix) items.push(suffix);
    }
    label.replaceChildren(...items);
    label.title = label.textContent;
  }
  function clearView() {
    highlighted.clear();
    showGenes();
  }
  function save() {
    if (!ref) return;
    clearTimeout(saveTimer);
    saveTimer = undefined;
    const key = "coverage." + ref.id;
    if (savedBases !== coverage.count) {
      if (!store.set(key, coverage.chromosomes)) $("annotation-status").textContent = "Local storage is full. New base coverage could not be saved.";
      else savedBases = coverage.count;
    }
    if (set && savedGenes !== found.size) {
      if (!store.set("genes." + ref.id + "." + set.id, [...found])) $("annotation-status").textContent = "Local storage is full. New discoveries could not be saved.";
      else savedGenes = found.size;
    }
  }
  window.addEventListener("pagehide", save);
  toggle.onchange = () => {
    store.set("explorer-enabled", toggle.checked);
    placeControls();
    if (!toggle.checked) highlighted.clear();
    counters();
    onChange();
  };
  chime.onchange = () => store.set("discovery-chime", chime.checked);

  function use(annotations) {
    save();
    clearView();
    set = annotations;
    found = new Set(set ? store.get("genes." + ref.id + "." + set.id, []) : []);
    savedGenes = found.size;
    load?.abort();
    chr = lookup = undefined;
    $("annotation-reset").hidden = !set?.chromosomes;
    $("annotation-status").textContent = set?.name ?? "No bundled annotations for this assembly.";
    counters();
    onChange();
  }

  $("annotation-file").onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file || !ref) return;
    const own = ++generation;
    const assembly = ref;
    $("annotation-status").textContent = "Reading " + file.name + "…";
    try {
      const stream = file.name.endsWith(".gz") ? file.stream().pipeThrough(new DecompressionStream("gzip")) : file.stream();
      const { chromosomes, verified } = await parseAnnotations(readLines(stream), assembly, bundled?.aliases);
      const bytes = new TextEncoder().encode(JSON.stringify(chromosomes));
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      const id = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
      if (generation !== own) return;
      const counts = Object.fromEntries(Object.entries(chromosomes).map(([name, records]) => [name, records.length]));
      const annotation = {
        id, chromosomes, counts,
        name: file.name + (verified ? "" : " · assembly ID absent, matched sequence names and bounds"),
      };
      let stored = true;
      try { await customAnnotation(assembly.id, annotation); }
      catch { stored = false; }
      if (generation === own) {
        use(annotation);
        if (!stored) $("annotation-status").textContent += " · available for this visit";
      }
    } catch (error) {
      if (generation === own) $("annotation-status").textContent = error.message;
    }
  };
  $("annotation-reset").onclick = async () => {
    const own = ++generation;
    try {
      await customAnnotation(ref.id, null);
      if (generation === own) use(bundled);
    } catch (error) {
      if (generation === own) $("annotation-status").textContent = error.message;
    }
  };

  return {
    async open(next) {
      save();
      const own = ++generation;
      load?.abort();
      ref = next;
      bundled = set = chr = lookup = undefined;
      clearView();
      if (!next) {
        counters();
        return;
      }
      coverage = new Coverage(store.get("coverage." + next.id, {}));
      savedBases = coverage.count;
      found = new Set();
      $("annotation-status").textContent = "Loading annotations…";
      counters();
      const root = next.path + "annotations/";
      const results = await Promise.allSettled([
        next.id === "hg38" ? getJSON(root + "index.json") : null,
        customAnnotation(next.id),
      ]);
      if (own !== generation) return;
      const manifest = results[0].value;
      if (manifest?.assembly === next.id) bundled = { ...manifest, root };
      use(results[1].value ?? bundled);
      if (results[0].status === "rejected" && !set)
        $("annotation-status").textContent = results[0].reason.message;
    },
    clearView,
    draw(name, pos, g, exact) {
      if (name !== chr) {
        highlighted.clear();
        load?.abort();
        chr = name;
        lookup = undefined;
        if (set?.chromosomes?.[name]) lookup = geneIndex(set.chromosomes[name]);
        else if (set?.counts[name]) {
          const ctrl = new AbortController();
          load = ctrl;
          getJSON(set.root + encodeURIComponent(name) + ".json", ctrl.signal).then((records) => {
            if (!ctrl.signal.aborted) { lookup = geneIndex(records); onChange(); }
          }).catch((error) => {
            if (!ctrl.signal.aborted) $("annotation-status").textContent = error.message;
          });
        }
      }
      const match = pos === null ? undefined : lookup?.(pos);
      for (const [id, gene] of highlighted)
        if (!geneInView(g, gene)) highlighted.delete(id);
      if (toggle.checked && exact) {
        const previousBases = coverage.count, previousGenes = found.size;
        coverage.record(name, drawnRanges(g));
        const discoveries = [];
        for (const { gene } of match?.inside ?? []) {
          const key = name + ":" + gene[2];
          if (!found.has(key)) {
            found.add(key);
            highlighted.set(gene[2], gene);
            discoveries.push(gene[3]);
          }
        }
        if (discoveries.length) onDiscover(discoveries, chime.checked);
        if (coverage.count !== previousBases || found.size !== previousGenes) {
          counters();
          saveTimer ??= setTimeout(save, 400);
        }
      }
      showGenes(match);
      if (!toggle.checked || !g || !lookup || !found.size) return [];
      return Array.from(lookup.overlapping(g.start, g.end)).filter((gene) =>
        found.has(name + ":" + gene[2]) && geneInView(g, gene),
      );
    },
  };
}
