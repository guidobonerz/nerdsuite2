// Package rat - the rat assembler (../rat: a multi-CPU assembler in Rust that reads ACME, KickAssembler and
// its own dialect, for every CPU mimic runs - 6502, 65C02, 65816, SPC700, Z80, 6809, 68000) for the IDE:
// the files of the project go into a folder of their own, `rat build --json` assembles the main source
// there, and what it wrote comes back - the program, the diagnostics (file, line, column), the source line
// of every address, the symbols, the VICE labels and the listing.
//
//	GET  /api/rat/status    -> { available, exe, version, cpus: [...], platforms: [...] }
//	POST /api/rat/assemble  { main, files: { path: base64 }, syntax: { path: 'acme' | 'kick' | 'rat' },
//	                          platform, cpu, format, ext, defines: { NAME: value } }
//	     -> { ok, errors: [{ file, line, col, msg, severity }], output /*base64*/, outputName, format, start,
//	          end, exec, symbols: [{ name, value, kind }], lines: [{ file, line, addr, size }], viceLabels,
//	          listing, log, command }
//
// rat decides the dialect of a file by its extension (.a ACME, .asm KickAssembler, .rat its own) unless a
// `!syntax` line heads it: the IDE knows the dialect of each file (syntax), and a file whose extension would
// mislead rat gets that line put before its text here (the line numbers of its diagnostics are corrected).
//
// Where rat is: the setting or the environment variable RAT (the program or its folder), else
// ~/applications/rat, ~/git/rat/target/release (a checkout next to this one), else rat on the PATH.
package rat

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"math"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"nerdsuite/backend/core"
)

const (
	maxBody = 32 * 1024 * 1024
	timeout = 60 * time.Second
)

func exeName(base string) string {
	if core.IsWindows {
		return base + ".exe"
	}
	return base
}

// Tool: where rat is looked for
var Tool = core.ToolDef{ID: "rat", Name: "rat", Env: "RAT",
	Defaults: []string{filepath.Join(core.AppsDir(), "rat", exeName("rat")), filepath.Join(homeDir(), "git", "rat", "target", "release", exeName("rat"))},
	Dir:      filepath.Join(core.AppsDir(), "rat"), DirNames: []string{exeName("rat")}, Path: []string{"rat"}}

func homeDir() string { h, _ := os.UserHomeDir(); return h }

// API: the routes of /api/rat
type API struct {
	env     core.Env
	mu      sync.Mutex
	exe     string
	version *string
	cpus    []string // the CPUs of the rat found (nil: not asked yet)
}

// New: the API, with rat looked up
func New(env core.Env) *API {
	a := &API{env: env}
	a.Rescan()
	return a
}

// Close: nothing runs between requests
func (a *API) Close() {}

// Rescan: look rat up again (after the settings changed)
func (a *API) Rescan() {
	exe := core.ResolveExe(a.env.Settings, Tool)
	a.mu.Lock()
	a.exe, a.version, a.cpus = exe, nil, nil
	a.mu.Unlock()
}

// Found: the program found, "" when not (the settings show it)
func (a *API) Found() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.exe
}

// run: rat with arguments in a folder: the exit code (-1: it did not start), stdout and stderr
func run(exe string, args []string, cwd string) (int, string, string) {
	c := exec.Command(exe, args...)
	c.Dir = cwd
	core.HideWindow(c)
	var out, errOut bytes.Buffer
	c.Stdout, c.Stderr = &out, &errOut
	if err := c.Start(); err != nil {
		return -1, "", err.Error()
	}
	timer := time.AfterFunc(timeout, func() {
		errOut.WriteString("\nrat took too long and was stopped")
		c.Process.Kill()
	})
	c.Wait()
	timer.Stop()
	return c.ProcessState.ExitCode(), out.String(), errOut.String()
}

var versionRe = regexp.MustCompile(`(\d+\.\d+[\w.+-]*)`)

// readVersion: what `rat --version` prints (once)
func (a *API) readVersion() *string {
	a.mu.Lock()
	exe, v := a.exe, a.version
	a.mu.Unlock()
	if v != nil || exe == "" {
		return v
	}
	_, out, _ := run(exe, []string{"--version"}, "")
	s := strings.TrimSpace(out)
	if m := versionRe.FindStringSubmatch(s); m != nil {
		s = m[1]
	}
	a.mu.Lock()
	a.version = &s
	a.mu.Unlock()
	return &s
}

