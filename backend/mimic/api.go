package mimic

// The HTTP/JSON + Server-Sent-Events API of mimic, under /api/mimic - the routes and the JSON of
// /api/vice, so that the debugger of the IDE (vice.js, debugview.js) works with either:
//   GET  events                 the events: status, stopped, resumed, checkpoint, jam, exit, log
//   GET  status                 { available, exe, running, connected, stopped, pc, machine, version }
//   POST start { machine, model, args, exe, cartridge }, stop, pause, continue, step { count, over }, return,
//        reset { hard }, joystick { port, value }, keyboard { text } (the CPC, the Atari, the ZX81)
//   POST load { name, prg (base64), run } - a .prg; or { name, data (base64), format, load, exec }: format
//        "prg", "xex" (the Atari), "amsdos-bin" (a CPC binary: poked and CALLed), "cpc-ascii" (a BASIC
//        listing on a disc, RUN), "atascii-lst" (an Atari BASIC listing, typed in, RUN), "a26" (a 2600
//        cartridge: inserted, the console powers up), "adf" (an Amiga disk: into DF0:, a hard reset boots it),
//        "zx81-p" (a ZX81 .P file: into the tape slot, LOAD "" typed - it runs the line its NXTLIN names),
//        "nes", "sfc", "col", "vec" (a cartridge of the NES, the SNES, the ColecoVision, the Vectrex: inserted,
//        the machine powers up), "apple-bin" (an Apple II binary with its DOS 3.3 header: poked, CALLed),
//        "macdsk" (a Macintosh 400K/800K disk: into the internal drive, a hard reset boots its boot blocks),
//        "apple-ascii" (an Applesoft listing: typed into the Apple II, RUN)
//   start's cartridge: a BASIC extension of the C64 plugged in ("simons", "tsb" - cartridges.go; status.cartridge)
//   start's machine: mimic's id (atari8, zx81 ...; "atari800xl" is taken for atari8), model: mimic's
//        (800xl, 130xe, 800 ...; 500; zx81, ts1000; iie, iiplus; plus)
//   GET  registers, POST registers { a: 1, ... }; GET memory ?start&end&bank, POST memory { start,
//        data (base64), bank } - bank: a memory space of mimic (GET banks); GET display;
//   GET  disasm ?start&count  mimic's disassembly of the machine's CPU (the 6809 of the Vectrex)
//   GET  stream ?fps&screen     WebSocket: the raw stream of mimic's preview server, passed through (its
//        messages: crates/emu-preview/src/raw.rs of mimic - palette indices, only the changed lines)
//   GET/POST checkpoints, GET/POST/PUT/PATCH/DELETE checkpoints/<id>
//   The BASIC debugger (machines whose BASIC mimic follows: status.basic { dialect, granularity }; the C64,
//   the VIC-20, the PET; with its cartridge Simons' BASIC and TSB on the C64): a stop carries
//   basic { mode, line, statement, depth, kind, step, bp }
//   GET  basic                  { info, list { lines [{ line, addr, text, statements, raw }], current },
//        vars { vars }, stack { frames, depth }, breaks [{ bp, line, statement, enabled, hits }] }
//   GET  basic/array ?name&first&count, POST basic/var { name, index, value }
//   POST basic/breaks { line, statement, enabled } -> { bp }, POST basic/breaks/<bp> { enabled },
//        DELETE basic/breaks/<bp>
//   POST basic/step { kind: statement | line | over | out } -> the stop, or { running: true } when the
//        program has not come to it yet (an INPUT waits); POST basic/runto { line, statement }
// keyboard types on the machines with a keyboard table (the CPC, the Atari, the ZX81, the Apple II, the ZX Spectrum, the MSX, the
// BBC Micro, the TRS-80, the TI-99/4A, the MEGA65): 501 for the others.
// More formats of load: "tap" (a ZX Spectrum tape: LOAD "" typed), "msx-rom", "ti99-cart" and "chf" (cartridges; chf: a Videocart
// of the Saba Videoplay / the Fairchild Channel F, whose F8 has PC0 as pc), "imsai-bin" (a memory
// image at 0), "trs80-cmd", "bbc-bin" and "cbm" on the MEGA65 (poked in, started by a typed SYSTEM, CALL or SYS), "msx-ascii",
// "bbc-ascii", "trs80-ascii" and "ti-ascii" (BASIC listings, typed in and RUN).
// Numbers may be sent as 49152, "49152", "$c000" or "0xc000"; flags as true, 1, "1" or "true". Addresses go
// to $ffff, on the Amiga, the Macintosh and the SNES to $ffffff (register values of the 68000 to $ffffffff); a memory read is 64 KB at most.

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"nerdsuite/backend/core"
	"nerdsuite/backend/emu"
)

