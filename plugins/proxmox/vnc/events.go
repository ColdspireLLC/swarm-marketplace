package main

// The module's face to plugin code: numbers in and out, and bytes through
// its memory.
//
//   - buf(n) is where the next n bytes in go (a password for open, what
//     the server sent for feed): the plugin writes them there.
//   - open(len) starts a session with the password in buf; feed(len)
//     gives it what came from the server. Each returns how many events
//     wait.
//   - next() takes the next event, and says its kind (0: none); ev_x,
//     ev_y, ev_w, ev_h, ev_sx, ev_sy, ev_ptr and ev_len say the rest.
//   - pointer(x, y, buttons) and key(keysym, scancode, down) make what's
//     sent for them, as events too; close() ends the session.
//
// The session reads what the server sent as a stream (client.go), on a
// goroutine of its own: feed hands it the bytes and returns once it's
// read them all and waits for more, so its code reads as a connection's.

import "io"

// Kinds of event.
const (
	evNone   = 0
	evSend   = 1 // bytes for the server: ptr, len
	evRect   = 2 // a rect of the screen: x, y, w, h, its RGBA at ptr, len
	evCopy   = 3 // a rect copied within it: from sx, sy to x, y, w by h
	evResize = 4 // its size: w, h
	evReady  = 5 // it's open: the server's name at ptr, len
	evEnd    = 6 // it ended: why at ptr, len ("" as asked)
	evCursor = 7 // the server draws the pointer: w by h (0 by 0: none), hotspot x, y; the rects have it drawn in
	evBell   = 8
	evFlush  = 9 // an update's end: what came since is a whole picture
)

type event struct {
	kind               int
	x, y, w, h, sx, sy int
	data               []byte
}

var (
	queue []event
	cur   event
	in    []byte
	sess  *session
)

func emit(e event)  { queue = append(queue, e) }
func send(b []byte) { emit(event{kind: evSend, data: b}) }

// session is a client on its goroutine, fed through want and got.
type session struct {
	c    *client
	want chan struct{}
	got  chan []byte
	done chan struct{}
	left []byte
}

func (s *session) Read(p []byte) (int, error) {
	for len(s.left) == 0 {
		s.want <- struct{}{}
		b := <-s.got
		if b == nil {
			return 0, io.EOF
		}
		s.left = b
	}
	n := copy(p, s.left)
	s.left = s.left[n:]
	return n, nil
}

// settle waits until the session wants more, or has ended.
func (s *session) settle() {
	select {
	case <-s.want:
	case <-s.done:
	}
}

//go:wasmexport buf
func bufAt(n int32) int32 {
	if int(n) > cap(in) {
		in = make([]byte, n)
	}
	in = in[:n]
	if n == 0 {
		return 0
	}
	return ptrOf(in)
}

//go:wasmexport open
func open(n int32) int32 {
	closeSession()
	password := string(in[:n])
	s := &session{want: make(chan struct{}), got: make(chan []byte), done: make(chan struct{})}
	s.c = newClient(s)
	sess = s
	go func() {
		err := s.c.run(password)
		why := ""
		if err != nil && !(err == io.EOF && s.c.closed) {
			why = err.Error()
		}
		emit(event{kind: evEnd, data: []byte(why)})
		close(s.done)
	}()
	s.settle()
	return int32(len(queue))
}

//go:wasmexport feed
func feed(n int32) int32 {
	s := sess
	if s == nil || n <= 0 {
		return int32(len(queue))
	}
	select {
	case <-s.done:
		return int32(len(queue))
	default:
	}
	s.got <- append([]byte(nil), in[:n]...)
	s.settle()
	return int32(len(queue))
}

//go:wasmexport next
func next() int32 {
	if len(queue) == 0 {
		cur = event{}
		return evNone
	}
	cur, queue = queue[0], queue[1:]
	return int32(cur.kind)
}

//go:wasmexport ev_x
func evX() int32 { return int32(cur.x) }

//go:wasmexport ev_y
func evY() int32 { return int32(cur.y) }

//go:wasmexport ev_w
func evW() int32 { return int32(cur.w) }

//go:wasmexport ev_h
func evH() int32 { return int32(cur.h) }

//go:wasmexport ev_sx
func evSX() int32 { return int32(cur.sx) }

//go:wasmexport ev_sy
func evSY() int32 { return int32(cur.sy) }

//go:wasmexport ev_ptr
func evPtr() int32 {
	if len(cur.data) == 0 {
		return 0
	}
	return ptrOf(cur.data)
}

//go:wasmexport ev_len
func evLen() int32 { return int32(len(cur.data)) }

//go:wasmexport pointer
func pointer(x, y, buttons int32) {
	if sess != nil {
		sess.c.pointer(int(x), int(y), uint8(buttons))
	}
}

//go:wasmexport key
func key(keysym, scancode, down int32) {
	if sess != nil {
		sess.c.key(uint32(keysym), uint32(scancode), down != 0)
	}
}

//go:wasmexport close
func closeSession() {
	s := sess
	if s == nil {
		return
	}
	sess = nil
	select {
	case <-s.done:
		return
	default:
	}
	s.c.closed = true
	s.got <- nil
	<-s.done
}

func main() {}
