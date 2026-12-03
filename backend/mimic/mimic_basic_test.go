package mimic

import (
	"strings"
	"testing"
	"time"
)

// fakeBasic: the BASIC debugger of the fake's VIC-20 - where its program is, a variable, its breakpoints
type fakeBasic struct {
	line int
	a    float64
	bps  []map[string]any
	next int
}

// basic: the BASIC debugger of the fake - the VIC-20 has one (a step goes to the next line, "out" does not
// end: an INPUT waits; a run to a line stops there), the other machines answer as an older mimic does
func (f *fakeMimic) basic(req map[string]any) (any, []any, bool) {
	cmd, _ := req["cmd"].(string)
	if f.machine != "vic20" || !strings.HasPrefix(cmd, "basic_") {
		return nil, nil, false
	}
	b := &f.bas
	n := func(k string) int { v, _ := req[k].(float64); return int(v) }
	if b.line == 0 {
		b.line = 10
	}
	state := func() map[string]any {
		return map[string]any{"mode": "running", "line": b.line, "statement": 0, "addr": 0x1001, "depth": 0}
	}
	stop := func(reason map[string]any) []any {
		f.running = false
		reason["mode"], reason["line"], reason["statement"] = "running", b.line, 0
		return []any{map[string]any{"event": "resumed", "pc": f.reg["PC"]}, map[string]any{"event": "stopped", "pc": f.reg["PC"], "reason": reason}}
	}
	switch cmd {
	case "basic_info":
		return map[string]any{"dialect": "Toy BASIC", "granularity": "statement", "space": 0}, nil, true
	case "basic_state":
		return state(), nil, true
	case "basic_list":
		return map[string]any{"lines": []any{map[string]any{"line": 10, "addr": 0x1001, "text": "A=1:B=2", "statements": []int{0, 4}, "raw": ""}},
			"current": state()}, nil, true
	case "basic_vars":
		return map[string]any{"vars": []any{map[string]any{"name": "A", "type": "float", "addr": 0x1100, "value": b.a}}}, nil, true
	case "basic_array":
		return map[string]any{"name": req["name"], "first": n("first"), "values": []any{1, 2, 3}[:min(3, n("count"))]}, nil, true
	case "basic_set_var":
		b.a, _ = req["value"].(float64)
		return map[string]any{}, nil, true
	case "basic_stack":
		return map[string]any{"frames": []any{map[string]any{"kind": "gosub", "line": 10, "statement": 1}}, "depth": 1}, nil, true
	case "basic_break_add":
		b.next++
		b.bps = append(b.bps, map[string]any{"bp": b.next, "line": n("line"), "statement": req["statement"], "enabled": req["enabled"], "hits": 0})
		return map[string]any{"bp": b.next}, nil, true
	case "basic_break_remove", "basic_break_enable":
		for i, x := range b.bps {
			if x["bp"] == n("bp") {
				if cmd == "basic_break_remove" {
					b.bps = append(b.bps[:i:i], b.bps[i+1:]...)
				} else {
					x["enabled"] = req["enabled"]
				}
				return map[string]any{}, nil, true
			}
		}
		return nil, nil, false // an unknown breakpoint: an error
	case "basic_break_list":
		list := []any{}
		for _, x := range b.bps {
			list = append(list, x)
		}
		return list, nil, true
	case "basic_step":
		if req["kind"] == "out" {
			f.running = true
			return map[string]any{"running": true}, []any{map[string]any{"event": "resumed", "pc": f.reg["PC"]}}, true
		}
		b.line += 10
		return map[string]any{"running": true}, stop(map[string]any{"kind": "basic_step", "step": req["kind"]}), true
	case "basic_run_to":
		b.line = n("line")
		return map[string]any{"running": true}, stop(map[string]any{"kind": "basic_step", "step": "run_to"}), true
	}
	return nil, nil, false
}

// lastStop: the last stop the bridge told its listeners of
func lastStop(ev *events) *basicPos {
	ev.mu.Lock()
	defer ev.mu.Unlock()
	for i := len(ev.list) - 1; i >= 0; i-- {
		if s, isStop := ev.data[i].(stopInfo); isStop && ev.list[i] == "stopped" {
			return s.Basic
		}
	}
	return nil
}

