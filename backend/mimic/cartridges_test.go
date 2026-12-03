package mimic

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"nerdsuite/backend/core"
)

// crtImage: the header of a CRT image - its hardware type and the name in it
func crtImage(t *testing.T, file string, kind int, name string) string {
	t.Helper()
	head := make([]byte, 0x40)
	copy(head, "C64 CARTRIDGE   ")
	head[0x13] = 0x40
	head[0x16], head[0x17] = byte(kind>>8), byte(kind)
	copy(head[0x20:], name)
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, head, 0o644); err != nil {
		t.Fatal(err)
	}
	return file
}

// home: a home folder of the test's own (~/.mimic is looked into)
func home(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("HOME", dir)
	t.Setenv("USERPROFILE", dir)
	t.Setenv("SIMONS_BASIC", "")
	t.Setenv("TSB", "")
	return dir
}

// TestFindCartridge: the images of Simons' BASIC and TSB - told by their header, in ~/.mimic, next to mimic,
// or where the settings say
func TestFindCartridge(t *testing.T) {
	h := home(t)
	st := core.NewSettings(filepath.Join(t.TempDir(), "settings.json"))
	exe := filepath.Join(t.TempDir(), "mimic.exe")
	if got := FindCartridge(st, "simons", exe); got != "" {
		t.Fatalf("found %s in an empty home", got)
	}
	simons := crtImage(t, filepath.Join(h, ".mimic", "sb.crt"), 4, "Simon's Basic")
	crtImage(t, filepath.Join(h, ".mimic", "game.crt"), 19, "A GAME")
	old := crtImage(t, filepath.Join(h, ".mimic", "carts", "TSBneo_md_250101.crt"), 19, "TSBNEO")
	os.WriteFile(filepath.Join(h, ".mimic", "tsb.txt"), []byte("no image"), 0o644)
	if got := FindCartridge(st, "simons", exe); got != simons {
		t.Fatalf("simons: %s", got)
	}
	if got := FindCartridge(st, "tsb", exe); got != old {
		t.Fatalf("tsb: %s", got)
	}
	// next to mimic, the later of two; a file named tsb without the name in its header
	crtImage(t, filepath.Join(filepath.Dir(exe), "carts", "tsb-a.crt"), 19, "")
	os.Remove(old)
	if got := FindCartridge(st, "tsb", exe); filepath.Base(got) != "tsb-a.crt" {
		t.Fatalf("tsb next to mimic: %s", got)
	}
	if got := FindCartridge(st, "nope", exe); got != "" {
		t.Fatalf("an unknown cartridge: %s", got)
	}
	// the settings: the image itself, a folder with it, a path that is not there
	own := crtImage(t, filepath.Join(t.TempDir(), "my simons.crt"), 4, "")
	d := st.Get()
	d.Paths["SIMONS_BASIC"] = own
	d.Paths["TSB"] = filepath.Dir(own)
	st.Save(d)
	if got := FindCartridge(st, "simons", exe); got != own {
		t.Fatalf("simons of the settings: %s", got)
	}
	if got := FindCartridge(st, "tsb", exe); got != "" {
		t.Fatalf("tsb in a folder without it: %s", got)
	}
	d.Paths["SIMONS_BASIC"] = filepath.Join(t.TempDir(), "gone.crt")
	st.Save(d)
	if got := FindCartridge(st, "simons", exe); got != "" {
		t.Fatalf("simons of a path that is not there: %s", got)
	}
}

// TestStartWithCartridge: a BASIC extension is plugged into the C64 when mimic starts (--cart), the status
// names it; another machine and a missing image are refused
func TestStartWithCartridge(t *testing.T) {
	h := home(t)
	// a fake mimic for every start of the test (newFake's takes one)
	exe := filepath.Join(t.TempDir(), "mimic.exe")
	os.WriteFile(exe, nil, 0o755)
	settings := core.NewSettings(filepath.Join(t.TempDir(), "settings.json"))
	d := settings.Get()
	d.Paths["MIMIC"] = exe
	if err := settings.Save(d); err != nil {
		t.Fatal(err)
	}
	a := newAPI(core.Env{Settings: settings, TmpDir: t.TempDir()}, bridgeOptions{spawn: fakeSpawn(nil), stopTimeout: 2 * time.Second})
	srv := httptest.NewServer(a)
	t.Cleanup(func() { srv.Close(); a.Close() })
	if st := do(t, srv, "POST", "/api/mimic/start", `{"machine":"c64"}`, 200); st["cartridge"] != nil {
		t.Fatalf("a start without a cartridge: %v", st)
	}
	if e := do(t, srv, "POST", "/api/mimic/start", `{"machine":"c64","cartridge":"simons"}`, 404); !strings.Contains(e["error"].(string), "SIMONS_BASIC") {
		t.Fatalf("no image: %v", e)
	}
	image := crtImage(t, filepath.Join(h, ".mimic", "Simons_Basic.crt"), 4, "Simon's Basic")
	do(t, srv, "POST", "/api/mimic/start", `{"machine":"vic20","cartridge":"simons"}`, 400)
	do(t, srv, "POST", "/api/mimic/start", `{"machine":"c64","cartridge":"other"}`, 400)
	if st := do(t, srv, "POST", "/api/mimic/start", `{"machine":"c64","cartridge":"simons"}`, 200); st["cartridge"] != "simons" || st["running"] != true {
		t.Fatalf("start: %v", st)
	}
	a.b.mu.Lock()
	command := a.b.command
	a.b.mu.Unlock()
	if !strings.Contains(command, "--cart") || !strings.Contains(command, filepath.Base(image)) {
		t.Fatalf("started as %s", command)
	}
	if st := do(t, srv, "POST", "/api/mimic/start", `{"machine":"c64"}`, 200); st["cartridge"] != nil {
		t.Fatalf("a start without the cartridge again: %v", st)
	}
}
