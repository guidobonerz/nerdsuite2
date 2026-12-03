package mimic

// The machines added with mimic's later ones: the ZX Spectrum, the MSX, the TI-99/4A, the IMSAI 8080, the
// TRS-80, the BBC Micro and the MEGA65 - their keyboards, the files they load, the ROM folder mimic is told.
// The flows with the real mimic need MIMIC_TEST=1 and the machines' ROMs (mimic's own folder, ~/.mimic/roms).

import (
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestCmdBlocks(t *testing.T) {
	// two load blocks and the entry, as outputs.js trs80Cmd writes them
	cmd := []byte{0x01, 0x05, 0x00, 0x70, 1, 2, 3, 0x05, 0x02, 'H', 'I', 0x01, 0x03, 0x10, 0x70, 9, 0x02, 0x02, 0x01, 0x70}
	blocks, entry, err := cmdBlocks(cmd)
	if err != nil || len(blocks) != 2 || entry != 0x7001 {
		t.Fatalf("%v %v %x", blocks, err, entry)
	}
	if blocks[0].at != 0x7000 || string(blocks[0].data) != "\x01\x02\x03" || blocks[1].at != 0x7010 || len(blocks[1].data) != 1 {
		t.Errorf("blocks: %+v", blocks)
	}
	// a block of 256 bytes: its length byte is 2 (258 with the address)
	big := append([]byte{0x01, 0x02, 0x00, 0x60}, make([]byte, 256)...)
	blocks, entry, err = cmdBlocks(big)
	if err != nil || len(blocks) != 1 || len(blocks[0].data) != 256 || entry != 0x6000 {
		t.Errorf("a full block: %v %v %x", len(blocks), err, entry)
	}
	if _, _, err := cmdBlocks([]byte{0x02, 0x02, 0x00, 0x70}); err == nil {
		t.Error("a file without code is no program")
	}
	if _, _, err := cmdBlocks([]byte{0x01, 0x09, 0x00, 0x70, 1}); err == nil {
		t.Error("a block cut short")
	}
}

// keysOf: the key events of a text as (key, down) pairs
func keysOf(kb *keyboard, text string) [][2]int {
	var out [][2]int
	for _, e := range kb.typed(text) {
		ev := e.(map[string]any)["event"].(map[string]any)
		down := 0
		if ev["down"].(bool) {
			down = 1
		}
		out = append(out, [2]int{ev["key"].(int), down})
	}
	return out
}

func TestNewKeyboards(t *testing.T) {
	eq := func(name string, got, want [][2]int) {
		t.Helper()
		if fmt.Sprint(got) != fmt.Sprint(want) {
			t.Errorf("%s: %v, want %v", name, got, want)
		}
	}
	// the ZX Spectrum: J is LOAD, the quote SYMBOL SHIFT (36) + P (25), ENTER 30
	eq("spectrum", keysOf(keyboards["spectrum"], "J\"\r"), [][2]int{{33, 1}, {33, 0}, {36, 1}, {25, 1}, {25, 0}, {36, 0}, {30, 1}, {30, 0}})
	// the MSX: a small letter as it is, a capital with SHIFT (48); 1 is key 1, RETURN row 7 bit 7
	eq("msx", keysOf(keyboards["msx"], "aA1\r"), [][2]int{{22, 1}, {22, 0}, {48, 1}, {22, 1}, {22, 0}, {48, 0}, {1, 1}, {1, 0}, {63, 1}, {63, 0}})
	// the BBC Micro: CAPS LOCK is on - a capital as it is, a small letter with SHIFT (0); & is SHIFT + 6
	eq("bbc", keysOf(keyboards["bbc"], "Aa&"), [][2]int{{0x41, 1}, {0x41, 0}, {0, 1}, {0x41, 1}, {0x41, 0}, {0, 0}, {0, 1}, {0x34, 1}, {0x34, 0}, {0, 0}})
	// the TRS-80: / is row 5 bit 7, ENTER row 6 bit 0, = SHIFT (56) + -
	eq("trs80", keysOf(keyboards["trs80"], "/=\r"), [][2]int{{47, 1}, {47, 0}, {56, 1}, {45, 1}, {45, 0}, {56, 0}, {48, 1}, {48, 0}})
	// the TI-99/4A: the quote is FCTN (4) + P (42), - SHIFT (5) + /, 2 is column 1 row 4
	eq("ti99", keysOf(keyboards["ti99"], "\"-2"), [][2]int{{4, 1}, {42, 1}, {42, 0}, {4, 0}, {5, 1}, {40, 1}, {40, 0}, {5, 0}, {12, 1}, {12, 0}})
	// the MEGA65: S, Y, SPACE, 8, RETURN of the C65 matrix (column * 8 + row)
	eq("mega65", keysOf(keyboards["mega65"], "SY 8\r"), [][2]int{{13, 1}, {13, 0}, {25, 1}, {25, 0}, {60, 1}, {60, 0}, {27, 1}, {27, 0}, {1, 1}, {1, 0}})
	if text, _ := bootText("trs80", "3"); text != "\r\r" {
		t.Errorf("the Model III: %q", text)
	}
	if text, _ := bootText("c64", ""); text != "" {
		t.Errorf("the C64 types nothing: %q", text)
	}
	for _, m := range []string{"spectrum", "msx", "ti99", "trs80", "bbc", "mega65", "imsai", "channelf"} {
		if !knownMachine(m) {
			t.Errorf("%s is a machine of mimic", m)
		}
	}
	if !Runs("trs80") || !Runs("bbc") || !Runs("mega65") || Runs("spectrum") {
		t.Error("Runs: the TRS-80, the BBC Micro and the MEGA65 have other emulators too, the Spectrum has mimic only")
	}
}

// TestRomDirFor: the ROM folder next to mimic is named when it holds the machine's ROMs - else the user's own
// (EMU_ROM_DIR) is left to mimic, when that one has them
func TestRomDirFor(t *testing.T) {
	dir := t.TempDir()
	exe := filepath.Join(dir, "mimic.exe")
	roms := filepath.Join(dir, "roms")
	os.MkdirAll(filepath.Join(roms, "c64"), 0o755)
	os.WriteFile(filepath.Join(roms, "c64", "kernal.bin"), []byte{1}, 0o644)
	os.MkdirAll(filepath.Join(roms, "mega65"), 0o755) // empty: no ROM there
	own := t.TempDir()
	os.MkdirAll(filepath.Join(own, "mega65"), 0o755)
	os.WriteFile(filepath.Join(own, "mega65", "mega65.rom"), []byte{1}, 0o644)
	os.MkdirAll(filepath.Join(own, "sinclair"), 0o755)
	os.WriteFile(filepath.Join(own, "sinclair", "48.rom"), []byte{1}, 0o644)
	t.Setenv("EMU_ROM_DIR", own)
	if got := romDirFor(exe, "c64"); got != roms {
		t.Errorf("c64: %q", got)
	}
	if got := romDirFor(exe, "mega65"); got != "" {
		t.Errorf("the MEGA65's ROM is in the user's folder: %q", got)
	}
	if got := romDirFor(exe, "spectrum"); got != "" {
		t.Errorf("the Spectrum's ROM is in the user's folder (sinclair): %q", got)
	}
	if got := romDirFor(exe, "nes"); got != roms {
		t.Errorf("a machine without ROMs: the folder next to mimic, %q", got)
	}
	if got := romDirFor(filepath.Join(t.TempDir(), "mimic.exe"), "c64"); got != "" {
		t.Errorf("no folder next to mimic: %q", got)
	}
}

// tapBlock: a block of a .TAP file
func tapBlock(flag byte, data []byte) []byte {
	out := []byte{byte(len(data) + 2), byte((len(data) + 2) >> 8), flag}
	sum := flag
	for _, b := range data {
		sum ^= b
	}
	return append(append(out, data...), sum)
}

// TestFlowMimicSpectrum: a tape with a BASIC loader (10 RANDOMIZE USR 32768 after LOAD "" CODE) and the code
// inc a / jr - LOAD "" typed (the 128K: its menu's Tape Loader)
func TestFlowMimicSpectrum(t *testing.T) {
	num := func(n int) []byte { return append([]byte(fmt.Sprint(n)), 0x0e, 0, 0, byte(n), byte(n>>8), 0) }
	line := append([]byte{0xfd}, num(32767)...)                     // CLEAR 32767
	line = append(line, ':', 0xef, '"', '"', 0xaf, ':', 0xf9, 0xc0) // : LOAD "" CODE : RANDOMIZE USR
	line = append(line, num(32768)...)
	prog := append([]byte{0, 10, byte(len(line) + 1), 0}, append(line, 0x0d)...)
	header := func(kind byte, n, p1, p2 int) []byte {
		return append(append([]byte{kind}, []byte("test      ")...), byte(n), byte(n>>8), byte(p1), byte(p1>>8), byte(p2), byte(p2>>8))
	}
	code := []byte{0x3c, 0x18, 0xfd}
	var tap []byte
	tap = append(tap, tapBlock(0, header(0, len(prog), 10, len(prog)))...)
	tap = append(tap, tapBlock(0xff, prog)...)
	tap = append(tap, tapBlock(0, header(3, len(code), 0x8000, 32768))...)
	tap = append(tap, tapBlock(0xff, code)...)
	for _, model := range []string{"48k", "128k"} {
		t.Run(model, func(t *testing.T) {
			a, srv, ev := startReal(t, "spectrum", model)
			do(t, srv, "POST", "/api/mimic/checkpoints", `{"start":"$8001","exec":true}`, 200)
			from := ev.count()
			do(t, srv, "POST", "/api/mimic/load", `{"name":"test.tap","format":"tap","data":"`+base64.StdEncoding.EncodeToString(tap)+`"}`, 200)
			for t0 := time.Now(); time.Since(t0) < 60*time.Second; time.Sleep(100 * time.Millisecond) {
				if a.b.status().Stopped && ev.count() > from {
					break
				}
			}
			if stop := ev.wait(t, "stopped", from).(stopInfo); *stop.PC != 0x8001 {
				t.Fatalf("stopped at %+v", stop)
			}
			shot(t, a, "spectrum-"+model+".png")
		})
	}
}

// waitPC: the machine stops at pc (60 s at most)
func waitPC(t *testing.T, a *API, ev *events, from, pc int) {
	t.Helper()
	for t0 := time.Now(); time.Since(t0) < 60*time.Second; time.Sleep(100 * time.Millisecond) {
		if a.b.status().Stopped && ev.count() > from {
			break
		}
	}
	if stop := ev.wait(t, "stopped", from).(stopInfo); stop.PC == nil || *stop.PC != pc {
		t.Fatalf("stopped at %+v, want $%04x", stop, pc)
	}
}

// TestFlowMimicMSX: a cartridge - "AB", its start, inc a / jr there; then a BASIC listing typed in
func TestFlowMimicMSX(t *testing.T) {
	a, srv, ev := startReal(t, "msx", "msx1")
	rom := make([]byte, 0x4000)
	copy(rom, []byte{'A', 'B', 0x10, 0x40})
	copy(rom[0x10:], []byte{0x3c, 0x18, 0xfd})
	do(t, srv, "POST", "/api/mimic/checkpoints", `{"start":"$4011","exec":true}`, 200)
	from := ev.count()
	do(t, srv, "POST", "/api/mimic/load", `{"name":"t.rom","format":"msx-rom","data":"`+base64.StdEncoding.EncodeToString(rom)+`"}`, 200)
	waitPC(t, a, ev, from, 0x4011)
	do(t, srv, "POST", "/api/mimic/checkpoints/1", `{"enabled":false}`, 200)
	do(t, srv, "POST", "/api/mimic/continue", `{}`, 200)
	bas := "10 POKE &HC000,42\r20 GOTO 20\r"
	do(t, srv, "POST", "/api/mimic/load", `{"name":"poke.bas","format":"msx-ascii","data":"`+base64.StdEncoding.EncodeToString([]byte(bas))+`"}`, 200)
	want := base64.StdEncoding.EncodeToString([]byte{42})
	for t0 := time.Now(); time.Since(t0) < 60*time.Second; time.Sleep(250 * time.Millisecond) {
		if do(t, srv, "GET", "/api/mimic/memory?start=$c000&end=$c000", ``, 200)["data"] == want {
			return
		}
	}
	shot(t, a, "msx-basic.png")
	t.Fatal("the listing did not run")
}

// TestFlowMimicTI99: a cartridge with one program in its list - the title screen, a key, 2: the code runs
func TestFlowMimicTI99(t *testing.T) {
	a, srv, ev := startReal(t, "ti99", "")
	cart := make([]byte, 0x40)
	copy(cart, []byte{0xaa, 1, 0, 0, 0, 0, 0x60, 0x0c, 0, 0, 0, 0})
	copy(cart[0x0c:], []byte{0, 0, 0x60, 0x20, 4, 'T', 'E', 'S', 'T'})
	copy(cart[0x20:], []byte{0x05, 0x80, 0x10, 0xfe}) // inc r0 / jmp
	do(t, srv, "POST", "/api/mimic/checkpoints", `{"start":"$6022","exec":true}`, 200)
	from := ev.count()
	do(t, srv, "POST", "/api/mimic/load", `{"name":"t.bin","format":"ti99-cart","data":"`+base64.StdEncoding.EncodeToString(cart)+`"}`, 200)
	waitPC(t, a, ev, from, 0x6022)
	regs := do(t, srv, "GET", "/api/mimic/registers", ``, 200)
	if _, ok := regs["wp"]; !ok {
		t.Errorf("the TMS9900's registers: %v", regs)
	}
}

// TestFlowMimicIMSAI: a memory image at 0 - inr a / jmp 0; autostart runs it
func TestFlowMimicIMSAI(t *testing.T) {
	a, srv, ev := startRealArgs(t, "imsai", "", []string{"--option", "autostart=on"})
	do(t, srv, "POST", "/api/mimic/checkpoints", `{"start":1,"exec":true}`, 200)
	from := ev.count()
	do(t, srv, "POST", "/api/mimic/load", `{"name":"t.bin","format":"imsai-bin","data":"`+base64.StdEncoding.EncodeToString([]byte{0x3c, 0xc3, 0x00, 0x00})+`"}`, 200)
	waitPC(t, a, ev, from, 1)
}

// TestFlowMimicVideoplay: a Videocart at $0800 - $55, a byte, then inc / br at $0802: the BIOS starts it there;
// the F8's PC0 is pc, its registers and mimic's disassembly of it
func TestFlowMimicVideoplay(t *testing.T) {
	for _, model := range []string{"videoplay", "channelf"} {
		t.Run(model, func(t *testing.T) {
			a, srv, ev := startReal(t, "channelf", model)
			do(t, srv, "POST", "/api/mimic/checkpoints", `{"start":"$0803","exec":true}`, 200)
			from := ev.count()
			do(t, srv, "POST", "/api/mimic/load", `{"name":"t.bin","format":"chf","data":"`+base64.StdEncoding.EncodeToString([]byte{0x55, 0x2b, 0x1f, 0x90, 0xfe})+`"}`, 200)
			waitPC(t, a, ev, from, 0x0803)
			regs := do(t, srv, "GET", "/api/mimic/registers", ``, 200)
			for _, r := range []string{"pc", "pc1", "dc0", "a", "w", "is"} {
				if _, ok := regs[r]; !ok {
					t.Errorf("the F8's registers have no %s: %v", r, regs)
				}
			}
			r := do(t, srv, "GET", "/api/mimic/disasm?start=$0802&count=2", ``, 200)
			lines := r["lines"].([]any)
			if len(lines) != 2 || !strings.Contains(fmt.Sprint(lines[0].(map[string]any)["text"]), "INC") {
				t.Fatalf("disasm: %v", r)
			}
		})
	}
}

// TestFlowMimicTyped: the machines whose binaries are poked in and started by a typed command - the TRS-80
// (SYSTEM, /addr; the Model III with BREAK held as it powers up), the BBC Micro (CALL) and the MEGA65 (SYS)
func TestFlowMimicTyped(t *testing.T) {
	b64 := base64.StdEncoding.EncodeToString
	cases := []struct {
		machine, model, body string
		pc                   int
	}{
		{"trs80", "1", `{"name":"t.cmd","format":"trs80-cmd","data":"` + b64([]byte{0x01, 0x05, 0x00, 0x70, 0x3c, 0x18, 0xfd, 0x02, 0x02, 0x00, 0x70}) + `"}`, 0x7001},
		{"trs80", "3", `{"name":"t.cmd","format":"trs80-cmd","data":"` + b64([]byte{0x01, 0x05, 0x00, 0x70, 0x3c, 0x18, 0xfd, 0x02, 0x02, 0x00, 0x70}) + `"}`, 0x7001},
		{"bbc", "b", `{"name":"t.bin","format":"bbc-bin","load":"$2000","exec":"$2000","data":"` + b64([]byte{0xe8, 0x4c, 0x00, 0x20}) + `"}`, 0x2001},
		{"bbc", "master", `{"name":"t.bin","format":"bbc-bin","load":"$2000","exec":"$2000","data":"` + b64([]byte{0xe8, 0x4c, 0x00, 0x20}) + `"}`, 0x2001},
		{"mega65", "", `{"name":"t.prg","format":"cbm","exec":"$2010","data":"` + b64([]byte{0x10, 0x20, 0xe8, 0x4c, 0x10, 0x20}) + `"}`, 0x2011},
	}
	for _, c := range cases {
		t.Run(c.machine+c.model, func(t *testing.T) {
			a, srv, ev := startReal(t, c.machine, c.model)
			do(t, srv, "POST", "/api/mimic/checkpoints", fmt.Sprintf(`{"start":%d,"exec":true}`, c.pc), 200)
			from := ev.count()
			do(t, srv, "POST", "/api/mimic/load", c.body, 200)
			waitPC(t, a, ev, from, c.pc)
		})
	}
}
