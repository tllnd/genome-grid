# Genome Grid

Choose **Browse genomes** to search 38 assemblies by species, group, or assembly ID. Choose a palette and press Enter to open the arena, or select the palette preview to visit its exact interval.

The arena starts with the **Afterglow** palette. **Field notes** and the other palettes remain available under **Color scheme**. Hover over a panel to see the coordinate a click will open and the full sequence length in the bottom bar. Click or tap the label below a panel to fit the whole sequence. The arena adjusts the rows to the screen and compresses the range of panel sizes to keep short sequences easy to select. Use the displayed lengths to compare sizes.

Use **Soundtrack** on the launch screen or in the arena inspector to play Test Shot Starfish’s SpaceX webcast music or Daft Punk’s *TRON: Legacy*. Choose **Paste YouTube link…** to play your own video or playlist. Shared timestamps set the starting point. The adjacent button starts or stops the stream. Use the YouTube player to pause and resume at the same point.

**DNA Keys**, the default soundtrack, generates stereo audio from the reference. The default 120 BPM plays two bases per second. A plays C4, T plays E4, G plays G4, C plays A4 and N gives a rest. A low pad enters every fourth beat and a stereo echo trails the melody. The opening screen and arena use the assembly’s preview. Approaching a chromosome or moving through the matrix moves the starting coordinate. The melody wraps inside a selected interval. Adjust **Tempo** while playing or before exporting a flight. Warp temporarily plays from the positions being traversed at 360 BPM.

