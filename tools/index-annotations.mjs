import { createReadStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import { parseAnnotations } from "../docs/annotations.mjs";

const [file, aliasFile] = process.argv.slice(2);
if (!file || !aliasFile) throw new Error("Usage: node tools/index-annotations.mjs annotation.gtf.gz chromAlias.txt.gz");
const root = new URL("../docs/data/hg38/", import.meta.url);
const ref = JSON.parse(await readFile(new URL("index.json", root)));
const input = (path) => path.endsWith(".gz") ? createReadStream(path).pipe(createGunzip()) : createReadStream(path);
const aliases = {};
for await (const row of createInterface({ input: input(aliasFile) })) {
  const [alias, chr] = row.split("\t");
  if (ref.chromosomes.some((c) => c.name === chr)) aliases[alias] = chr;
}
const { chromosomes, verified } = await parseAnnotations(createInterface({ input: input(file), crlfDelay: Infinity }), ref, aliases);
if (!verified) throw new Error("The bundled annotation must declare GRCh38.");
const folder = new URL("annotations/", root);
await mkdir(folder, { recursive: true });
const counts = {};
for (const [name, genes] of Object.entries(chromosomes)) {
  counts[name] = genes.length;
  await writeFile(new URL(name + ".json", folder), JSON.stringify(genes) + "\n");
}
await writeFile(new URL("index.json", folder), JSON.stringify({
  assembly: ref.id, name: "GENCODE 49 · GRCh38.p14", id: "gencode-49-grch38",
  source: "https://www.gencodegenes.org/human/release_49.html",
  counts, aliases,
}) + "\n");
