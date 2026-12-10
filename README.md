# Genome Grid

Explore reference genomes in color, from whole chromosomes down to a single DNA base. Select a genome and palette, then press Enter to open the arena. Select the small palette preview to open its exact interval.

## Run locally

From this directory, run `python3 -m http.server 8786 --bind 127.0.0.1 --directory docs` and open [the viewer](http://127.0.0.1:8786/). Any ordinary static HTTP server also works. The browser loads ES modules directly.

## Hosting

**GitHub Pages.** Put this project in a public GitHub repository. In Settings → Pages, choose **Deploy from a branch**, select the branch containing the site, and choose **/docs** as the source. The default URL is `https://OWNER.github.io/REPOSITORY/`. GitHub Free includes Pages for public repositories. [GitHub Pages documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)

**Stellar or another static host.** Copy the contents of `docs/` into the chosen domain’s document root or into a subdirectory. Keep the `data/` tree intact. Serve the site over HTTPS for video export and clipboard access. The app uses relative URLs and fragment navigation, so a subdirectory works without URL rewrites. Flight paths are stored per browser and origin. Download a flight before moving to a different domain and open it on the new one.

### Human sequence hosting

The default site is about 87 MB. It serves genome overviews, all yeast sequence, and the first and last human block of each chromosome. The remaining human blocks come directly from the public AWS Open Data S3 mirror. A browser requests at most 64 KiB per block. It checks the returned byte range, object length and ETag against the prepared index. A change to the mirror produces a load error. There is no automatic fallback to the university servers. [AWS dataset and attribution](https://registry.opendata.aws/ucsc-genome-browser/)

For fully self-hosted sequence on Stellar, stage a copy of `docs/` and extract `local-data/hg38-self-host.zip` into that copy. Allow it to replace `data/hg38/index.json`. Publish the staged directory. The ZIP adds the interior blocks and installs the local-only index. The resulting site is about 857 MB and works with an ordinary static server, including the local preview command. Visitors fetch only the blocks they explore. The ZIP is a local deployment artifact and is excluded from Git. To recreate a complete self-hosted data directory directly, use the preparation command below with `-bundle`.

GitHub Pages has a published site size limit of 1 GB and a soft bandwidth limit of 100 GB per month. The small site with the AWS mirror keeps most sequence traffic off that allowance. A site you host yourself can also be fronted by a caching CDN. [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

## Reference data

The site includes 25 named human reference sequences (chromosomes 1–22, X, Y, and mitochondrial DNA) from UCSC hg38 and 17 from budding yeast sacCer3. Chromosome lengths include unknown bases. Each color represents the uppercase forward-strand sequence. N is distinct from T even where the packed data uses the same two bits. Public coordinates start at one and include both endpoints.

Each chromosome has composition summaries at 65,536 and 1,024 bases. Each summary bin stores the frequency of T, C, A, and G, rounded to a byte per base type. The remaining fraction represents unknown bases. The most abundant base sets the color and its margin over the next most abundant known base sets brightness. At intermediate scales several cells can share a summary. The scale in the viewer identifies that resolution. At base resolution the actual sequence controls each cell. Chromosome panels have a minimum display size to keep small sequences selectable.

Exact bases are fetched in blocks of 262,144 bases (up to 64 KiB packed). The viewer restores unknown bases from the assembly’s gap intervals. Its memory cache holds up to 24 decoded blocks and four detailed chromosome summaries. The menu preview reads a separate 488-base text sample.

| Assembly | Preparation source | MD5 of input twoBit |
| --- | --- | --- |
| Human GRCh38 / hg38 | [AWS Open Data copy of UCSC’s hg38 twoBit](https://genome-browser.s3.us-east-1.amazonaws.com/gbdb/hg38/hg38.2bit) | `b8d9242d82c126839c02ede0b62aadf0` |
| S. cerevisiae S288C / sacCer3 | [UCSC sacCer3 distribution](https://hgdownload.soe.ucsc.edu/goldenPath/sacCer3/bigZips/) | `880201a7d1ec95c0185b0b4783c80411` |

UCSC Genome Browser Sequence and Annotations was accessed on December 10, 2026 from the [Registry of Open Data on AWS](https://registry.opendata.aws/ucsc-genome-browser/). The AWS and UCSC download files have different byte offsets. All 25 displayed human chromosomes were checked against the prior distribution for lengths, gap intervals, both composition summaries and the bundled endpoint blocks.

The assets in `docs/data/` are ready to serve. To reproduce them with Go 1.21 or newer, use the source files above. The preparation tool checks the input digest before writing output. Use a fresh destination when changing hosting modes.

```sh
go run tools/prepare.go hg38 /path/to/aws-hg38.2bit docs/data/hg38
go run tools/prepare.go sacCer3 /path/to/sacCer3.2bit docs/data/sacCer3
go run tools/prepare.go -bundle hg38 /path/to/aws-hg38.2bit /path/to/self-hosted-site/data/hg38
```

## Flights

Keyframes store the assembly, camera, chromosome, anchor, zoom, row width, palette, motif and selected interval. Paths can be reordered, saved as JSON and reopened. Video export renders each frame at 1920 × 1080 and 30 fps, waits for reference data, and writes a silent VP8 WebM. Export requires a browser with a WebCodecs VP8 encoder. Flights support 60 keyframes and video exports up to two minutes. Exports use the local browser.

## Checks

Run `node --test tools/reference.test.mjs` for coordinate boundaries, masks, cross-block motifs, flight interpolation and independently sourced reference intervals. Run browser checks on the served page for interaction, external reference access, local storage and video playback.

On December 10, 2026, Chrome 155 on an M3 Pro MacBook Pro loaded a cold direct link to the human arena in 0.66 seconds at a 1920 × 1080 viewport with simulated 10 Mbps bandwidth and 80 ms latency. During a 125-frame arena camera movement, the median frame interval was 16.7 ms and the 95th percentile was 16.8 ms. These measurements cover the local static server and arena movement. These earlier timings predate the terminal menu and AWS mirror.

Browser acceptance included serving the app at a project subdirectory, a 32-base remote human interval checked against UCSC’s separate sequence endpoint, recovery after a server ignored a range request, reopening a deep link and a saved flight, and decoding all 300 frames of a 10-second 1080p WebM. Both prepared data directories reproduced byte for byte from the checksum-verified sources.

The revised terminal menu was exercised in Chrome at 1280 × 800 and 375 × 667. Checks covered keyboard genome selection, Enter to launch, palette changes, custom colors, help, and opening the preview interval. The browser matched the same independently verified 32 human bases using a live S3 range and a completely local pack. The local-mode jump made zero off-site requests.
