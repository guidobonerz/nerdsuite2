// the NES, the SNES, the ColecoVision, the Vectrex, the Apple II and the Macintosh in the real mimic-headless
// (MIMIC_TEST=1); the cartridge, binary and boot disk formats of /load; mimic's disassembly (/disasm)
package mimic

import (
	"encoding/base64"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"nerdsuite/backend/core"
)

// romArg: --rom ROLE=FILE for a ROM mimic does not find by its name (the user's ROM folder names them
// differently), else nil and the test skips when the machine needs it
func romArg(role, dir string, match string) []string {
	entries, _ := os.ReadDir(filepath.Join(core.AppsDir(), "mimic", "roms", dir))
	for _, e := range entries {
		if strings.Contains(strings.ToLower(e.Name()), match) {
			return []string{"--rom", role + "=" + filepath.Join(core.AppsDir(), "mimic", "roms", dir, e.Name())}
		}
	}
	return nil
}

// startRealArgs: startReal with more arguments of mimic's command line (a ROM the machine does not find by name)
func startRealArgs(t *testing.T, machine, model string, args []string) (*API, *httptest.Server, *events) {
	t.Helper()
	if os.Getenv("MIMIC_TEST") != "1" {
		t.Skip("MIMIC_TEST=1 runs mimic-headless")
	}
	exe := filepath.Join(core.AppsDir(), "mimic", exeName("mimic-headless"))
	if v := os.Getenv("MIMIC"); v != "" {
		exe = v
	}
	a := newAPI(core.Env{Settings: core.NewSettings(filepath.Join(t.TempDir(), "settings.json")), TmpDir: t.TempDir()}, bridgeOptions{})
	ev := &events{}
	inner := a.b.listener
	a.b.listener = func(name string, data any) { ev.add(name, data); inner(name, data) }
	srv := httptest.NewServer(a)
	t.Cleanup(func() { srv.Close(); a.Close() })
	list := make([]string, 0, len(args))
	for _, x := range args {
		list = append(list, fmt.Sprintf("%q", x))
	}
	do(t, srv, "POST", "/api/mimic/start", fmt.Sprintf(`{"machine":%q,"model":%q,"exe":%q,"args":[%s]}`, machine, model, exe, strings.Join(list, ",")), 200)
	return a, srv, ev
}

func TestRomArgs(t *testing.T) {
	dir := t.TempDir()
	os.MkdirAll(filepath.Join(dir, "macintosh"), 0o755)
	os.MkdirAll(filepath.Join(dir, "coleco"), 0o755)
	for name, size := range map[string]int{"1986-01 - MacPlus v1.ROM": 131072, "1986-03 - MacPlus v3.ROM": 131072, "1984-01 - Macintosh 128.ROM": 65536,
		"1987-03 - Mac SE.ROM": 262144, "1989-08 - Mac SE FDHD.ROM": 262144, "notes.txt": 10} {
		os.WriteFile(filepath.Join(dir, "macintosh", name), make([]byte, size), 0o644)
	}
	os.WriteFile(filepath.Join(dir, "coleco", "[BIOS] ColecoVision (USA, Europe).col"), make([]byte, 8192), 0o644)
	want := map[string]string{"plus": "macplus=" + filepath.Join(dir, "macintosh", "1986-03 - MacPlus v3.ROM"), "128k": "mac128k=" + filepath.Join(dir, "macintosh", "1984-01 - Macintosh 128.ROM"),
		"se": "macse=" + filepath.Join(dir, "macintosh", "1987-03 - Mac SE.ROM")}
	for model, w := range want {
		if got := romArgs(dir, "mac", model); len(got) != 2 || got[1] != w {
			t.Errorf("mac %s: %q", model, got)
		}
	}
	if got := romArgs(dir, "mac", "512k"); got != nil {
		t.Errorf("512k: %q", got)
	}
	if got := romArgs(dir, "coleco", ""); len(got) != 2 || got[1] != "coleco="+filepath.Join(dir, "coleco", "[BIOS] ColecoVision (USA, Europe).col") {
		t.Errorf("coleco: %q", got)
	}
	if got := romArgs(dir, "c64", ""); got != nil {
		t.Errorf("c64: %q", got)
	}
}

