package main

// The module's face as the plugin uses it (open, feed, next, pointer,
// key, close), run natively, against a scripted server.

import (
	"bytes"
	"crypto/des"
	"encoding/binary"
	"reflect"
	"testing"
)

func u16(n int) []byte        { return binary.BigEndian.AppendUint16(nil, uint16(n)) }
func u32(n int) []byte        { return binary.BigEndian.AppendUint32(nil, uint32(n)) }
func cat(bs ...[]byte) []byte { return bytes.Join(bs, nil) }

// events takes the events waiting, their bytes copied.
func events() []event {
	var out []event
	for next() != evNone {
		e := cur
		e.data = append([]byte(nil), e.data...)
		out = append(out, e)
	}
	return out
}

func put(b []byte) int32 {
	bufAt(int32(len(b)))
	copy(in, b)
	return int32(len(b))
}

// serve gives the session what the server sent, and the events it made.
func serve(b []byte) []event {
	feed(put(b))
	return events()
}

func sends(es []event) [][]byte {
	var out [][]byte
	for _, e := range es {
		if e.kind == evSend {
			out = append(out, e.data)
		}
	}
	return out
}

func rects(es []event) []event {
	var out []event
	for _, e := range es {
		if e.kind == evRect {
			out = append(out, e)
		}
	}
	return out
}

func px(n int, p ...byte) []byte { return bytes.Repeat(p, n) }

// signIn opens a session with no password on a 4 by 2 screen named vm.
func signIn(t *testing.T) {
	t.Helper()
	t.Cleanup(func() { closeSession(); events() })
	open(put(nil))
	if es := events(); len(es) != 0 {
		t.Fatalf("before the server said anything: %+v", es)
	}
	if got := sends(serve([]byte("RFB 003.008\n"))); !reflect.DeepEqual(got, [][]byte{[]byte("RFB 003.008\n")}) {
		t.Fatalf("its version: %q", got)
	}
	if got := sends(serve([]byte{1, 1})); !reflect.DeepEqual(got, [][]byte{{1}}) {
		t.Fatalf("its security: %v", got)
	}
	if got := sends(serve(u32(0))); !reflect.DeepEqual(got, [][]byte{{1}}) {
		t.Fatalf("shared: %v", got)
	}
	es := serve(cat(u16(4), u16(2), make([]byte, 16), u32(2), []byte("vm")))
	if len(es) < 4 || es[0].kind != evResize || es[0].w != 4 || es[0].h != 2 {
		t.Fatalf("its size first: %+v", es)
	}
	ready := false
	for _, e := range es {
		ready = ready || (e.kind == evReady && string(e.data) == "vm")
	}
	if !ready {
		t.Fatalf("it said it's ready, with its name: %+v", es)
	}
	if s := sends(es); len(s) != 2 || !bytes.Equal(s[1], cat([]byte{3, 0}, u16(0), u16(0), u16(4), u16(2))) {
		t.Fatalf("its pixel format and encodings, then the whole screen asked for: %v", s)
	}
}

