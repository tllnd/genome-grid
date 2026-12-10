export const BLOCK = 262144;
export const FINE = 1024;
export const COARSE = 65536;
export const BASES = "TCAGN";
export const assemblies = {
  hg38: "Human · GRCh38",
  sacCer3: "Budding yeast · S288C",
};
export const libraryEntries = new Map([
  [
    "hg38",
    {
      id: "hg38",
      name: "Human",
      group: "Animals",
      scientific: "Homo sapiens",
      chromosomes: ["chr1"],
      previewStart: 10000,
    },
  ],
  [
    "sacCer3",
    {
      id: "sacCer3",
      name: "Budding yeast",
      group: "Fungi",
      scientific: "Saccharomyces cerevisiae",
      chromosomes: ["chrI"],
      previewStart: 0,
    },
  ],
]);
let libraryRequest;
export function loadLibrary() {
  libraryRequest ??= fetch("./data/library.json")
    .then(async (response) => {
      if (!response.ok) throw new Error("Genome list unavailable.");
      const entries = await response.json();
      for (const entry of entries) {
        libraryEntries.set(entry.id, entry);
        assemblies[entry.id] = entry.name + " · " + entry.id;
      }
      return libraryEntries;
    })
    .catch((error) => {
      libraryRequest = null;
      throw error;
    });
  return libraryRequest;
}
export const palettes = {
  "Field notes": ["#d88056", "#649eae", "#94b882", "#e6c269", "#53625e"],
  Ultraviolet: ["#eb71aa", "#6cbcd3", "#a58ee8", "#edb773", "#53606a"],
  "High contrast": ["#ef7545", "#4095c4", "#e5ce48", "#9673b7", "#777777"],
};
export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const number = (n) => Math.round(n).toLocaleString("en-US");

const previews = new Map();
export function referencePreview(id) {
  if (!previews.has(id)) {
    const request = fetch("./data/" + id + "/preview.txt")
      .then(async (response) => {
        if (!response.ok) throw new Error("Preview unavailable.");
        const bases = (await response.text()).trim();
        if (!/^[TCAGN]{488}$/.test(bases)) throw new Error("Invalid preview.");
        return bases;
      })
      .catch((error) => {
        previews.delete(id);
        throw error;
      });
    previews.set(id, request);
  }
  return previews.get(id);
}