// readCPUs: the ids of the CPUs the rat found assembles, the first word of each line `rat cpus` prints (once) -
// the IDE takes its own assembler for a CPU an older rat does not have yet
func (a *API) readCPUs() []string {
	a.mu.Lock()
	exe, list := a.exe, a.cpus
	a.mu.Unlock()
	if list != nil || exe == "" {
		return list
	}
	list = []string{}
	if code, out, _ := run(exe, []string{"cpus"}, ""); code == 0 {
		for _, line := range strings.Split(out, "\n") {
			if f := strings.Fields(line); len(f) > 0 {
				list = append(list, strings.ToLower(f[0]))
			}
		}
	}
	a.mu.Lock()
	a.cpus = list
	a.mu.Unlock()
	return list
}

var driveRe = regexp.MustCompile(`(?i)^[a-z]:`)

// projectPath: a path of the project the browser sent: relative, with slashes, no '..'
func projectPath(p string) (string, error) {
	path := strings.ReplaceAll(p, `\`, "/")
	bad := path == "" || strings.HasPrefix(path, "/") || driveRe.MatchString(path)
	for _, s := range strings.Split(path, "/") {
		if s == ".." || s == "." || s == "" {
			bad = true
		}
	}
	if bad {
		return "", core.Errorf(400, "'%s' is not a path of the project", p)
	}
	return path, nil
}

// request: the body of /assemble
type request struct {
	Main     string            `json:"main"`
	Files    map[string]string `json:"files"`
	Syntax   map[string]string `json:"syntax"`
	Platform string            `json:"platform"`
	CPU      string            `json:"cpu"`
	Format   string            `json:"format"`
	Ext      string            `json:"ext"`
	Defines  map[string]any    `json:"defines"`
}

// diag: an error or a warning as the IDE shows it
type diag struct {
	File     *string `json:"file"`
	Line     *int    `json:"line"`
	Col      *int    `json:"col"`
	Msg      string  `json:"msg"`
	Severity string  `json:"severity"`
}

type symbol struct {
	Name  string  `json:"name"`
	Value float64 `json:"value"`
	Kind  string  `json:"kind"`
}

type lineInfo struct {
	File string `json:"file"`
	Line int    `json:"line"`
	Addr int    `json:"addr"`
	Size int    `json:"size"`
}

// result: the answer of an assembly
type result struct {
	OK         bool       `json:"ok"`
	Errors     []diag     `json:"errors"`
	Output     *string    `json:"output"`
	OutputName string     `json:"outputName"`
	Format     string     `json:"format"`
	Start      *int       `json:"start"`
	End        *int       `json:"end"`
	Exec       *int       `json:"exec"`
	Symbols    []symbol   `json:"symbols"`
	Lines      []lineInfo `json:"lines"`
	ViceLabels string     `json:"viceLabels"`
	Listing    string     `json:"listing"`
	Log        string     `json:"log"`
	Command    string     `json:"command"`
}

// summary: what `rat build --json` prints
type summary struct {
	OK      bool   `json:"ok"`
	CPU     string `json:"cpu"`
	Outputs []struct {
		File   string `json:"file"`
		Format string `json:"format"`
		Size   int    `json:"size"`
	} `json:"outputs"`
	Symbols []struct {
		Name    string  `json:"name"`
		Value   float64 `json:"value"`
		IsLabel bool    `json:"is_label"`
	} `json:"symbols"`
	Diagnostics []struct {
		Severity string  `json:"severity"`
		Message  string  `json:"message"`
		File     *string `json:"file"`
		Line     *int    `json:"line"`
		Column   *int    `json:"column"`
	} `json:"diagnostics"`
	Lines *[]struct {
		File string `json:"file"`
		Line int    `json:"line"`
		Addr int    `json:"addr"`
		Size int    `json:"size"`
	} `json:"lines"`
}

var (
	syntaxLineRe = regexp.MustCompile(`(?m)^\s*[!.]syntax\b`)
	// the diagnostics as rat renders them (a rat without --json diagnostics): "error: msg\n --> file:line:col"
	renderedRe = regexp.MustCompile(`(?m)^(error|warning|info): (.*)\r?\n\s*--> ([^:\r\n]+):(\d+):(\d+)`)
	wordRe     = regexp.MustCompile(`^\w+$`)
	listingRe  = regexp.MustCompile(`(?m)^([0-9a-f]{6})  ((?:[0-9a-f]{2} ?)+)\s+(\d+)  `)
)

// syntaxOfExt: the dialect rat takes a file for by its extension
func syntaxOfExt(path string) string {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".a":
		return "acme"
	case ".asm":
		return "kick"
	case ".rat":
		return "rat"
	}
	return ""
}

// syntaxLine: the line that names a dialect at the top of a file
func syntaxLine(syntax string) string {
	if syntax == "acme" {
		return "!syntax acme\n"
	}
	return ".syntax " + syntax + "\n"
}

func (a *API) assemble(req *request) (*result, error) {
	a.mu.Lock()
	exe := a.exe
	a.mu.Unlock()
	if exe == "" {
		return &result{Errors: []diag{{Msg: "rat not found: set RAT to the program (or its folder) in the Settings", Severity: "error"}}, Symbols: []symbol{}, Lines: []lineInfo{}}, nil
	}
	main, err := projectPath(req.Main)
	if err != nil {
		return nil, err
	}
	if _, ok := req.Files[main]; !ok {
		return nil, core.Errorf(400, "'%s' is not among the files", main)
	}
	work, err := os.MkdirTemp(a.env.TmpDir, "rat-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(work)
	root := filepath.Join(work, "project")
	// offset: the lines put before a file's text (its diagnostics count them)
	offset := map[string]int{}
	paths := make([]string, 0, len(req.Files))
	for p := range req.Files {
		paths = append(paths, p)
	}
	sort.Strings(paths)
	for _, p := range paths {
		rel, err := projectPath(p)
		if err != nil {
			return nil, err
		}
		data, err := base64.StdEncoding.DecodeString(req.Files[p])
		if err != nil {
			return nil, core.Errorf(400, "'%s' is no base64", p)
		}
		if syn := req.Syntax[p]; syn != "" && syn != syntaxOfExt(rel) && !syntaxLineRe.Match(data[:min(len(data), 4096)]) {
			data = append([]byte(syntaxLine(syn)), data...)
			offset[rel] = 1
		}
		full := filepath.Join(root, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			return nil, err
		}
		if err := os.WriteFile(full, data, 0o644); err != nil {
			return nil, err
		}
	}
	name := strings.TrimSuffix(main[strings.LastIndex(main, "/")+1:], filepath.Ext(main))
	ext := strings.TrimPrefix(req.Ext, ".")
	if ext == "" || !wordRe.MatchString(ext) {
		ext = "bin"
	}
	out := filepath.Join(work, "out")
	if err := os.MkdirAll(out, 0o755); err != nil {
		return nil, err
	}
	outFile := filepath.Join(out, name+"."+ext)
	args := []string{"build", filepath.FromSlash(main), "-o", outFile, "--listing", filepath.Join(out, name+".lst"), "--vice-labels", filepath.Join(out, name+".vs"), "--json"}
	if req.Platform != "" {
		args = append(args, "-p", req.Platform)
	}
	if req.CPU != "" {
		args = append(args, "--cpu", req.CPU)
	}
	if req.Format != "" {
		args = append(args, "-f", req.Format)
	}
	if syn := req.Syntax[main]; syn != "" {
		args = append(args, "--syntax", syn)
	}
	keys := make([]string, 0, len(req.Defines))
	for k := range req.Defines {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		v := req.Defines[k]
		if !wordRe.MatchString(k) || v == nil || v == false {
			continue
		}
		if v == true {
			args = append(args, "-D", k)
		} else {
			args = append(args, "-D", k+"="+jsonString(v))
		}
	}
	code, stdout, stderr := run(exe, args, root)
	r := &result{Errors: []diag{}, Symbols: []symbol{}, Lines: []lineInfo{}, Log: strings.TrimSpace(stderr), Command: core.FormatCommand(exe, args)}
	// the paths rat names (relative to the project folder, or absolute) as paths of the project
	toProject := func(p string) *string {
		p = strings.ReplaceAll(p, `\`, "/")
		if abs, err := filepath.Abs(filepath.Join(root, filepath.FromSlash(p))); err == nil {
			if rel, err := filepath.Rel(root, abs); err == nil && !strings.HasPrefix(rel, "..") {
				s := filepath.ToSlash(rel)
				return &s
			}
		}
		return nil
	}
	fix := func(file *string, line *int) (*string, *int) {
		if file == nil {
			return nil, line
		}
		f := toProject(*file)
		if f != nil && line != nil {
			l := *line - offset[*f]
			if l < 1 {
				l = 1
			}
			line = &l
		}
		return f, line
	}
	var s summary
	hasJSON := false
	if i := strings.Index(stdout, "{"); i >= 0 {
		hasJSON = json.Unmarshal([]byte(stdout[i:]), &s) == nil
	}
	for _, d := range s.Diagnostics {
		f, l := fix(d.File, d.Line)
		r.Errors = append(r.Errors, diag{File: f, Line: l, Col: d.Column, Msg: d.Message, Severity: d.Severity})
	}
	if len(r.Errors) == 0 {
		for _, m := range renderedRe.FindAllStringSubmatch(stderr, -1) {
			line, col := atoi(m[4]), atoi(m[5])
			f, l := fix(&m[3], &line)
			r.Errors = append(r.Errors, diag{File: f, Line: l, Col: &col, Msg: m[2], Severity: m[1]})
		}
	}
	for _, e := range r.Errors {
		if e.File == nil {
			m := main
			e.File = &m
		}
	}
	hasError := false
	for _, e := range r.Errors {
		if e.Severity == "error" {
			hasError = true
		}
	}
	if code != 0 && !hasError {
		msg := lastLines(stderr)
		if msg == "" {
			msg = "rat failed"
		}
		if code == -1 {
			msg = "rat did not start: " + msg
		}
		m := main
		r.Errors = append(r.Errors, diag{File: &m, Msg: msg, Severity: "error"})
		hasError = true
	}
	for _, x := range s.Symbols {
		if math.IsNaN(x.Value) || math.IsInf(x.Value, 0) {
			continue
		}
		kind := "set"
		if x.IsLabel {
			kind = "label"
		}
		r.Symbols = append(r.Symbols, symbol{Name: x.Name, Value: x.Value, Kind: kind})
	}
	listing, _ := os.ReadFile(filepath.Join(out, name+".lst"))
	r.Listing = string(listing)
	if s.Lines != nil {
		for _, l := range *s.Lines {
			line := l.Line
			if f, ln := fix(&l.File, &line); f != nil {
				r.Lines = append(r.Lines, lineInfo{File: *f, Line: *ln, Addr: l.Addr, Size: l.Size})
			}
		}
	} else if hasJSON || code == 0 {
		// an older rat: the listing names no file - its lines are taken for the main file's
		for _, m := range listingRe.FindAllStringSubmatch(r.Listing, -1) {
			addr, line := parseHex(m[1]), atoi(m[3])
			r.Lines = append(r.Lines, lineInfo{File: main, Line: line - offset[main], Addr: addr, Size: len(strings.Fields(m[2]))})
		}
	}
	vs, _ := os.ReadFile(filepath.Join(out, name+".vs"))
	r.ViceLabels = string(vs)
	r.Format = req.Format
	for _, o := range s.Outputs {
		if o.Format != "" {
			r.Format = o.Format
		}
	}
	r.OutputName = name + "." + ext
	if data, err := os.ReadFile(outFile); err == nil && code == 0 && !hasError {
		enc := base64.StdEncoding.EncodeToString(data)
		r.Output = &enc
		r.OK = true
	}
	// where the code lies and starts: the lowest address of the lines, the label `start` when there is one
	if len(r.Lines) > 0 {
		lo, hi := math.MaxInt, 0
		for _, l := range r.Lines {
			lo = min(lo, l.Addr)
			hi = max(hi, l.Addr+l.Size)
		}
		r.Start, r.End = &lo, &hi
		exec := lo
		for _, x := range r.Symbols {
			if x.Kind == "label" && strings.EqualFold(x.Name, "start") {
				exec = int(x.Value)
			}
		}
		r.Exec = &exec
	}
	return r, nil
}

// jsonString: a define's value as text (a number without a fraction as an integer)
func jsonString(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case float64:
		if x == math.Trunc(x) && math.Abs(x) < 1e15 {
			return strconv.FormatInt(int64(x), 10)
		}
		return strconv.FormatFloat(x, 'f', -1, 64)
	}
	b, _ := json.Marshal(v)
	return string(b)
}

func atoi(s string) int {
	n := 0
	for _, c := range s {
		if c < '0' || c > '9' {
			break
		}
		n = n*10 + int(c-'0')
	}
	return n
}

func parseHex(s string) int {
	n := 0
	for _, c := range strings.ToLower(s) {
		switch {
		case c >= '0' && c <= '9':
			n = n*16 + int(c-'0')
		case c >= 'a' && c <= 'f':
			n = n*16 + int(c-'a') + 10
		default:
			return n
		}
	}
	return n
}

// lastLines: the last three lines of a text, one line
func lastLines(text string) string {
	lines := strings.Split(strings.TrimSpace(strings.ReplaceAll(text, "\r\n", "\n")), "\n")
	if len(lines) > 3 {
		lines = lines[len(lines)-3:]
	}
	return strings.TrimSpace(strings.Join(lines, " "))
}

// ServeHTTP: the routes of /api/rat (r.URL.Path is the full path)
func (a *API) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch r.Method + " " + r.URL.Path {
	case "GET /api/rat/status":
		version, cpus := a.readVersion(), a.readCPUs()
		a.mu.Lock()
		var exe any
		if a.exe != "" {
			exe = a.exe
		}
		body := map[string]any{"available": a.exe != "", "exe": exe, "version": version, "cpus": cpus}
		a.mu.Unlock()
		core.WriteJSON(w, 200, body)
	case "POST /api/rat/assemble":
		var req request
		if err := core.ReadJSON(r, maxBody, &req); err != nil {
			core.Fail(w, err)
			return
		}
		res, err := a.assemble(&req)
		if err != nil {
			core.Fail(w, err)
			return
		}
		core.WriteJSON(w, 200, res)
	default:
		core.WriteJSON(w, 404, map[string]any{"error": "not found"})
	}
}