const prefix = "/api/mimic"

// maxBody: the largest request (a program in base64)
const maxBody = 32 * 1024 * 1024

// heartbeat: how often the event streams get a comment, so that no proxy closes them
const heartbeat = 15 * time.Second

// API: the bridge and the clients of its events
type API struct {
	env    core.Env
	tmpDir string
	b      *bridge

	mu      sync.Mutex
	clients map[*sseClient]struct{}

	closed    chan struct{}
	closeOnce sync.Once
}

// New: the API; the programs loaded go to env.TmpDir (else nerdsuite-mimic in the temp folder)
func New(env core.Env) *API { return newAPI(env, bridgeOptions{}) }

func newAPI(env core.Env, opts bridgeOptions) *API {
	tmp := env.TmpDir
	if tmp == "" {
		tmp = filepath.Join(os.TempDir(), "nerdsuite-mimic")
	}
	if env.Settings == nil {
		env.Settings = core.NewSettings("")
	}
	a := &API{env: env, tmpDir: tmp, clients: map[*sseClient]struct{}{}, closed: make(chan struct{})}
	a.b = newBridge(env.Settings, opts)
	a.b.listener = func(event string, data any) {
		if event == "status" {
			data = a.statusOf(data.(status))
		}
		a.broadcast(event, data)
	}
	go a.heartbeat()
	return a
}

// Close: the event streams end and mimic is stopped
func (a *API) Close() {
	a.closeOnce.Do(func() {
		close(a.closed)
		a.mu.Lock()
		for c := range a.clients {
			c.end()
		}
		a.clients = map[*sseClient]struct{}{}
		a.mu.Unlock()
		a.b.stop()
	})
}

// apiStatus: the status the IDE shows
type apiStatus struct {
	Available bool    `json:"available"`
	Exe       *string `json:"exe"`
	Running   bool    `json:"running"`
	Connected bool    `json:"connected"`
	Stopped   bool    `json:"stopped"`
	PC        *int    `json:"pc"`
	Machine   *string `json:"machine"`
	Version   *string `json:"version"`
	// the BASIC debugger of the machine: { dialect, granularity, space }, null when it has none
	Basic *basicInfo `json:"basic"`
	// the BASIC extension plugged in as a cartridge (simons, tsb), null: none
	Cartridge *string `json:"cartridge"`
}

func (a *API) status() apiStatus { return a.statusOf(a.b.status()) }

func (a *API) statusOf(s status) apiStatus {
	exe := s.Exe
	if !s.Running {
		exe = strp(FindExecutable(a.env.Settings))
	}
	return apiStatus{Available: exe != nil, Exe: exe, Running: s.Running, Connected: s.Connected, Stopped: s.Stopped,
		PC: s.PC, Machine: s.Machine, Version: s.Version, Basic: s.Basic, Cartridge: s.Cartridge}
}

// ---------------------------------------------------------------- the events

type sseClient struct {
	mu     sync.Mutex
	queue  [][]byte
	notify chan struct{}
	done   chan struct{}
	once   sync.Once
}

func newClient() *sseClient {
	return &sseClient{notify: make(chan struct{}, 1), done: make(chan struct{})}
}

func (c *sseClient) push(msg []byte) {
	c.mu.Lock()
	c.queue = append(c.queue, msg)
	c.mu.Unlock()
	select {
	case c.notify <- struct{}{}:
	default:
	}
}

func (c *sseClient) take() [][]byte {
	c.mu.Lock()
	defer c.mu.Unlock()
	q := c.queue
	c.queue = nil
	return q
}

func (c *sseClient) end() { c.once.Do(func() { close(c.done) }) }

func (a *API) broadcast(event string, data any) {
	body, err := json.Marshal(data)
	if err != nil {
		return
	}
	msg := []byte(fmt.Sprintf("event: %s\ndata: %s\n\n", event, body))
	a.mu.Lock()
	defer a.mu.Unlock()
	for c := range a.clients {
		c.push(msg)
	}
}