func TestPointerDrawnIn(t *testing.T) {
	signIn(t)
	// The screen in Raw, grey, and the pointer's picture: one red pixel, hotspot 0, 0.
	es := serve(cat([]byte{0, 0}, u16(2),
		u16(0), u16(0), u16(4), u16(2), u32(encRaw), px(8, 9, 9, 9, 0),
		u16(0), u16(0), u16(1), u16(1), u32(encCursor), []byte{255, 0, 0, 0, 0x80}))
	r := rects(es)
	if len(r) != 1 || !bytes.Equal(r[0].data, px(8, 9, 9, 9, 255)) {
		t.Fatalf("the screen, before the pointer's been over it: %+v", r)
	}
	var cursor []event
	for _, e := range es {
		if e.kind == evCursor {
			cursor = append(cursor, e)
		}
	}
	if len(cursor) != 1 || cursor[0].w != 1 || cursor[0].h != 1 {
		t.Fatalf("its pointer's picture: %+v", cursor)
	}

	pointer(2, 1, 4)
	es = events()
	if r := rects(es); len(r) != 1 || r[0].x != 2 || r[0].y != 1 || r[0].w != 1 || !bytes.Equal(r[0].data, []byte{255, 0, 0, 255}) {
		t.Fatalf("the pointer drawn where it went: %+v", r)
	}
	if s := sends(es); !reflect.DeepEqual(s, [][]byte{cat([]byte{5, 4}, u16(2), u16(1))}) {
		t.Fatalf("the pointer sent: %v", s)
	}
	// Moved on: what was under it again, and the pointer where it is.
	pointer(3, 1, 0)
	if r := rects(events()); len(r) != 2 || r[0].x != 2 || !bytes.Equal(r[0].data, []byte{9, 9, 9, 255}) || r[1].x != 3 || !bytes.Equal(r[1].data, []byte{255, 0, 0, 255}) {
		t.Fatalf("moved on: %+v", r)
	}
	// Past the screen, it stays at its edge.
	pointer(99, -5, 0)
	if s := sends(events()); !reflect.DeepEqual(s, [][]byte{cat([]byte{5, 0}, u16(3), u16(0))}) {
		t.Fatalf("held to the screen: %v", s)
	}

	// A copy within the screen takes the window's pixels, the pointer's
	// picture with them: what's under where it went is drawn again, and
	// the pointer where it is.
	pointer(0, 0, 0)
	events()
	es = serve(cat([]byte{0, 0}, u16(1), u16(2), u16(0), u16(2), u16(2), u32(encCopyRect), u16(0), u16(0)))
	var kinds []int
	for _, e := range es {
		kinds = append(kinds, e.kind)
	}
	if r := rects(es); len(kinds) < 3 || kinds[0] != evCopy || len(r) != 1 || r[0].x != 2 || r[0].y != 0 || !bytes.Equal(r[0].data, []byte{9, 9, 9, 255}) {
		t.Fatalf("after a copy from under the pointer: %v %+v", kinds, r)
	}

	// No picture any more: the window's pointer, and the screen under it.
	es = serve(cat([]byte{0, 0}, u16(1), u16(0), u16(0), u16(0), u16(0), u32(encCursor)))
	if r := rects(es); len(r) != 1 || r[0].x != 0 || r[0].y != 0 || !bytes.Equal(r[0].data, []byte{9, 9, 9, 255}) {
		t.Fatalf("its picture gone: %+v", r)
	}
}

func TestKeys(t *testing.T) {
	signIn(t)
	key(0x61, 0x1e, 1)
	if s := sends(events()); !reflect.DeepEqual(s, [][]byte{cat([]byte{4, 1, 0, 0}, u32(0x61))}) {
		t.Fatalf("by its keysym, where the server takes no scancodes: %v", s)
	}
	// QEMU's extended key events, once the server says it takes them.
	serve(cat([]byte{0, 0}, u16(1), u16(0), u16(0), u16(0), u16(0), u32(encQEMUKeys)))
	key(0x61, 0x1e, 0)
	if s := sends(events()); !reflect.DeepEqual(s, [][]byte{cat([]byte{255, 0, 0, 0}, u32(0x61), u32(0x1e))}) {
		t.Fatalf("with its scancode: %v", s)
	}
}

func TestEnds(t *testing.T) {
	// The server refusing it says why.
	open(put(nil))
	serve([]byte("RFB 003.008\n"))
	es := serve(cat([]byte{0}, u32(9), []byte("no screen")))
	if len(es) != 1 || es[0].kind != evEnd || string(es[0].data) != "the server refused the connection: no screen" {
		t.Fatalf("refused: %+v", es)
	}

	// Closed as asked: an end with no why.
	signIn(t)
	closeSession()
	if es := events(); len(es) != 1 || es[0].kind != evEnd || len(es[0].data) != 0 {
		t.Fatalf("closed: %+v", es)
	}
}

// VNC's DES key is the password's bytes each bit-reversed: "a" (0x61)
// is 0x86.
func TestRespondReversesKeyBits(t *testing.T) {
	var challenge [16]byte
	copy(challenge[:], "0123456789abcdef")
	block, _ := des.NewCipher([]byte{0x86, 0, 0, 0, 0, 0, 0, 0})
	var want [16]byte
	block.Encrypt(want[:8], challenge[:8])
	block.Encrypt(want[8:], challenge[8:])
	if got, _ := respond("a", challenge); got != want {
		t.Errorf("respond(a) % x, want % x", got, want)
	}
}