The nucleotide pitches and pad harmonics are adapted from *Gene Arukah* by Md. Ismiel Hossen Abir / Kore Amitz. [Pinned source](https://github.com/kore-amitz/Gene-Arukah/blob/d556ce7eacb5e9e557b74c2d2a6ffc318238a1a5/sequence.js) · [MIT license](docs/vendor/Gene-Arukah-LICENSE.txt)

Scroll over a chromosome or spread two fingers over it. As its panel fills the view, the inspector selects it and the same gesture carries you down to individual bases. Reverse the gesture to fly back out. The coordinate field accepts a displayed chromosome label or sequence accession, optionally followed by a one-based position or interval.

**Minimap** shows the full sequence along a color strip above the matrix on desktop and below it on phones. The outline spans the visible rows and the white marker follows the center position. Tap or drag the strip to jump at the current zoom. From Fit, the first jump also zooms in. With the strip focused, arrow keys move about 1% of the sequence. Toggle it with the map button or **M**. It starts on and the browser remembers your choice. Full screen and video exports omit the strip.

**Tilt to pan** is optional on touch devices. Open the site over HTTPS on your phone, hold it at a comfortable angle and tap the button in the inspector. Allow motion access if prompted. Tilt to steer in the arena or pan a zoomed matrix, then return to the resting angle to stop. Pinch controls zoom. **Recenter** sets a new resting angle. **Stop tilt**, leaving the viewer, or hiding the tab turns the sensor off. The viewer uses relative device orientation locally and does not store readings. If motion is unavailable, drag and pinch still work.

Move through the matrix with **WASD** or the arrow keys. Tap to move one cell or hold to pan at 12 cells per second. Add **Shift** to travel 1,000 times faster. Use **Q/E** to decrease or increase the cells per row and **Z/C** to lower or raise the DNA Keys tempo by 5 BPM. Press **F** or select **Full screen** to explore with the soundtrack playing. Press **Esc** to restore the interface. A playing YouTube embed stays visible in the corner. [YouTube player requirements](https://developers.google.com/youtube/terms/required-minimum-functionality)

## Explorer mode

For a first flight, select **Human → chr1**, click **Fit**, and zoom below the centromere near the lower-right of the matrix. At one base per cell, enable **Explorer mode** to count distinct positions as they are drawn, including displayed N cells and clipped rows. The denominator covers the sequences available in the viewer. While Explorer is active, its progress appears at the top of the inspector and in a compact fullscreen overlay. The position bar shows the current coordinate and the one-based, inclusive range of genes at the view center. It marks coding segments and keeps a discovered gene’s range visible while you pan around it. Between genes it can show the nearest gene and distance. Enable **Discovery chime** to hear a short tone the first time you find each gene.

Human starts with GENCODE 49 for GRCh38.p14. The viewer fetches one compact index per chromosome as you visit it. To use a different annotation set, open **Gene annotations** and upload a GTF or GFF3, optionally gzip-compressed. The viewer checks declared assembly IDs, recognized sequence names and bounds. Files with no assembly ID are marked as such. The upload, base coverage, and discoveries persist locally in the browser. Gene counts use the active annotation set, including loaded and as-yet unvisited sequences in the viewer. [GENCODE release 49](https://www.gencodegenes.org/human/release_49.html) · [GENCODE GTF format](https://www.gencodegenes.org/pages/data_format.html) · [NCBI GFF3 format](https://www.ncbi.nlm.nih.gov/datasets/docs/v2/reference-docs/file-formats/annotation-files/about-ncbi-gff3/)

Rebuild the bundled indexes with `node tools/index-annotations.mjs gencode.v49.annotation.gtf.gz chromAlias.txt.gz`. [UCSC hg38 chromosome aliases](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/database/chromAlias.txt.gz)

## Experimental second voice

The **Sequence spectrum** in the inspector shows Fourier power for A, C, G, and T plus their combined power over a 256-base window. The horizontal axis is in cycles per base. A peak near 0.33 corresponds to a period of about three bases. The plotted interval follows the view even with the soundtrack paused.

While DNA Keys is playing, enable **Second voice**, set its volume, and switch versions at the same locus. **A** turns the strongest peaks in the combined sequence spectrum into sustained pitches. **B** scores repeated bases at a fixed set of spacings after adjusting for base composition. Both use the same window and are independent of BPM. [Research on three-base periodicity](https://genome.cshlp.org/content/13/8/1930)

Open **Blind listening trial** to compare four chr1 intervals with shuffled copies that preserve base counts. Listen at 120 BPM and again at 180 BPM. The trial randomizes clip order, silences the live soundtrack during the trial, and reveals the intervals and scores after the last choice. Use one version for a full trial. The four examples include a tandem repeat, a transposon, a coding segment, and a noncoding RNA exon. [UCSC Simple Repeats](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=hg38&g=simpleRepeat) · [UCSC RepeatMasker](https://genome.ucsc.edu/cgi-bin/hgTrackUi?db=hg38&g=rmsk)

The Field guide includes an adjustable reconstruction of Paata Ivanisvili’s chromosome 1 stripe figure. It folds the forward strand of T2T-CHM13v2.0 chr1:123,986,888–124,109,287 into 360 rows of 340 bases. The bundled lossless image stores one base per pixel, so changing the width rewraps the same 122,400 bases. [Open the local figure](http://127.0.0.1:8786/chr1-fold.html) · [Author’s folding demonstration](https://paatai.github.io/vibe-projects/human-dna/index.html) · [Reference sequence at UCSC](https://api.genome.ucsc.edu/getData/sequence?genome=hs1;chrom=chr1;start=123986887;end=124109287)

## Run locally

From this directory, run `python3 -m http.server 8786 --bind 127.0.0.1 --directory docs` and open [the viewer](http://127.0.0.1:8786/). Any ordinary static HTTP server also works. The browser loads ES modules directly.

## Hosting

**GitHub Pages.** Put this project in a public GitHub repository. In Settings → Pages, choose **Deploy from a branch**, select the branch containing the site, and choose **/docs** as the source. The default URL is `https://OWNER.github.io/REPOSITORY/`. GitHub Free includes Pages for public repositories. [GitHub Pages documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages)

**Stellar or another static host.** Copy the contents of `docs/` into the chosen domain’s document root or into a subdirectory. Keep the `data/` tree intact. Serve the site over HTTPS for video export and clipboard access. The app uses relative URLs and fragment navigation, so a subdirectory works without URL rewrites. Flight paths are stored per browser and origin. Download a flight before moving to a different domain and open it on the new one.

### Sequence hosting

Visitors load only the chosen reference’s assets. The site serves composition summaries, preview snippets, human chromosome annotation indexes, the budding yeast reference, and the end blocks of each human chromosome. For human interior blocks and all 36 added references, the browser reads the public UCSC mirror on AWS S3. Each sequence request is at most 64 KiB and must match the expected byte range, object length, and ETag. [AWS dataset and attribution](https://registry.opendata.aws/ucsc-genome-browser/)

To serve all human sequence from Stellar, stage a copy of `docs/` and extract `local-data/hg38-self-host.zip` into it, replacing `data/hg38/index.json`. The ZIP adds roughly 770 MB of human interior blocks. Other references keep their existing sources. The ZIP is a local deployment artifact excluded from Git. The preparation command below can also build a same-origin copy of an individual reference with `-bundle`.

GitHub Pages has a published site size limit of 1 GB and a soft bandwidth limit of 100 GB per month. The small site with the AWS mirror keeps most sequence traffic off that allowance. A site you host yourself can also be fronted by a caching CDN. [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

## Reference data

The library includes 19 animals, four trees, four mushrooms, budding yeast, thale cress, a green alga, two bacteria, two archaea, two phages, and two yeast RNA viruses. The group filters include trees under Plants and phages under Viruses. The catalog records searchable names, displayed sequences, the twoBit URL, input digest, and expected AWS object version for each added assembly. [Catalog manifest](docs/data/library.json) · [GenArk catalog](https://hgdownload.soe.ucsc.edu/hubs/)

Human includes chromosomes 1–22, X, Y, and mitochondrial DNA. Budding yeast includes 17 reference sequences. For scaffold assemblies the inspector shows how much is represented, including the 24 longest sequences of shiitake and gray shag inkcap. Coordinates include unknown bases, start at one, and include both interval endpoints. Colors follow the forward sequence, with N marking unknown bases. The RNA references use the archive’s T notation for U.

Each chromosome has composition summaries at 65,536 and 1,024 bases. Each summary bin stores the frequency of T, C, A, and G, rounded to a byte per base type. The remaining fraction represents unknown bases. By default, the most abundant base sets the color and its margin over the next most abundant known base sets brightness. Enable blending on the home screen or in the inspector to weight the palette colors by the frequency of each base, including N. The browser remembers the choice and applies it to the arena, replays, and video exports. At intermediate scales several cells can share a summary. The scale in the viewer identifies that resolution. At base resolution the actual sequence controls each cell. For sequences up to 32,768 bases, the arena can show the individual base colors on the panel itself.

Exact bases are fetched in blocks of 262,144 bases (up to 64 KiB packed). The viewer restores unknown bases from the assembly’s gap intervals. Its memory cache holds up to 24 decoded blocks and four detailed chromosome summaries. The menu preview reads a separate 488-base text sample.

| Assembly | Preparation source | MD5 of input twoBit |
| --- | --- | --- |
| Human GRCh38 / hg38 | [AWS Open Data copy of UCSC’s hg38 twoBit](https://genome-browser.s3.us-east-1.amazonaws.com/gbdb/hg38/hg38.2bit) | `b8d9242d82c126839c02ede0b62aadf0` |
| S. cerevisiae S288C / sacCer3 | [UCSC sacCer3 distribution](https://hgdownload.soe.ucsc.edu/goldenPath/sacCer3/bigZips/) | `880201a7d1ec95c0185b0b4783c80411` |

UCSC Genome Browser Sequence and Annotations was accessed on December 10, 2026 from the [Registry of Open Data on AWS](https://registry.opendata.aws/ucsc-genome-browser/). The AWS and UCSC download files have different byte offsets. All 25 displayed human chromosomes were checked against the prior distribution for lengths, gap intervals, both composition summaries and the bundled endpoint blocks.

The assets in `docs/data/` are ready to serve. From the project root, use Go 1.21 or newer with a source file from the table or catalog manifest. The preparation tool checks the input digest before writing output. Use a fresh destination when changing hosting modes.

```sh
go run tools/prepare.go hg38 /path/to/aws-hg38.2bit docs/data/hg38
go run tools/prepare.go sacCer3 /path/to/sacCer3.2bit docs/data/sacCer3
go run tools/prepare.go GCF_932294415.1 /path/to/GCF_932294415.1.2bit docs/data/GCF_932294415.1
go run tools/prepare.go -bundle hg38 /path/to/aws-hg38.2bit /path/to/self-hosted-site/data/hg38
```

## Flights

Keyframes store the assembly, camera, chromosome, anchor, zoom, row width, palette, motif and selected interval. Saving partway through an approach preserves that point in the replay and exported video. Paths can be reordered, saved as JSON and reopened. Flights support up to 60 keyframes.

Add at least two keyframes, choose **MP4 (H.264)** or **WebM (VP8)** under **Video format**, then click **Export video**. **Up to 4K** renders at 3840 × 2160 when the browser supports it and falls back to 1920 × 1080. Choose **Full HD (1080p)** for a smaller file. Both sizes run at 30 fps and use variable bitrate encoding, targeting 60 Mbps for 4K and 20 Mbps for 1080p. Each clip can be up to two minutes long.

Select **DNA keys** to include the score generated along the flight, even when the preview is stopped. YouTube selections produce silent exports. Each frame waits for its reference data before encoding. Export runs locally and requires browser WebCodecs support for the selected codec.

Scored exports use a locally bundled subset of Mediabunny 1.66.6 by Vanilagy. Its unmodified source is included in the published npm archive. [Source distribution](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.6.tgz) · [Mozilla Public License 2.0](docs/vendor/Mediabunny-LICENSE.txt)

This FFmpeg command converts a previously exported WebM at its original resolution.

```sh
ffmpeg -i input.webm -c:v libx264 -crf 18 -pix_fmt yuv420p -movflags +faststart output.mp4
```

## Checks

Run `node --test tools/*.test.mjs` for catalog assets, sequence aliases, coordinate boundaries, masks, cross-block motifs, flight interpolation, the zoom threshold, independently sourced reference intervals, and MP4 sample tables. Run browser checks on the served page for interaction, external reference access, local storage and video playback.

On December 10, 2026, Chrome 155 on an M3 Pro MacBook Pro loaded a cold direct link to the human arena in 0.66 seconds at a 1920 × 1080 viewport with simulated 10 Mbps bandwidth and 80 ms latency. During a 125-frame arena camera movement, the median frame interval was 16.7 ms and the 95th percentile was 16.8 ms. These measurements cover the local static server and arena movement. These earlier timings predate the terminal menu and AWS mirror.

Browser acceptance included serving the app at a project subdirectory, a 32-base remote human interval checked against UCSC’s separate sequence endpoint, recovery after a server ignored a range request, reopening a deep link and a saved flight, and decoding all 300 frames of a 10-second 1080p WebM. Both prepared data directories reproduced byte for byte from the checksum-verified sources.

The revised terminal menu was exercised in Chrome at 1280 × 800 and 375 × 667. Checks covered keyboard genome selection, Enter to launch, palette changes, custom colors, help, and opening the preview interval. The browser matched the same independently verified 32 human bases using a live S3 range and a completely local pack. The local-mode jump made zero off-site requests.

Desktop Chrome checks covered live AWS reads for the 36 added references against a second twoBit decoder, wheel navigation into human chr7 and back, and video export from a mid-approach keyframe. Mobile Chrome touch emulation covered a two-finger pinch from the phiX174 arena to individual bases on a 390-pixel viewport.