func (a *API) heartbeat() {
	t := time.NewTicker(heartbeat)
	defer t.Stop()
	for {
		select {
		case <-a.closed:
			return
		case <-t.C:
			a.mu.Lock()
			for c := range a.clients {
				c.push([]byte(": ping\n\n"))
			}
			a.mu.Unlock()
		}
	}
}

// openStream: the WebSocket /stream of mimic's preview server for the page - the handshake goes to mimic
// as the browser sent it, then the bytes are copied both ways (the picture to the page, its input to
// mimic) until one side closes; mimic ending closes it as well
func (a *API) openStream(w http.ResponseWriter, r *http.Request) error {
	port := a.b.preview()
	if port == 0 {
		return mErr(409, "mimic is not running")
	}
	if !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") || r.Header.Get("Sec-WebSocket-Key") == "" {
		return mErr(426, "WebSocket only")
	}
	hj, isHijacker := w.(http.Hijacker)
	if !isHijacker {
		return mErr(500, "the connection cannot be taken over")
	}
	up, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 5*time.Second)
	if err != nil {
		return mErr(502, "the picture of mimic: %v", err)
	}
	q := url.Values{}
	for _, k := range []string{"fps", "screen"} {
		if v := r.URL.Query().Get(k); v != "" {
			q.Set(k, v)
		}
	}
	req := fmt.Sprintf("GET /stream?%s HTTP/1.1\r\nHost: 127.0.0.1:%d\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n", q.Encode(), port)
	for _, k := range []string{"Sec-WebSocket-Key", "Sec-WebSocket-Version"} {
		if v := r.Header.Get(k); v != "" {
			req += k + ": " + v + "\r\n"
		}
	}
	if _, err := io.WriteString(up, req+"\r\n"); err != nil {
		up.Close()
		return mErr(502, "the picture of mimic: %v", err)
	}
	conn, rw, err := hj.Hijack()
	if err != nil {
		up.Close()
		return mErr(500, "the connection cannot be taken over: %v", err)
	}
	done := make(chan struct{})
	go func() {
		select {
		case <-a.closed:
		case <-done:
		}
		conn.Close()
		up.Close()
	}()
	go func() {
		io.Copy(up, rw) // what the browser sent after the request (buffered) and from now on
		up.Close()
	}()
	io.Copy(conn, up)
	close(done)
	return nil
}

func (a *API) openEvents(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Content-Type", "text/event-stream; charset=utf-8")
	h.Set("Cache-Control", "no-cache, no-transform")
	h.Set("Connection", "keep-alive")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	rc := http.NewResponseController(w)
	rc.SetWriteDeadline(time.Time{}) // the stream stays open
	c := newClient()
	st, _ := json.Marshal(a.status())
	c.push([]byte("retry: 2000\n\n"))
	c.push([]byte(fmt.Sprintf("event: status\ndata: %s\n\n", st)))
	select {
	case <-a.closed:
		return
	default:
	}
	a.mu.Lock()
	a.clients[c] = struct{}{}
	a.mu.Unlock()
	defer func() {
		a.mu.Lock()
		delete(a.clients, c)
		a.mu.Unlock()
	}()
	for {
		for _, msg := range c.take() {
			if _, err := w.Write(msg); err != nil {
				return
			}
		}
		rc.Flush()
		select {
		case <-r.Context().Done():
			return
		case <-c.done:
			return
		case <-c.notify:
		}
	}
}

// ---------------------------------------------------------------- the values of a request

var hexNumber = regexp.MustCompile(`^(\$|0[xX])([0-9a-fA-F]+)$`)

// num: a number of a request (a JSON number, or a text: decimal, $hex, 0xhex) in [lo, hi]; def when absent
func num(v any, name string, lo, hi int, def *int) (int, error) {
	var f float64
	switch x := v.(type) {
	case nil:
		if def != nil {
			return *def, nil
		}
		return 0, mErr(400, "'%s' is missing", name)
	case float64:
		f = x
	case string:
		x = strings.TrimSpace(x)
		if x == "" && def != nil {
			return *def, nil
		}
		if m := hexNumber.FindStringSubmatch(x); m != nil {
			n, err := strconv.ParseInt(m[2], 16, 64)
			if err != nil {
				return 0, mErr(400, "'%s' must be a number", name)
			}
			f = float64(n)
		} else if n, err := strconv.ParseFloat(x, 64); err == nil {
			f = n
		} else {
			return 0, mErr(400, "'%s' must be a number", name)
		}
	default:
		return 0, mErr(400, "'%s' must be a number", name)
	}
	if math.Trunc(f) != f || f < float64(lo) || f > float64(hi) {
		return 0, mErr(400, "'%s' must be an integer from %d to %d", name, lo, hi)
	}
	return int(f), nil
}