func TestFlowMimicNES(t *testing.T) {
	a, srv, ev := startReal(t, "nes", "")
	// an iNES file: inc $00 / jmp $c000 at $c000, the reset vector there
	rom := make([]byte, 16+16384+8192)
	copy(rom, []byte{0x4e, 0x45, 0x53, 0x1a, 1, 1, 1, 0})
	copy(rom[16:], []byte{0xe6, 0x00, 0x4c, 0x00, 0xc0})
	rom[16+0x3ffc], rom[16+0x3ffd] = 0x00, 0xc0
	do(t, srv, "POST", "/api/mimic/checkpoints", `{"start":"$c002","exec":true}`, 200)
	from := ev.count()
	do(t, srv, "POST", "/api/mimic/load", `{"name":"inc.nes","format":"nes","data":"`+base64.StdEncoding.EncodeToString(rom)+`"}`, 200)
	if stop := waitStop(t, a, ev, from); *stop.PC != 0xc002 {
		t.Fatalf("stopped at %+v", stop)
	}
	do(t, srv, "POST", "/api/mimic/load", `{"name":"x","format":"a26","data":"AAAA"}`, 400)
	if r := do(t, srv, "GET", "/api/mimic/disasm?start=$c000&count=2", ``, 200); len(r["lines"].([]any)) != 2 {
		t.Fatalf("disasm: %v", r)
	}
}

func TestFlowMimicVectrex(t *testing.T) {
	a, srv, ev := startReal(t, "vectrex", "")
	// the header, then inc $c880 / bra at $16 - the executive shows the title first, then starts the code
	cart := make([]byte, 0x200)
	hdr := append([]byte("g GCE 1998"), 0x80, 0xfd, 0x0d, 0xf8, 0x50, 0x20)
	hdr = append(hdr, []byte("TEST")...)
	hdr = append(hdr, 0x80, 0x00)
	copy(cart, hdr)
	code := len(hdr)
	copy(cart[code:], []byte{0x7c, 0xc8, 0x80, 0x20, 0xfb})
	do(t, srv, "POST", "/api/mimic/checkpoints", fmt.Sprintf(`{"start":%d,"exec":true}`, code), 200)
	from := ev.count()
	do(t, srv, "POST", "/api/mimic/load", `{"name":"t.vec","format":"vec","data":"`+base64.StdEncoding.EncodeToString(cart)+`"}`, 200)
	var stop stopInfo
	for t0 := time.Now(); time.Since(t0) < 60*time.Second; time.Sleep(100 * time.Millisecond) {
		if a.b.status().Stopped && ev.count() > from {
			break
		}
	}
	stop = ev.wait(t, "stopped", from).(stopInfo)
	if *stop.PC != code {
		t.Fatalf("stopped at %+v", stop)
	}
	regs := do(t, srv, "GET", "/api/mimic/registers", ``, 200)
	if _, ok := regs["dp"]; !ok {
		t.Errorf("the 6809's registers: %v", regs)
	}
	r := do(t, srv, "GET", fmt.Sprintf("/api/mimic/disasm?start=%d&count=2", code), ``, 200)
	lines := r["lines"].([]any)
	if len(lines) != 2 || !strings.Contains(fmt.Sprint(lines[0].(map[string]any)["text"]), "INC") {
		t.Fatalf("disasm: %v", r)
	}
}

