// rat: the helpers (always) and the real assembler (when rat is found: RAT, ~/applications/rat,
// ~/git/rat/target/release, the PATH - see rat.go)
package rat

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"nerdsuite/backend/core"
)

func TestHelpers(t *testing.T) {
	if syntaxOfExt("src/main.a") != "acme" || syntaxOfExt("src/main.asm") != "kick" || syntaxOfExt("x.rat") != "rat" || syntaxOfExt("x.inc") != "" {
		t.Error("syntaxOfExt")
	}
	if syntaxLine("acme") != "!syntax acme\n" || syntaxLine("kick") != ".syntax kick\n" {
		t.Error("syntaxLine")
	}
	if _, err := projectPath("../x.a"); err == nil {
		t.Error("projectPath took ..")
	}
	if p, err := projectPath(`src\main.a`); err != nil || p != "src/main.a" {
		t.Errorf("projectPath: %q %v", p, err)
	}
	if lastLines("a\nb\nc\nd\n") != "b c d" {
		t.Errorf("lastLines: %q", lastLines("a\nb\nc\nd\n"))
	}
	m := renderedRe.FindStringSubmatch("error: undefined symbol `x`\n --> src/bad.a:4:6\n  |\n")
	if m == nil || m[1] != "error" || m[3] != "src/bad.a" || m[4] != "4" || m[5] != "6" {
		t.Errorf("renderedRe: %q", m)
	}
	if jsonString(float64(16)) != "16" || jsonString("x") != "x" || jsonString(1.5) != "1.5" {
		t.Error("jsonString")
	}
}

func newTestAPI(t *testing.T) *API {
	t.Helper()
	return New(core.Env{Settings: core.NewSettings(filepath.Join(t.TempDir(), "settings.json")), TmpDir: t.TempDir()})
}

func post(t *testing.T, srv *httptest.Server, body any) map[string]any {
	t.Helper()
	data, _ := json.Marshal(body)
	res, err := srv.Client().Post(srv.URL+"/api/rat/assemble", "application/json", bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var out map[string]any
	if err := json.NewDecoder(res.Body).Decode(&out); err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != 200 {
		t.Fatalf("%d: %v", res.StatusCode, out)
	}
	return out
}

func b64(s string) string { return base64.StdEncoding.EncodeToString([]byte(s)) }

// TestAssemble: the real rat - an ACME source in a .asm file (rat's Kick extension: the syntax line goes before
// it), its include, the lines, the symbols, the exec of `start`; a 6809 source; the diagnostics of a bad one
func TestAssemble(t *testing.T) {
	a := newTestAPI(t)
	if a.Found() == "" {
		t.Skip("rat not found")
	}
	srv := httptest.NewServer(a)
	defer srv.Close()
	r := post(t, srv, map[string]any{"main": "src/main.asm", "platform": "c64", "cpu": "6510", "format": "prg", "ext": "prg",
		"syntax": map[string]string{"src/main.asm": "acme", "src/lib.asm": "acme"},
		"files": map[string]string{
			"src/main.asm": b64("!cpu 6510\n!source \"lib.asm\"\n*= $0810\nstart:  lda #VALUE\n        sta $d020\n        +blink\n        rts\n"),
			"src/lib.asm":  b64("!macro blink {\n  inc $d021\n}\nVALUE = $10\n"),
		}})
	if r["ok"] != true {
		t.Fatalf("not ok: %v", r)
	}
	out, _ := base64.StdEncoding.DecodeString(r["output"].(string))
	if !bytes.Equal(out, []byte{0x10, 0x08, 0xa9, 0x10, 0x8d, 0x20, 0xd0, 0xee, 0x21, 0xd0, 0x60}) {
		t.Errorf("output: % x", out)
	}
	if r["start"] != float64(0x810) || r["exec"] != float64(0x810) || r["end"] != float64(0x819) {
		t.Errorf("start/exec/end: %v %v %v", r["start"], r["exec"], r["end"])
	}
	lines := r["lines"].([]any)
	// the syntax line before the text is not counted: the lda is line 4 of main.asm, the inc line 2 of lib.asm
	var seen []string
	for _, l := range lines {
		m := l.(map[string]any)
		seen = append(seen, m["file"].(string)+":"+jsonNumber(m["line"])+"@"+jsonNumber(m["addr"]))
	}
	want := "src/main.asm:4@2064 src/main.asm:5@2066 src/lib.asm:2@2069 src/main.asm:7@2072"
	if strings.Join(seen, " ") != want {
		t.Errorf("lines: %s", strings.Join(seen, " "))
	}
	symbols := r["symbols"].([]any)
	names := map[string]float64{}
	for _, s := range symbols {
		m := s.(map[string]any)
		names[m["name"].(string)] = m["value"].(float64)
	}
	if names["start"] != 0x810 || names["VALUE"] != 0x10 {
		t.Errorf("symbols: %v", names)
	}
	if !strings.Contains(r["viceLabels"].(string), "al C:0810 .start") {
		t.Errorf("vice labels: %q", r["viceLabels"])
	}

	// the 6809 of the Vectrex, in the ACME syntax
	r = post(t, srv, map[string]any{"main": "main.a", "platform": "vectrex", "format": "bin", "ext": "vec",
		"files": map[string]string{"main.a": b64("!cpu 6809\n*= $0000\n!vectrex.header \"HI\"\nstart:  jsr $f192\n        bra start\n")}})
	if r["ok"] != true {
		t.Fatalf("vectrex: %v", r)
	}
	out, _ = base64.StdEncoding.DecodeString(r["output"].(string))
	if !bytes.HasPrefix(out, []byte("g GCE")) || !bytes.Contains(out, []byte{0xbd, 0xf1, 0x92, 0x20, 0xfb}) {
		t.Errorf("vectrex output: % x", out)
	}

	// an error: its file, line and column (the line corrected for the syntax line)
	r = post(t, srv, map[string]any{"main": "src/bad.asm", "platform": "c64", "syntax": map[string]string{"src/bad.asm": "acme"},
		"files": map[string]string{"src/bad.asm": b64("!cpu 6510\n*= $0801\n lda #0\n sta undefined_x\n")}})
	if r["ok"] != false {
		t.Fatalf("bad: ok")
	}
	errs := r["errors"].([]any)
	if len(errs) == 0 {
		t.Fatal("no errors")
	}
	e := errs[0].(map[string]any)
	if e["file"] != "src/bad.asm" || e["line"] != float64(4) || e["col"] != float64(6) || e["severity"] != "error" || !strings.Contains(e["msg"].(string), "undefined_x") {
		t.Errorf("error: %v", e)
	}
}

func jsonNumber(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

func TestStatusWithoutRat(t *testing.T) {
	a := newTestAPI(t)
	a.mu.Lock()
	a.exe = ""
	a.mu.Unlock()
	srv := httptest.NewServer(a)
	defer srv.Close()
	res, err := srv.Client().Get(srv.URL + "/api/rat/status")
	if err != nil {
		t.Fatal(err)
	}
	var st map[string]any
	json.NewDecoder(res.Body).Decode(&st)
	res.Body.Close()
	if st["available"] != false {
		t.Errorf("status: %v", st)
	}
	r := post(t, srv, map[string]any{"main": "a.a", "files": map[string]string{"a.a": b64(" nop\n")}})
	if r["ok"] != false || !strings.Contains(r["errors"].([]any)[0].(map[string]any)["msg"].(string), "rat not found") {
		t.Errorf("without rat: %v", r)
	}
}