// flag: a flag of a request
func flag(v any, def bool) bool {
	switch x := v.(type) {
	case nil:
		return def
	case bool:
		return x
	case float64:
		return x != 0
	case string:
		x = strings.ToLower(strings.TrimSpace(x))
		return x == "1" || x == "true" || x == "yes" || x == "on"
	}
	return def
}

func b64(v any, name string) ([]byte, error) {
	s, ok := v.(string)
	if !ok {
		return nil, mErr(400, "'%s' must be base64", name)
	}
	data, err := base64.StdEncoding.DecodeString(strings.TrimSpace(s))
	if err != nil {
		return nil, mErr(400, "'%s' must be base64", name)
	}
	return data, nil
}

// ---------------------------------------------------------------- the routes

// ServeHTTP: every route under /api/mimic
func (a *API) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Path
	if path != prefix && !strings.HasPrefix(path, prefix+"/") {
		core.WriteJSON(w, 404, map[string]any{"error": "not found"})
		return
	}
	if err := a.route(w, r, path); err != nil {
		core.Fail(w, err)
	}
}

func ok(w http.ResponseWriter, v any) error {
	core.WriteJSON(w, 200, v)
	return nil
}

func answer[T any](w http.ResponseWriter, v T, err error) error {
	if err != nil {
		return err
	}
	return ok(w, v)
}

var okBody = map[string]any{"ok": true}

// adfSize: an Amiga DD disk - 80 cylinders, 2 sides, 11 sectors of 512 bytes
const adfSize = 901120

var checkpointPath = regexp.MustCompile(`^/checkpoints/([0-9]+)$`)
var basicBreakPath = regexp.MustCompile(`^/basic/breaks/([0-9]+)$`)

// basicLineTop: the highest line number a BASIC breakpoint takes (mimic: 32 bits; no dialect goes further)
const basicLineTop = 0xffffff

// basicPlace: the line and, when given, the statement (0: the first) of a request
func basicPlace(body map[string]any) (map[string]any, error) {
	line, err := num(body["line"], "line", 0, basicLineTop, nil)
	if err != nil {
		return nil, err
	}
	args := map[string]any{"line": line}
	if body["statement"] != nil {
		st, err := num(body["statement"], "statement", 0, 0xffff, nil)
		if err != nil {
			return nil, err
		}
		args["statement"] = st
	}
	return args, nil
}

