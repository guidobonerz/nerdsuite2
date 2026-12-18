package mimic

// The BASIC extensions of the C64 that come as a cartridge: Simons' BASIC and TSB (Tuned Simons' BASIC).
// mimic's BASIC debugger follows them while their cartridge is plugged in (its dialect then reads
// "Commodore BASIC V2 + Simons' BASIC" or "+ TSB"), so a program of such a dialect starts mimic with
// --cart. The image (.crt) is the one the settings name (keys SIMONS_BASIC and TSB: the file, or a folder
// with it), else the one found in ~/.mimic, ~/.mimic/carts or next to mimic (there or in carts) - told by
// the header of the image, not by its file name.

import (
	"os"
	"path/filepath"
	"sort"
	"strings"

	"nerdsuite/backend/core"
)

// BasicCartridge: a BASIC extension - its id (the cartridge of a dialect, public/js/basic/dialects.js), its
// name and the key of its path in the settings (the environment variable too)
type BasicCartridge struct {
	ID, Name, Env string
}

// BasicCartridges: the extensions mimic's BASIC debugger knows
var BasicCartridges = []BasicCartridge{
	{"simons", "Simons' BASIC", "SIMONS_BASIC"},
	{"tsb", "TSB (Tuned Simons' BASIC)", "TSB"},
}

func basicCartridge(id string) (BasicCartridge, bool) {
	for _, c := range BasicCartridges {
		if c.ID == id {
			return c, true
		}
	}
	return BasicCartridge{}, false
}

// crtSimonsBasic: the hardware type of the Simons' BASIC cartridge in the header of a CRT image
const crtSimonsBasic = 4

// crtIs: whether a file is the CRT image of an extension - Simons' BASIC by its hardware type; TSB (a Magic
// Desk cartridge like many others) by the name in its header ("TSBNEO"), else by its file name
func crtIs(file, id string) bool {
	f, err := os.Open(file)
	if err != nil {
		return false
	}
	defer f.Close()
	head := make([]byte, 0x40)
	if n, _ := f.ReadAt(head, 0); n < len(head) || string(head[:16]) != "C64 CARTRIDGE   " {
		return false
	}
	kind := int(head[0x16])<<8 | int(head[0x17])
	name := strings.ToUpper(strings.TrimRight(string(head[0x20:0x40]), "\x00 "))
	switch id {
	case "simons":
		return kind == crtSimonsBasic
	case "tsb":
		return kind != crtSimonsBasic && (strings.Contains(name, "TSB") || strings.HasPrefix(strings.ToLower(filepath.Base(file)), "tsb"))
	}
	return false
}

// crtIn: the image of an extension in a folder - the last by name of several (TSBneo_md_260228 after _250101)
func crtIn(dir, id string) string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return ""
	}
	var found []string
	for _, e := range entries {
		if e.IsDir() || !strings.EqualFold(filepath.Ext(e.Name()), ".crt") {
			continue
		}
		if file := filepath.Join(dir, e.Name()); crtIs(file, id) {
			found = append(found, file)
		}
	}
	if len(found) == 0 {
		return ""
	}
	sort.Strings(found)
	return found[len(found)-1]
}

// FindCartridge: the CRT image of a BASIC extension, or "" when none is found. exe: mimic (its folder is
// looked into), "" - the one found
func FindCartridge(st *core.Settings, id, exe string) string {
	c, ok := basicCartridge(id)
	if !ok {
		return ""
	}
	if p := st.ToolPath(c.Env); p != "" {
		// the path of the settings: the image itself (whatever its header says), or its folder
		if core.IsDir(p) {
			return crtIn(p, id)
		}
		if _, err := os.Stat(p); err == nil {
			return p
		}
		return ""
	}
	var dirs []string
	if home, err := os.UserHomeDir(); err == nil {
		dirs = append(dirs, filepath.Join(home, ".mimic"), filepath.Join(home, ".mimic", "carts"))
	}
	if exe == "" {
		exe = FindExecutable(st)
	}
	if exe != "" {
		dirs = append(dirs, filepath.Dir(exe), filepath.Join(filepath.Dir(exe), "carts"))
	}
	for _, d := range dirs {
		if file := crtIn(d, id); file != "" {
			return file
		}
	}
	return ""
}
