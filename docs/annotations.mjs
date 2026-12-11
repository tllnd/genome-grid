export function union(ranges) {
  const result = [];
  for (const [start, end] of ranges.sort((a, b) => a[0] - b[0])) {
    const last = result.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else result.push([start, end]);
  }
  return result;
}

const canonical = (name) => name.toLowerCase().replace(/^chr/, "").replace(/^mt$/, "m");
const assemblyKey = (name) => name.toLowerCase().replace(
  /^(?:hg38|grch38(?:\.p\d+)?|gcf_000001405\.(?:2[6-9]|3[0-9]|40)|gca_000001405\.(?:1[5-9]|2[0-9]))$/,
  "hg38",
).replace(/^grcm39$/, "mm39");
const assemblyNames = /\b(?:GC[AF]_\d+\.\d+|GRCh\d+(?:\.p\d+)?|GRCm\d+(?:\.p\d+)?|hg\d+|mm\d+)\b/gi;

function attributes(text, gff) {
  if (!gff) return Object.fromEntries(Array.from(text.matchAll(/(?:^|;)\s*([\w.-]+)\s+(?:"([^"]*)"|([^;\s]+))/g),
    ([, field, quoted, raw]) => [field, quoted ?? raw]));
  return Object.fromEntries(text.split(";").filter((field) => field.includes("=")).map((field) => {
    const i = field.indexOf("=");
    return [field.slice(0, i), field.slice(i + 1)];
  }));
}
const decode = (value) => {
  try { return decodeURIComponent(value); } catch { return value; }
};

export async function parseAnnotations(lines, ref, aliases = {}) {
  const names = new Map(ref.chromosomes.flatMap((c) => [c.name, c.label, ...Object.keys(aliases).filter((a) => aliases[a] === c.name)]
    .filter(Boolean).map((name) => [canonical(name), c])));
  const byChrom = new Map();
  const declared = new Set();
  let fasta = false;

  for await (const row of lines) {
    if (row.startsWith("##FASTA")) { fasta = true; continue; }
    if (fasta) break;
    if (row.startsWith("#")) {
      if (/^#+!?\s*(?:genome-(?:build|version)|assembly|description)\b/i.test(row))
        for (const name of row.match(assemblyNames) ?? []) declared.add(name);
      const region = /^##sequence-region\s+(\S+)\s+(\d+)\s+(\d+)/.exec(row);
      const chrom = region && names.get(canonical(region[1]));
      if (chrom && Number(region[3]) > chrom.length)
        throw new Error("Annotation sequence length exceeds " + chrom.name + " in this assembly.");
      continue;
    }
    if (!row.trim()) continue;
    const [seq, , type, lo, hi, , , , raw] = row.split("\t");
    const chrom = names.get(canonical(seq));
    if (!chrom || !raw) continue;
    const isGene = /(?:^|_)gene$|^pseudogene$/i.test(type);
    const cds = type === "CDS";
    const gff = /(?:^|;)\s*[\w.-]+=/.test(raw);
    if (!gff && !isGene && !cds && type !== "transcript" && type !== "exon") continue;
    const start = Number(lo) - 1, end = Number(hi);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        start < 0 || start >= end || end > chrom.length)
      throw new Error("An annotation interval lies outside " + chrom.name + ".");
    const fields = attributes(raw, gff);
    const id = gff ? fields.ID && decode(fields.ID) : fields.gene_id;
    if (!gff && !id) continue;
    if (!byChrom.has(chrom.name))
      byChrom.set(chrom.name, { genes: new Map(), parents: new Map(), segments: [] });
    const { genes, parents, segments } = byChrom.get(chrom.name);
    const parent = fields.Parent?.split(",").map(decode) ?? [];
    if (gff) {
      if (id && parent.length) parents.set(id, parent);
      if (cds) segments.push([start, end, parent]);
      if (!isGene || !id) continue;
    }
    const label = gff ? decode(fields.gene || fields.Name || id) : fields.gene_name || id;
    const old = genes.get(id);
    if (isGene || !old) genes.set(id, { start, end, label, explicit: isGene, cds: old?.cds ?? [] });
    else if (!old.explicit) {
      old.start = Math.min(old.start, start);
      old.end = Math.max(old.end, end);
    }
    if (!gff && cds) genes.get(id).cds.push([start, end]);
  }

  for (const name of declared)
    if (assemblyKey(name) !== assemblyKey(ref.id))
      throw new Error("Annotation declares " + name + ", while the viewer uses " + ref.id + ".");

  const chromosomes = {};
  for (const name of [...byChrom.keys()].sort()) {
    const { genes, parents, segments } = byChrom.get(name);
    const ancestry = new Map();
    function geneParents(id, visited = new Set()) {
      if (genes.has(id)) return [id];
      if (visited.has(id)) return [];
      if (!ancestry.has(id)) {
        const next = new Set(visited).add(id);
        ancestry.set(id, (parents.get(id) ?? []).flatMap((p) => geneParents(p, next)));
      }
      return ancestry.get(id);
    }
    for (const [start, end, parent] of segments)
      for (const id of new Set(parent.flatMap((p) => geneParents(p))))
        genes.get(id).cds.push([start, end]);
    const records = Array.from(genes, ([id, g]) =>
      [g.start, g.end, id, g.label, union(g.cds).flat()])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]));
    if (records.length) chromosomes[name] = records;
  }
  if (!Object.keys(chromosomes).length) throw new Error("No genes match the sequences in this assembly.");
  return { chromosomes, verified: declared.size > 0 };
}

function upperBound(items, position, key) {
  let a = 0, b = items.length;
  while (a < b) {
    const m = (a + b) >>> 1;
    if (key(items[m]) <= position) a = m + 1;
    else b = m;
  }
  return a;
}

export function geneIndex(records) {
  let end = 0;
  const ends = records.map((gene) => end = Math.max(end, gene[1]));
  function* overlapping(start, end) {
    if (start >= end) return;
    const first = upperBound(ends, start, (bp) => bp);
    const last = upperBound(records, end - 1, (gene) => gene[0]);
    for (let i = first; i < last; i++) {
      const gene = records[i];
      if (gene[1] > start) yield gene;
    }
  }
  function at(position) {
    const inside = Array.from(overlapping(position, position + 1), (gene) => ({
      gene,
      inCds: upperBound(gene[4], position, (bp) => bp) % 2 === 1,
    }));
    if (inside.length) {
      inside.sort((a, b) => Number(b.inCds) - Number(a.inCds) ||
        (a.gene[1] - a.gene[0]) - (b.gene[1] - b.gene[0]) ||
        a.gene[2].localeCompare(b.gene[2]));
      return { inside };
    }
    const next = upperBound(records, position, (gene) => gene[0]);
    const left = next ? records[upperBound(ends, ends[next - 1] - 1, (bp) => bp)] : undefined;
    const right = records[next];
    const leftDistance = left ? position - left[1] + 1 : Infinity;
    const rightDistance = right ? right[0] - position : Infinity;
    const distance = Math.min(leftDistance, rightDistance);
    return { inside, distance, nearest: [
      ...(leftDistance === distance && left ? [left] : []),
      ...(rightDistance === distance && right ? [right] : []),
    ] };
  }
  return Object.assign(at, { overlapping });
}