// load: a program into the machine, by its format
func (a *API) load(w http.ResponseWriter, body map[string]any) error {
	name, _ := body["name"].(string)
	format, _ := body["format"].(string)
	field := "data"
	if _, has := body["prg"]; has {
		format, field = "prg", "prg"
	}
	if format == "" {
		format = "prg"
	}
	data, err := b64(body[field], field)
	if err != nil {
		return err
	}
	if len(data) == 0 {
		return mErr(400, "'%s' is empty", field)
	}
	opt := func(k string) (*int, error) {
		if body[k] == nil {
			return nil, nil
		}
		n, err := num(body[k], k, 0, 0xffff, nil)
		return &n, err
	}
	machine := a.b.machineIs()
	stem := strings.TrimSuffix(filepath.Base(strings.ReplaceAll(name, "\\", "/")), filepath.Ext(name))
	if stem == "" || stem == "." || stem == "/" {
		stem = "program"
	}
	switch {
	case format == "prg" && slices.Contains(Commodore, machine), format == "xex" && machine == "atari8",
		format == "a26" && machine == "atari2600", format == "nes" && machine == "nes", format == "sfc" && machine == "snes",
		format == "col" && machine == "coleco", format == "vec" && machine == "vectrex",
		format == "msx-rom" && machine == "msx", format == "ti99-cart" && machine == "ti99", format == "imsai-bin" && machine == "imsai",
		format == "chf" && machine == "channelf":
		if format == "prg" && len(data) < 3 {
			return mErr(400, "'prg' must contain a load address and data")
		}
		if format != "prg" {
			name = stem + "." + format
		}
		// mimic knows a cartridge file by a few extensions (.crt, .car, .a26, .vec - media-backends: kind_for)
		// and its slot reads the image for what it is: the NES, the SNES, the ColecoVision, the MSX and the
		// TI-99/4A and the Videoplay get .crt; the IMSAI's program slot takes a .bin (loaded to address 0)
		switch format {
		case "nes", "sfc", "col", "msx-rom", "ti99-cart", "chf":
			name = stem + ".crt"
		case "imsai-bin":
			name = stem + ".bin"
		}
		file, err := writeTemp(a.tmpDir, name, data)
		if err != nil {
			return err
		}
		_, err = a.b.load(file, flag(body["run"], true))
		return answer(w, a.status(), err)
	case format == "apple-bin" && machine == "apple2":
		// a DOS 3.3 binary file: the load address and the length before the code (ACME's apple format)
		if len(data) < 5 {
			return mErr(400, "an Apple II binary holds its load address, its length and the code: %d bytes are too few", len(data))
		}
		at, n := int(data[0])|int(data[1])<<8, int(data[2])|int(data[3])<<8
		code := data[4:]
		if n > 0 && n <= len(code) {
			code = code[:n]
		}
		start := at
		if exec, err := opt("exec"); err != nil {
			return err
		} else if exec != nil {
			start = *exec
		}
		_, err := a.b.loadBinary(code, at, start)
		return answer(w, a.status(), err)
	case format == "macdsk" && machine == "mac":
		if len(data) != 409600 && len(data) != 819200 {
			return mErr(400, "a Macintosh disk image is 409600 (400K) or 819200 (800K) bytes, not %d", len(data))
		}
		file, err := writeTemp(a.tmpDir, stem+".dsk", data)
		if err != nil {
			return err
		}
		_, err = a.b.loadADF(file)
		return answer(w, a.status(), err)
	case format == "amsdos-bin" && machine == "cpc":
		load, err := opt("load")
		if err != nil {
			return err
		}
		exec, err := opt("exec")
		if err != nil {
			return err
		}
		code, at, start, err := emu.AmsdosBinary(data, load, exec)
		if err != nil {
			return mErr(400, "%v", err)
		}
		_, err = a.b.loadBinary(code, at, start)
		return answer(w, a.status(), err)
	case format == "atascii-lst" && machine == "atari8", format == "apple-ascii" && machine == "apple2",
		format == "msx-ascii" && machine == "msx", format == "bbc-ascii" && machine == "bbc",
		format == "trs80-ascii" && machine == "trs80", format == "ti-ascii" && machine == "ti99":
		_, err := a.b.loadListing(data)
		return answer(w, a.status(), err)
	case format == "bbc-bin" && machine == "bbc":
		// the code as it lies in the memory: load is where, exec where it starts
		load, err := opt("load")
		if err != nil {
			return err
		}
		if load == nil {
			return mErr(400, "a BBC Micro binary needs its load address ('load')")
		}
		start := *load
		if exec, err := opt("exec"); err != nil {
			return err
		} else if exec != nil {
			start = *exec
		}
		_, err = a.b.loadBinary(data, *load, start)
		return answer(w, a.status(), err)
	case format == "trs80-cmd" && machine == "trs80":
		blocks, entry, err := cmdBlocks(data)
		if err != nil {
			return mErr(400, "%v", err)
		}
		_, err = a.b.loadBlocks(blocks, entry)
		return answer(w, a.status(), err)
	case (format == "cbm" || format == "prg") && machine == "mega65":
		// a .prg: its load address before the code; SYS starts it at exec (else at the load address)
		if len(data) < 3 {
			return mErr(400, "'prg' must contain a load address and data")
		}
		at := int(data[0]) | int(data[1])<<8
		start := at
		if exec, err := opt("exec"); err != nil {
			return err
		} else if exec != nil {
			start = *exec
		}
		_, err := a.b.loadBinary(data[2:], at, start)
		return answer(w, a.status(), err)
	case format == "tap" && machine == "spectrum":
		if len(data) < 4 {
			return mErr(400, "a .TAP file holds blocks with their lengths: %d bytes are too few", len(data))
		}
		file, err := writeTemp(a.tmpDir, stem+".tap", data)
		if err != nil {
			return err
		}
		_, err = a.b.loadTape(file)
		return answer(w, a.status(), err)
	case format == "cpc-ascii" && machine == "cpc":
		dsk, run, err := emu.CPCDisk(stem, "ascii", data, nil, nil)
		if err != nil {
			return mErr(400, "%v", err)
		}
		file, err := writeTemp(a.tmpDir, run+".dsk", dsk)
		if err != nil {
			return err
		}
		_, err = a.b.loadDisk(file, run)
		return answer(w, a.status(), err)
	case format == "zx81-p" && machine == "zx81":
		if len(data) < 0x75 {
			return mErr(400, "a .P file holds the system variables from $4009 and the program: %d bytes are too few", len(data))
		}
		file, err := writeTemp(a.tmpDir, stem+".p", data)
		if err != nil {
			return err
		}
		_, err = a.b.loadTape(file)
		return answer(w, a.status(), err)
	case format == "adf" && machine == "amiga":
		if len(data) != adfSize {
			return mErr(400, "an ADF is %d bytes (a DD disk), not %d", adfSize, len(data))
		}
		file, err := writeTemp(a.tmpDir, stem+".adf", data)
		if err != nil {
			return err
		}
		_, err = a.b.loadADF(file)
		return answer(w, a.status(), err)
	}
	return mErr(400, "mimic's %s does not load the format '%s'", machine, format)
}