// TestBasicDebugger: the BASIC debugger of a machine that has one - its view, variables, breakpoints, steps
// (a stop carries where the program is and why BASIC ended the run)
func TestBasicDebugger(t *testing.T) {
	_, srv, _, ev := newFakeMachine(t, "vic20")
	st := do(t, srv, "GET", "/api/mimic/status", ``, 200)
	if b, _ := st["basic"].(map[string]any); b == nil || b["dialect"] != "Toy BASIC" || b["granularity"] != "statement" {
		t.Fatalf("status: %v", st)
	}
	if bp := do(t, srv, "POST", "/api/mimic/basic/breaks", `{"line":30}`, 200); bp["bp"] != float64(1) {
		t.Fatalf("breakpoint: %v", bp)
	}
	do(t, srv, "POST", "/api/mimic/basic/breaks", `{}`, 400)
	do(t, srv, "POST", "/api/mimic/basic/breaks/1", `{"enabled":false}`, 200)
	do(t, srv, "POST", "/api/mimic/basic/var", `{"name":"A","value":42}`, 200)
	do(t, srv, "POST", "/api/mimic/basic/var", `{"name":"A"}`, 400)
	do(t, srv, "POST", "/api/mimic/basic/var", `{"value":1}`, 400)
	v := do(t, srv, "GET", "/api/mimic/basic", ``, 200)
	list, _ := v["list"].(map[string]any)
	vars, _ := v["vars"].(map[string]any)
	stack, _ := v["stack"].(map[string]any)
	info, _ := v["info"].(map[string]any)
	breaks, _ := v["breaks"].([]any)
	if list == nil || vars == nil || stack == nil || info == nil || len(breaks) != 1 {
		t.Fatalf("view: %v", v)
	}
	if len(list["lines"].([]any)) != 1 || vars["vars"].([]any)[0].(map[string]any)["value"] != float64(42) ||
		stack["depth"] != float64(1) || breaks[0].(map[string]any)["enabled"] != false || info["dialect"] != "Toy BASIC" {
		t.Fatalf("view: %v", v)
	}
	if a := do(t, srv, "GET", "/api/mimic/basic/array?name=F&count=2", ``, 200); len(a["values"].([]any)) != 2 {
		t.Fatalf("array: %v", a)
	}
	do(t, srv, "GET", "/api/mimic/basic/array", ``, 400)

	// a step: the stop with the line and the reason, as the answer and as the event
	s := do(t, srv, "POST", "/api/mimic/basic/step", `{"kind":"over"}`, 200)
	b, _ := s["basic"].(map[string]any)
	if b == nil || b["line"] != float64(20) || b["kind"] != "basic_step" || b["step"] != "over" || b["mode"] != "running" || s["pc"] == nil {
		t.Fatalf("step: %v", s)
	}
	if p := lastStop(ev); p == nil || p.Line == nil || *p.Line != 20 || p.Kind != "basic_step" {
		t.Fatalf("stopped event: %#v", p)
	}
	do(t, srv, "POST", "/api/mimic/basic/step", `{"kind":"sideways"}`, 400)
	// a step that does not end in time: the program runs on
	if r := do(t, srv, "POST", "/api/mimic/basic/step", `{"kind":"out"}`, 200); r["running"] != true {
		t.Fatalf("a step still running: %v", r)
	}
	// run to a line: the stop comes as an event
	do(t, srv, "POST", "/api/mimic/basic/runto", `{"line":30}`, 200)
	for deadline := time.Now().Add(2 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		if p := lastStop(ev); p != nil && p.Line != nil && *p.Line == 30 && p.Step == "run_to" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("no stop at line 30: %#v", lastStop(ev))
		}
	}
	// a pause too says where the program is
	if p := do(t, srv, "POST", "/api/mimic/pause", ``, 200); p["basic"] == nil {
		t.Fatalf("pause: %v", p)
	}
	do(t, srv, "DELETE", "/api/mimic/basic/breaks/1", ``, 200)
	do(t, srv, "DELETE", "/api/mimic/basic/breaks/1", ``, 400)
}

// TestBasicDebuggerMissing: a machine without the BASIC debugger (or an older mimic)
func TestBasicDebuggerMissing(t *testing.T) {
	_, srv, _, _ := newFake(t)
	if st := do(t, srv, "GET", "/api/mimic/status", ``, 200); st["basic"] != nil {
		t.Fatalf("status: %v", st)
	}
	do(t, srv, "GET", "/api/mimic/basic", ``, 400)
	do(t, srv, "POST", "/api/mimic/basic/step", `{}`, 400)
	if p := do(t, srv, "POST", "/api/mimic/pause", ``, 200); p["basic"] != nil {
		t.Fatalf("pause: %v", p)
	}
}
