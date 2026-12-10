// Rebuild the static reference assets from a UCSC version-0 twoBit file.
package main

import (
	"crypto/md5"
	"encoding/binary"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"math"
	"os"
	"path/filepath"
)

const block = 262144
const fine = 1024
const coarse = 65536

type chromosome struct {
	Name     string   `json:"name"`
	Length   int      `json:"length"`
	Offset   int64    `json:"offset"`
	Gaps     [][2]int `json:"gaps"`
	Overview int      `json:"overview"`
}
type mirror struct {
	URL  string `json:"url"`
	ETag string `json:"etag"`
	Size int64  `json:"size"`
}
type libraryEntry struct {
	ID           string   `json:"id"`
	MD5          string   `json:"md5"`
	Chromosomes  []string `json:"chromosomes"`
	PreviewStart int      `json:"previewStart"`
	Mirror       mirror   `json:"mirror"`
}
type assembly struct {
	ID          string       `json:"id"`
	Remote      *mirror      `json:"remote,omitempty"`
	Chromosomes []chromosome `json:"chromosomes"`
}

func check(err error) {
	if err != nil {
		panic(err)
	}
}
func put(path string, data []byte) { check(os.WriteFile(path, data, 0644)) }

func main() {
	bundle := flag.Bool("bundle", false, "include every exact sequence block for same-origin hosting")
	flag.Parse()
	if flag.NArg() != 3 {
		panic("usage: go run tools/prepare.go [-bundle] assembly-id input.2bit output-dir")
	}
	id, dest := flag.Arg(0), flag.Arg(2)
	names := []string{}
	var source *mirror
	var digest string
	previewStart := 0
	switch id {
	case "hg38":
		digest = "b8d9242d82c126839c02ede0b62aadf0"
		previewStart = 10000
		source = &mirror{URL: "https://genome-browser.s3.us-east-1.amazonaws.com/gbdb/hg38/hg38.2bit", ETag: `"7eda1d4c8dac797a97e4b5b3e7f5b222-103"`, Size: 858834901}
		for i := 1; i <= 22; i++ {
			names = append(names, fmt.Sprintf("chr%d", i))
		}
		names = append(names, "chrX", "chrY", "chrM")
	case "sacCer3":
		digest = "880201a7d1ec95c0185b0b4783c80411"
		for _, s := range []string{"I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "M"} {
			names = append(names, "chr"+s)
		}
	default:
		entries, err := os.ReadFile("docs/data/library.json")
		check(err)
		var library []libraryEntry
		check(json.Unmarshal(entries, &library))
		for _, entry := range library {
			if entry.ID == id {
				names = entry.Chromosomes
				digest = entry.MD5
				previewStart = entry.PreviewStart
				source = &entry.Mirror
				break
			}
		}
		if len(names) == 0 {
			panic("unknown assembly")
		}
	}
	f, err := os.Open(flag.Arg(1))
	check(err)
	defer f.Close()
	// Offsets in the published index must refer to these exact source bytes.
	hash := md5.New()
	_, err = io.Copy(hash, f)
	check(err)
	if fmt.Sprintf("%x", hash.Sum(nil)) != digest {
		panic("source checksum does not match the UCSC distribution")
	}
	_, err = f.Seek(0, io.SeekStart)
	check(err)
	var order binary.ByteOrder = binary.BigEndian
	bytes := func(n int) []byte {
		b := make([]byte, n)
		_, err := io.ReadFull(f, b)
		check(err)
		return b
	}
	magic := bytes(4)
	if order.Uint32(magic) != 0x1A412743 {
		order = binary.LittleEndian
	}
	if order.Uint32(magic) != 0x1A412743 {
		panic("invalid twoBit signature")
	}
	word := func() int { return int(order.Uint32(bytes(4))) }
	if word() != 0 {
		panic("unsupported version")
	}
	count := word()
	word()
	index := map[string]int{}
	for i := 0; i < count; i++ {
		name := string(bytes(int(bytes(1)[0])))
		index[name] = word()
	}
	out := assembly{ID: id}
	if !*bundle {
		out.Remote = source
	}
	check(os.MkdirAll(dest, 0755))
	var overview []byte
	for _, name := range names {
		offset, ok := index[name]
		if !ok {
			panic("missing " + name)
		}
		_, err = f.Seek(int64(offset), io.SeekStart)
		check(err)
		c := chromosome{Name: name, Length: word(), Overview: len(overview), Gaps: [][2]int{}}
		n := word()
		starts := make([]int, n)
		for i := range starts {
			starts[i] = word()
		}
		for _, start := range starts {
			c.Gaps = append(c.Gaps, [2]int{start, start + word()})
		}
		masks := word()
		c.Offset, err = f.Seek(int64(8*masks+4), io.SeekCurrent)
		check(err)
		packed := bytes((c.Length + 3) / 4)
		detail := make([]byte, 0, 4*((c.Length+fine-1)/fine))
		var coarseCounts [4]int
		gapIndex := 0
		for start := 0; start < c.Length; start += fine {
			end := min(start+fine, c.Length)
			var counts [4]int
			for pos := start; pos < end; pos++ {
				for gapIndex < len(c.Gaps) && pos >= c.Gaps[gapIndex][1] {
					gapIndex++
				}
				if gapIndex < len(c.Gaps) && pos >= c.Gaps[gapIndex][0] {
					pos = min(end, c.Gaps[gapIndex][1]) - 1
					continue
				}
				code := (packed[pos/4] >> uint(6-2*(pos%4))) & 3
				counts[code]++
			}
			for i, v := range counts {
				detail = append(detail, byte(math.Round(255*float64(v)/float64(end-start))))
				coarseCounts[i] += v
			}
			if end%coarse == 0 || end == c.Length {
				width := (end-1)%coarse + 1
				for _, v := range coarseCounts {
					overview = append(overview, byte(math.Round(255*float64(v)/float64(width))))
				}
				coarseCounts = [4]int{}
			}
		}
		put(filepath.Join(dest, name+".freq"), detail)
		if name == names[0] {
			start := previewStart
			preview := make([]byte, 61*8)
			for i := range preview {
				pos := start + i
				preview[i] = "TCAG"[(packed[pos/4]>>uint(6-2*(pos%4)))&3]
				for _, gap := range c.Gaps {
					if gap[0] > pos {
						break
					}
					if pos < gap[1] {
						preview[i] = 'N'
						break
					}
				}
			}
			put(filepath.Join(dest, "preview.txt"), append(preview, '\n'))
		}
		for start := 0; start < c.Length; start += block {
			file := filepath.Join(dest, fmt.Sprintf("%s-%d.dna", name, start/block))
			if source != nil && id != "hg38" && !*bundle {
				break
			}
			if source != nil && start != 0 && start+block < c.Length {
				if !*bundle {
					continue
				}
				dir := filepath.Join(dest, "blocks", name)
				if start == block {
					check(os.MkdirAll(dir, 0755))
				}
				file = filepath.Join(dir, fmt.Sprintf("%d.dna", start/block))
			}
			put(file, packed[start/4:min((start+block)/4, len(packed))])
		}
		out.Chromosomes = append(out.Chromosomes, c)
	}
	b, err := json.Marshal(out)
	check(err)
	put(filepath.Join(dest, "index.json"), b)
	put(filepath.Join(dest, "overview.freq"), overview)
}