async function file(url, options, size, expectedRange) {
  const response = await fetch(url, options);
  if (!response.ok)
    throw new Error("Reference data unavailable. Retry this view.");
  if (
    expectedRange &&
    (response.status !== 206 ||
      response.headers.get("Content-Range") !== expectedRange.contentRange ||
      response.headers.get("ETag") !== expectedRange.etag)
  ) {
    await response.body?.cancel();
    throw new Error(
      "The mirror returned an unexpected reference version or byte range.",
    );
  }
  const data = new Uint8Array(await response.arrayBuffer());
  if (size !== undefined && data.length !== size)
    throw new Error("Incomplete reference block. Retry this view.");
  return data;
}
const catalogs = new Map();
export async function catalog(id) {
  if (!Object.hasOwn(assemblies, id)) await loadLibrary();
  if (!Object.hasOwn(assemblies, id))
    throw new Error("Unknown reference assembly.");
  if (catalogs.has(id)) return remember(catalogs, id, catalogs.get(id), 4);
  const path = "./data/" + id + "/";
  const result = Promise.all([
    fetch(path + "index.json").then((r) => {
      if (!r.ok) throw new Error("Cannot load the chromosome index.");
      return r.json();
    }),
    file(path + "overview.freq"),
  ])
    .then(([meta, overview]) => {
      const entry = libraryEntries.get(id);
      for (const c of meta.chromosomes) {
        if (entry?.labels?.[c.name]) c.label = entry.labels[c.name];
        c.coarse = overview.subarray(
          c.overview,
          c.overview + 4 * Math.ceil(c.length / COARSE),
        );
      }
      return {
        ...meta,
        path,
        unit: entry?.unit || "chromosome",
        scope: entry?.scope || "",
        rna: !!entry?.rna,
      };
    })
    .catch((e) => {
      if (catalogs.get(id) === result) catalogs.delete(id);
      throw e;
    });
  return remember(catalogs, id, result, 4);
}
const blocks = new Map();
const fineCache = new Map();
function remember(map, key, value, capacity) {
  map.delete(key);
  map.set(key, value);
  if (map.size > capacity) map.delete(map.keys().next().value);
  return value;
}
export async function frequencies(ref, c, signal) {
  const key = ref.id + c.name;
  if (fineCache.has(key))
    return remember(fineCache, key, fineCache.get(key), 4);
  return remember(
    fineCache,
    key,
    await file(
      ref.path + c.name + ".freq",
      { signal },
      4 * Math.ceil(c.length / FINE),
    ),
    4,
  );
}
async function block(ref, c, i, signal) {
  const key = ref.id + c.name + "/" + i;
  if (blocks.has(key)) return remember(blocks, key, blocks.get(key), 24);
  const start = i * BLOCK,
    bytes = Math.ceil(Math.min(BLOCK, c.length - start) / 4);
  const interior = ref.id !== "sacCer3" && i > 0 && start + BLOCK < c.length;
  let raw;
  if (ref.remote && (ref.id !== "hg38" || interior)) {
    const first = c.offset + start / 4,
      last = first + bytes - 1;
    raw = await file(
      ref.remote.url,
      { signal, headers: { Range: "bytes=" + first + "-" + last } },
      bytes,
      {
        contentRange: "bytes " + first + "-" + last + "/" + ref.remote.size,
        etag: ref.remote.etag,
      },
    );
  } else {
    const path = interior
      ? "blocks/" + c.name + "/" + i + ".dna"
      : c.name + "-" + i + ".dna";
    raw = await file(ref.path + path, { signal }, bytes);
  }
  const len = Math.min(BLOCK, c.length - start),
    decoded = new Uint8Array(len);
  for (let j = 0; j < len; j++)
    decoded[j] = (raw[j >> 2] >> (6 - 2 * (j % 4))) & 3;
  for (const [a, b] of c.gaps) {
    if (a >= start + len) break;
    if (b > start)
      decoded.fill(4, Math.max(0, a - start), Math.min(len, b - start));
  }
  return remember(blocks, key, decoded, 24);
}
export async function sequence(ref, c, start, end, signal) {
  start = clamp(Math.floor(start), 0, c.length);
  end = clamp(Math.ceil(end), start, c.length);
  if (end - start > 5 * BLOCK)
    throw new Error("Sequence window exceeds the detail budget.");
  const first = Math.floor(start / BLOCK),
    last = Math.ceil(end / BLOCK),
    parts = [];
  for (let i = first; i < last; i++) parts.push(block(ref, c, i, signal));
  const result = new Uint8Array(end - start);
  (await Promise.all(parts)).forEach((data, j) => {
    const offset = (first + j) * BLOCK;
    result.set(
      data.subarray(
        Math.max(0, start - offset),
        Math.min(data.length, end - offset),
      ),
      Math.max(0, offset - start),
    );
  });
  return result;
}
export function parsePosition(input, chromosomes) {
  const m = /^([^:\s]+)(?::([\d,]+)(?:[-–]([\d,]+))?)?$/i.exec(input.trim());
  if (!m) throw new Error("Enter a sequence name, a position, or an interval.");
  const norm = (s) => s.replace(/^chr/i, "").toLowerCase();
  const c = chromosomes.find(
    (v) =>
      norm(v.name) === norm(m[1]) || (v.label && norm(v.label) === norm(m[1])),
  );
  if (!c)
    throw new Error("This chromosome is absent from the selected assembly.");
  if (!m[2]) return { c, start: 0, end: c.length };
  const parse = (s) => {
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s))
      throw new Error("Check the digit grouping in the coordinate.");
    return Number(s.replaceAll(",", ""));
  };
  const start = parse(m[2]) - 1,
    end = m[3] ? parse(m[3]) : start + 1;
  if (start < 0 || end <= start || end > c.length)
    throw new Error(
      "Enter an interval between 1 and " + number(c.length) + ".",
    );
  return { c, start, end };
}
export function motifMask(data, motif) {
  const out = new Uint8Array(data.length);
  if (!motif) return out;
  const pattern = Array.from(motif, (b) => BASES.indexOf(b));
  for (let i = 0; i <= data.length - pattern.length; i++) {
    let j = 0;
    while (j < pattern.length && data[i + j] === pattern[j]) j++;
    if (j === pattern.length) out.fill(1, i, i + j);
  }
  return out;
}