// TestFlowMimicApple2: an Apple II binary (its DOS 3.3 header) poked in and CALLed from Applesoft, then an
// Applesoft listing typed in and RUN
func TestFlowMimicApple2(t *testing.T) {
	a, srv, ev := startRealArgs(t, "apple2", "iie", []string{"--option", "slot6=none"})
	// inc $06 / rts at $0300, the header: $0300, 3 bytes
	bin := []byte{0x00, 0x03, 0x03, 0x00, 0xe6, 0x06, 0x60}
	do(t, srv, "POST", "/api/mimic/checkpoints", `{"start":"$0300","exec":true}`, 200)
	from := ev.count()
	do(t, srv, "POST", "/api/mimic/load", `{"name":"inc.bin","format":"apple-bin","data":"`+base64.StdEncoding.EncodeToString(bin)+`"}`, 200)
	for t0 := time.Now(); time.Since(t0) < 30*time.Second; time.Sleep(100 * time.Millisecond) {
		if a.b.status().Stopped && ev.count() > from {
			break
		}
	}
	if stop := ev.wait(t, "stopped", from).(stopInfo); *stop.PC != 0x0300 {
		t.Fatalf("stopped at %+v", stop)
	}
	do(t, srv, "POST", "/api/mimic/checkpoints/1", `{"enabled":false}`, 200)
	do(t, srv, "POST", "/api/mimic/continue", `{}`, 200)
	// a listing: POKE 1536,42
	bas := "10 POKE 1536,42\r20 GOTO 20\r"
	do(t, srv, "POST", "/api/mimic/load", `{"name":"poke.bas","format":"apple-ascii","data":"`+base64.StdEncoding.EncodeToString([]byte(bas))+`"}`, 200)
	want := base64.StdEncoding.EncodeToString([]byte{42})
	for t0 := time.Now(); time.Since(t0) < 30*time.Second; time.Sleep(250 * time.Millisecond) {
		if do(t, srv, "GET", "/api/mimic/memory?start=1536&end=1536", ``, 200)["data"] == want {
			return
		}
	}
	t.Fatal("the listing did not run")
}

func TestFlowMimicColeco(t *testing.T) {
	if os.Getenv("MIMIC_TEST") == "1" && romArg("coleco", "coleco", "coleco") == nil {
		t.Skip("no ColecoVision BIOS in the roms folder")
	}
	a, srv, ev := startReal(t, "coleco", "") // the BIOS: found by its size (romArgs)
	// a cartridge without the title screen: inc a / jr at $8030, the start pointer there
	cart := make([]byte, 0x8000)
	for i := range cart {
		cart[i] = 0xff
	}
	copy(cart, []byte{0x55, 0xaa, 0, 0, 0, 0, 0, 0, 0, 0, 0x30, 0x80})
	for i := 0x0c; i < 0x24; i += 3 {
		copy(cart[i:], []byte{0xc9, 0x00, 0x00})
	}
	copy(cart[0x24:], []byte("T/N/2025\x00"))
	copy(cart[0x30:], []byte{0x3c, 0x18, 0xfd})
	do(t, srv, "POST", "/api/mimic/checkpoints", `{"start":"$8031","exec":true}`, 200)
	from := ev.count()
	do(t, srv, "POST", "/api/mimic/load", `{"name":"t.col","format":"col","data":"`+base64.StdEncoding.EncodeToString(cart)+`"}`, 200)
	if stop := waitStop(t, a, ev, from); *stop.PC != 0x8031 {
		t.Fatalf("stopped at %+v", stop)
	}
}

// TestFlowMimicMac: a 400K disk with the code in its boot blocks: the ROM runs it (move.l #$12345678,d7 / bra)
func TestFlowMimicMac(t *testing.T) {
	if os.Getenv("MIMIC_TEST") == "1" && romArg("macplus", "macintosh", "plus") == nil {
		t.Skip("no Macintosh Plus ROM in the roms folder")
	}
	a, srv, _ := startReal(t, "mac", "plus") // the ROM: found by its size and name (romArgs)
	img := make([]byte, 409600)
	copy(img, []byte{0x4c, 0x4b, 0x60, 0x00, 0x00, 0x86, 0x44, 0x18})
	copy(img[0x8a:], []byte{0x2e, 0x3c, 0x12, 0x34, 0x56, 0x78, 0x60, 0xfe})
	do(t, srv, "POST", "/api/mimic/load", `{"name":"t.dsk","format":"macdsk","data":"`+base64.StdEncoding.EncodeToString(img)+`"}`, 200)
	do(t, srv, "POST", "/api/mimic/load", `{"name":"t.dsk","format":"macdsk","data":"AAAA"}`, 400)
	for t0 := time.Now(); time.Since(t0) < 40*time.Second; time.Sleep(500 * time.Millisecond) {
		do(t, srv, "POST", "/api/mimic/pause", `{}`, 200)
		regs := do(t, srv, "GET", "/api/mimic/registers", ``, 200)
		if regs["d7"] == float64(0x12345678) {
			return
		}
		do(t, srv, "POST", "/api/mimic/continue", `{}`, 200)
	}
	_ = a
	t.Fatal("the boot blocks did not run")
}