// cmdBlocks: the load blocks of a TRS-80 /CMD file (type 1: a length, an address, the bytes; a length of 0, 1
// or 2 means 256, 257 or 258) and its entry (type 2); other records are skipped
func cmdBlocks(data []byte) ([]memBlock, int, error) {
	var blocks []memBlock
	entry := -1
	for i := 0; i+1 < len(data); {
		kind, n := data[i], int(data[i+1])
		i += 2
		switch kind {
		case 0x01:
			if n < 3 {
				n += 256
			}
			if i+n > len(data) {
				return nil, 0, fmt.Errorf("the /CMD file ends in a block")
			}
			blocks = append(blocks, memBlock{int(data[i]) | int(data[i+1])<<8, data[i+2 : i+n]})
			i += n
		case 0x02:
			if i+2 > len(data) {
				return nil, 0, fmt.Errorf("the /CMD file ends in its entry")
			}
			entry = int(data[i]) | int(data[i+1])<<8
			i = len(data)
		default:
			if n == 0 {
				n = 256
			}
			i += n
		}
	}
	if len(blocks) == 0 {
		return nil, 0, fmt.Errorf("the /CMD file holds no code")
	}
	if entry < 0 {
		entry = blocks[0].at
	}
	return blocks, entry, nil
}

func (a *API) route(w http.ResponseWriter, r *http.Request, path string) error {
	method := strings.ToUpper(r.Method)
	sub := strings.TrimRight(path[len(prefix):], "/")
	q := r.URL.Query()
	query := func(name string) any {
		if !q.Has(name) {
			return nil
		}
		return q.Get(name)
	}
	switch method + " " + sub {
	case "GET /events":
		a.openEvents(w, r)
		return nil
	case "GET /status":
		return ok(w, a.status())
	case "GET /stream":
		return a.openStream(w, r)
	}

	body := map[string]any{}
	if method == "POST" || method == "PUT" || method == "PATCH" {
		if err := core.ReadJSON(r, maxBody, &body); err != nil {
			return err
		}
		if body == nil {
			body = map[string]any{}
		}
	}
	zero := 0
	top, valTop := addrTop(a.b.machineIs()), valueTop(a.b.machineIs())
	switch method + " " + sub {
	case "POST /start":
		machine := "c64"
		if m, _ := body["machine"].(string); m != "" {
			machine = m
		}
		if m, ok := machineAliases[machine]; ok {
			machine = m
		}
		var args []string
		if v, has := body["args"]; has && v != nil {
			list, isList := v.([]any)
			if !isList {
				return mErr(400, "'args' must be an array")
			}
			for _, x := range list {
				args = append(args, fmt.Sprint(x))
			}
		}
		exe, _ := body["exe"].(string)
		model, _ := body["model"].(string)
		cartridge, _ := body["cartridge"].(string)
		if _, err := a.b.start(startOpts{machine: machine, model: model, exe: exe, args: args, cartridge: cartridge}); err != nil {
			return err
		}
		return ok(w, a.status())
	case "POST /stop":
		a.b.stop()
		return ok(w, a.status())
	case "POST /load":
		if !a.b.running() {
			return mErr(409, "mimic is not running")
		}
		return a.load(w, body)
	case "POST /pause":
		s, err := a.b.pause()
		return answer(w, s, err)
	case "POST /continue":
		if _, err := a.b.resume(); err != nil {
			return err
		}
		return ok(w, a.status())
	case "POST /step":
		one := 1
		count, err := num(body["count"], "count", 1, 0xffff, &one)
		if err != nil {
			return err
		}
		s, err := a.b.step(count, flag(body["over"], false))
		return answer(w, s, err)
	case "POST /return":
		s, err := a.b.stepReturn()
		return answer(w, s, err)
	case "POST /reset":
		if _, err := a.b.resetCPU(flag(body["hard"], false)); err != nil {
			return err
		}
		return ok(w, a.status())
	case "GET /registers":
		v, err := a.b.getRegisters()
		return answer(w, v, err)
	case "POST /registers":
		values := map[string]int{}
		for k, v := range body {
			n, err := num(v, k, 0, valTop, nil)
			if err != nil {
				return err
			}
			values[k] = n
		}
		v, err := a.b.setRegisters(values)
		return answer(w, v, err)
	case "GET /memory":
		start, err := num(query("start"), "start", 0, top, &zero)
		if err != nil {
			return err
		}
		def := min(top, start+255)
		end, err := num(query("end"), "end", 0, top, &def)
		if err != nil {
			return err
		}
		if end < start {
			return mErr(400, "'end' must be >= 'start'")
		}
		if end-start >= 0x10000 {
			return mErr(400, "a read is 64 KB at most")
		}
		bk, err := num(query("bank"), "bank", 0, 0xffff, &zero)
		if err != nil {
			return err
		}
		data, err := a.b.readMemory(start, end, bk)
		if err != nil {
			return err
		}
		return ok(w, map[string]any{"start": start, "end": end, "data": base64.StdEncoding.EncodeToString(data)})
	case "GET /disasm":
		start, err := num(query("start"), "start", 0, top, &zero)
		if err != nil {
			return err
		}
		def := 32
		count, err := num(query("count"), "count", 1, 256, &def)
		if err != nil {
			return err
		}
		lines, err := a.b.disassemble(start, count)
		if err != nil {
			return err
		}
		return ok(w, map[string]any{"start": start, "lines": lines})
	case "POST /memory":
		start, err := num(body["start"], "start", 0, top, nil)
		if err != nil {
			return err
		}
		data, err := b64(body["data"], "data")
		if err != nil {
			return err
		}
		if len(data) == 0 {
			return mErr(400, "'data' is empty")
		}
		if start+len(data) > top+1 {
			return mErr(400, "data exceeds address space")
		}
		bk, err := num(body["bank"], "bank", 0, 0xffff, &zero)
		if err != nil {
			return err
		}
		if err := a.b.writeMemory(start, data, bk); err != nil {
			return err
		}
		return ok(w, okBody)
	case "GET /banks":
		v, err := a.b.getBanks()
		return answer(w, v, err)
	case "GET /checkpoints":
		v, err := a.b.listCheckpoints()
		return answer(w, v, err)
	case "POST /checkpoints":
		start, err := num(body["start"], "start", 0, top, nil)
		if err != nil {
			return err
		}
		end, err := num(body["end"], "end", 0, top, &start)
		if err != nil {
			return err
		}
		if end < start {
			return mErr(400, "'end' must be >= 'start'")
		}
		o := checkpointOpts{start: start, end: end, exec: flag(body["exec"], true), load: flag(body["load"], false),
			store: flag(body["store"], false), enabled: flag(body["enabled"], true), temporary: flag(body["temporary"], false),
			stop: flag(body["stop"], true)}
		if !o.exec && !o.load && !o.store {
			return mErr(400, "one of exec/load/store must be true")
		}
		if c, _ := body["condition"].(string); strings.TrimSpace(c) != "" {
			o.condition = strings.TrimSpace(c)
		}
		if o.space, err = num(body["memspace"], "memspace", 0, 0xffff, &zero); err != nil {
			return err
		}
		v, err := a.b.setCheckpoint(o)
		return answer(w, v, err)
	case "GET /display":
		d, err := a.b.getDisplay()
		if err != nil {
			return err
		}
		return ok(w, map[string]any{"width": d.width, "height": d.height, "innerX": 0, "innerY": 0,
			"innerWidth": d.width, "innerHeight": d.height, "rgba": base64.StdEncoding.EncodeToString(d.rgba)})
	case "POST /keyboard":
		text, isText := body["text"].(string)
		if !isText {
			return mErr(400, "'text' must be a string")
		}
		if err := a.b.typeText(text); err != nil {
			return err
		}
		return ok(w, okBody)
	case "GET /basic":
		v, err := a.b.basicView()
		return answer(w, v, err)
	case "GET /basic/array":
		name, _ := query("name").(string)
		if name == "" {
			return mErr(400, "'name' is missing")
		}
		first, err := num(query("first"), "first", 0, 0xffffff, &zero)
		if err != nil {
			return err
		}
		def := 256
		count, err := num(query("count"), "count", 1, 4096, &def)
		if err != nil {
			return err
		}
		v, err := a.b.basicCall("basic_array", map[string]any{"name": name, "first": first, "count": count})
		return answer(w, v, err)
	case "POST /basic/var":
		name, _ := body["name"].(string)
		if name == "" {
			return mErr(400, "'name' is missing")
		}
		args := map[string]any{"name": name}
		switch body["value"].(type) {
		case float64, string:
			args["value"] = body["value"]
		default:
			return mErr(400, "'value' must be a number or a string")
		}
		if body["index"] != nil {
			index, err := num(body["index"], "index", 0, 0xffffff, nil)
			if err != nil {
				return err
			}
			args["index"] = index
		}
		if _, err := a.b.basicCall("basic_set_var", args); err != nil {
			return err
		}
		return ok(w, okBody)
	case "POST /basic/breaks":
		args, err := basicPlace(body)
		if err != nil {
			return err
		}
		args["enabled"] = flag(body["enabled"], true)
		v, err := a.b.basicCall("basic_break_add", args)
		return answer(w, v, err)
	case "POST /basic/step":
		kind, _ := body["kind"].(string)
		if kind == "" {
			kind = "line"
		}
		if !slices.Contains([]string{"statement", "line", "over", "out"}, kind) {
			return mErr(400, "'kind' is statement, line, over or out")
		}
		s, stopped, err := a.b.basicStep(kind)
		if err != nil {
			return err
		}
		if !stopped {
			return ok(w, map[string]any{"running": true})
		}
		return ok(w, s)
	case "POST /basic/runto":
		// runs until the program reaches the line: its stop comes as an event
		args, err := basicPlace(body)
		if err != nil {
			return err
		}
		if _, err := a.b.basicCall("basic_run_to", args); err != nil {
			return err
		}
		return ok(w, a.status())
	case "POST /joystick":
		two := 2
		port, err := num(body["port"], "port", 1, 2, &two)
		if err != nil {
			return err
		}
		value, err := num(body["value"], "value", 0, 0xffff, &zero)
		if err != nil {
			return err
		}
		if err := a.b.setJoystick(port, value); err != nil {
			return err
		}
		return ok(w, okBody)
	}

	if m := basicBreakPath.FindStringSubmatch(sub); m != nil {
		n, err := strconv.ParseUint(m[1], 10, 32)
		if err != nil {
			return mErr(400, "'id' must be a number")
		}
		switch method {
		case "POST", "PUT", "PATCH":
			if _, err := a.b.basicCall("basic_break_enable", map[string]any{"bp": n, "enabled": flag(body["enabled"], true)}); err != nil {
				return err
			}
			return ok(w, okBody)
		case "DELETE":
			if _, err := a.b.basicCall("basic_break_remove", map[string]any{"bp": n}); err != nil {
				return err
			}
			return ok(w, okBody)
		}
	}
	if m := checkpointPath.FindStringSubmatch(sub); m != nil {
		n, err := strconv.ParseUint(m[1], 10, 32)
		if err != nil {
			return mErr(400, "'id' must be a number")
		}
		id := uint32(n)
		switch method {
		case "POST", "PUT", "PATCH":
			enabled, has := body["enabled"]
			if !has {
				v, err := a.b.getCheckpoint(id)
				return answer(w, v, err)
			}
			v, err := a.b.toggleCheckpoint(id, flag(enabled, false))
			return answer(w, v, err)
		case "GET":
			v, err := a.b.getCheckpoint(id)
			return answer(w, v, err)
		case "DELETE":
			if err := a.b.deleteCheckpoint(id); err != nil {
				return err
			}
			return ok(w, okBody)
		}
	}
	return mErr(404, "no route %s %s", method, path)
}
