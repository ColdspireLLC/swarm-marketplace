// A VNC (RFB 3.3–3.8) client with no connection of its own: what the
// server sends is fed in (feed), and what it does comes out as events
// (events.go): bytes to send the server, a rect of the screen's pixels,
// a rect copied within it, its size, its name as it's ready, why it
// ended. The plugin's WebSocket carries the bytes; its framebuffer
// (swarm.framebuffer) draws the pixels.
//
// Encodings: Raw, CopyRect and ZRLE (zlib-compressed tiles, which QEMU
// sends well over a slow link), with the DesktopSize and Cursor
// pseudo-encodings and QEMU's extended key events. Security: None and
// VNC authentication. Adapted from Swarm's own client (internal/vnc).
package main

import (
	"bufio"
	"crypto/des"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
)

const (
	encRaw         = 0
	encCopyRect    = 1
	encZRLE        = 16
	encDesktopSize = -223
	encCursor      = -239
	encQEMUKeys    = -258
)

const (
	maxSide = 8192
	maxText = 1 << 20
)

// client is a session: the server's bytes come through r, as feed gives
// them; its screen is fb, four bytes a pixel (R, G, B, 255).
type client struct {
	r      *bufio.Reader
	w, h   int
	fb     []byte
	qemu   bool
	zsrc   *zfeed
	zr     io.ReadCloser
	tile   []byte
	tiles  tiles
	closed bool

	// The server's picture of the pointer (RGBA, alpha 0 or 255), and
	// its hotspot; the pointer's place, once it's been there. A rect told
	// has it drawn in, as the screen shows under the pointer.
	cur        []byte
	curW, curH int
	hotX, hotY int
	px, py     int
	ptrSeen    bool
}

func newClient(src io.Reader) *client {
	return &client{r: bufio.NewReaderSize(src, 64<<10), tile: make([]byte, 4*64*64)}
}

// run speaks to the server until the session ends, and says why.
func (c *client) run(password string) error {
	if err := c.handshake(password); err != nil {
		return err
	}
	for {
		t, err := c.r.ReadByte()
		if err != nil {
			return err
		}
		switch t {
		case 0:
			if err := c.update(); err != nil {
				return err
			}
			c.request(true)
		case 1: // a colour map: not asked for
			var h struct {
				Pad      byte
				First, N uint16
			}
			if err := binary.Read(c.r, binary.BigEndian, &h); err != nil {
				return err
			}
			if _, err := c.r.Discard(int(h.N) * 6); err != nil {
				return err
			}
		case 2: // the bell
			emit(event{kind: evBell})
		case 3: // the server's clipboard: not used
			var h struct {
				Pad [3]byte
				N   int32
			}
			if err := binary.Read(c.r, binary.BigEndian, &h); err != nil {
				return err
			}
			n := int(h.N)
			if n < 0 {
				n = -n
			}
			if n > maxText {
				return errors.New("the server sent too large a clipboard")
			}
			if _, err := c.r.Discard(n); err != nil {
				return err
			}
		default:
			return fmt.Errorf("the server sent a message this client doesn't know (%d)", t)
		}
	}
}

func (c *client) handshake(password string) error {
	var v [12]byte
	if _, err := io.ReadFull(c.r, v[:]); err != nil {
		return fmt.Errorf("the server said nothing VNC: %w", err)
	}
	var major, minor int
	if _, err := fmt.Sscanf(string(v[:]), "RFB %03d.%03d\n", &major, &minor); err != nil || major != 3 {
		return fmt.Errorf("the server doesn't speak VNC (it said %q)", string(v[:]))
	}
	switch {
	case minor >= 8:
		minor = 8
	case minor >= 7:
		minor = 7
	default:
		minor = 3
	}
	send([]byte(fmt.Sprintf("RFB 003.%03d\n", minor)))
	var sec uint32
	if minor == 3 {
		if err := binary.Read(c.r, binary.BigEndian, &sec); err != nil {
			return err
		}
		if sec == 0 {
			return c.reason("the server refused the connection")
		}
	} else {
		n, err := c.r.ReadByte()
		if err != nil {
			return err
		}
		if n == 0 {
			return c.reason("the server refused the connection")
		}
		types := make([]byte, n)
		if _, err := io.ReadFull(c.r, types); err != nil {
			return err
		}
		has := func(t byte) bool {
			for _, x := range types {
				if x == t {
					return true
				}
			}
			return false
		}
		switch {
		case has(2) && (password != "" || !has(1)):
			sec = 2
		case has(1):
			sec = 1
		default:
			return fmt.Errorf("the server asks for a kind of security this client doesn't speak (%v)", types)
		}
		send([]byte{byte(sec)})
	}
	switch sec {
	case 1:
	case 2:
		if password == "" {
			return errors.New("the server asks for a password, and none was given")
		}
		var challenge [16]byte
		if _, err := io.ReadFull(c.r, challenge[:]); err != nil {
			return err
		}
		resp, err := respond(password, challenge)
		if err != nil {
			return err
		}
		send(resp[:])
	default:
		return fmt.Errorf("the server asks for a kind of security this client doesn't speak (%d)", sec)
	}
	if minor == 8 || sec != 1 {
		var result uint32
		if err := binary.Read(c.r, binary.BigEndian, &result); err != nil {
			return err
		}
		if result != 0 {
			if minor == 8 {
				return c.reason("the server refused the password")
			}
			return errors.New("the server refused the password")
		}
	}
	// ClientInit: shared, so Proxmox's own console may stay open too.
	send([]byte{1})
	var init struct {
		W, H uint16
		PF   [16]byte
		N    uint32
	}
	if err := binary.Read(c.r, binary.BigEndian, &init); err != nil {
		return err
	}
	if init.N > 4096 {
		return errors.New("the server's name is too long")
	}
	name := make([]byte, init.N)
	if _, err := io.ReadFull(c.r, name); err != nil {
		return err
	}
	if init.W == 0 || init.H == 0 || init.W > maxSide || init.H > maxSide {
		return fmt.Errorf("the server's screen is %d by %d", init.W, init.H)
	}
	c.resize(int(init.W), int(init.H))
	// Pixels as RGBA holds them: R, G, B, then a byte unused.
	pf := []byte{0, 0, 0, 0, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 0, 8, 16, 0, 0, 0}
	encs := []int32{encCopyRect, encZRLE, encRaw, encDesktopSize, encCursor, encQEMUKeys}
	msg := make([]byte, 4+4*len(encs))
	msg[0] = 2
	binary.BigEndian.PutUint16(msg[2:], uint16(len(encs)))
	for i, e := range encs {
		binary.BigEndian.PutUint32(msg[4+4*i:], uint32(e))
	}
	send(append(pf, msg...))
	emit(event{kind: evReady, data: name})
	c.request(false)
	return nil
}

func (c *client) reason(what string) error {
	var n uint32
	if err := binary.Read(c.r, binary.BigEndian, &n); err != nil || n > 4096 {
		return errors.New(what)
	}
	b := make([]byte, n)
	if _, err := io.ReadFull(c.r, b); err != nil || n == 0 {
		return errors.New(what)
	}
	return fmt.Errorf("%s: %s", what, b)
}

// respond is VNC authentication's answer to a challenge: DES with the
// password's first eight bytes, each byte's bits reversed.
func respond(password string, challenge [16]byte) ([16]byte, error) {
	var key [8]byte
	copy(key[:], password)
	for i, b := range key {
		var r byte
		for j := 0; j < 8; j++ {
			if b&(1<<j) != 0 {
				r |= 0x80 >> j
			}
		}
		key[i] = r
	}
	var out [16]byte
	block, err := des.NewCipher(key[:])
	if err != nil {
		return out, err
	}
	block.Encrypt(out[:8], challenge[:8])
	block.Encrypt(out[8:], challenge[8:])
	return out, nil
}

func (c *client) resize(w, h int) {
	c.w, c.h = w, h
	c.fb = make([]byte, 4*w*h)
	for i := 3; i < len(c.fb); i += 4 {
		c.fb[i] = 255
	}
	emit(event{kind: evResize, w: w, h: h})
}

func (c *client) request(incremental bool) {
	m := []byte{3, 0, 0, 0, 0, 0, 0, 0, 0, 0}
	if incremental {
		m[1] = 1
	}
	binary.BigEndian.PutUint16(m[6:], uint16(c.w))
	binary.BigEndian.PutUint16(m[8:], uint16(c.h))
	send(m)
}

// update reads a framebuffer update, and tells each rect it changed.
func (c *client) update() error {
	var h struct {
		Pad byte
		N   uint16
	}
	if err := binary.Read(c.r, binary.BigEndian, &h); err != nil {
		return err
	}
	for i := 0; i < int(h.N); i++ {
		var r struct {
			X, Y, W, H uint16
			Enc        int32
		}
		if err := binary.Read(c.r, binary.BigEndian, &r); err != nil {
			return err
		}
		x, y, w, hh := int(r.X), int(r.Y), int(r.W), int(r.H)
		switch r.Enc {
		case encDesktopSize:
			if w == 0 || hh == 0 || w > maxSide || hh > maxSide {
				return fmt.Errorf("the server's screen became %d by %d", w, hh)
			}
			c.resize(w, hh)
			continue
		case encQEMUKeys:
			c.qemu = true
			continue
		case encCursor:
			if err := c.readCursor(x, y, w, hh); err != nil {
				return err
			}
			continue
		}
		if x+w > c.w || y+hh > c.h {
			return fmt.Errorf("the server drew outside its screen (%d,%d %dx%d)", x, y, w, hh)
		}
		var err error
		switch r.Enc {
		case encRaw:
			err = c.readRaw(x, y, w, hh)
		case encCopyRect:
			err = c.copyRect(x, y, w, hh)
			continue
		case encZRLE:
			err = c.readZRLE(x, y, w, hh)
		default:
			err = fmt.Errorf("the server sent an encoding not asked for (%d)", r.Enc)
		}
		if err != nil {
			return err
		}
		c.drawn(x, y, w, hh)
	}
	emit(event{kind: evFlush})
	return nil
}

// drawn tells a rect of the screen, its pixels as they are now, with the
// pointer's picture drawn in where it's over it.
func (c *client) drawn(x, y, w, h int) {
	x, y, w, h = clip(x, y, w, h, 0, 0, c.w, c.h)
	if w <= 0 || h <= 0 {
		return
	}
	out := make([]byte, 4*w*h)
	for j := 0; j < h; j++ {
		copy(out[4*w*j:4*w*(j+1)], c.fb[4*((y+j)*c.w+x):])
	}
	if cx, cy, cw, ch := c.cursorRect(); cw > 0 {
		ix, iy, iw, ih := clip(cx, cy, cw, ch, x, y, w, h)
		for j := iy; j < iy+ih; j++ {
			for i := ix; i < ix+iw; i++ {
				s := c.cur[4*((j-cy)*c.curW+i-cx):]
				if s[3] != 0 {
					d := out[4*((j-y)*w+i-x):]
					d[0], d[1], d[2] = s[0], s[1], s[2]
				}
			}
		}
	}
	emit(event{kind: evRect, x: x, y: y, w: w, h: h, data: out})
}

// cursorRect is where the pointer's picture is drawn: none (w 0) without
// one, or before the pointer's been over the screen.
func (c *client) cursorRect() (x, y, w, h int) {
	if c.cur == nil || !c.ptrSeen {
		return 0, 0, 0, 0
	}
	return c.px - c.hotX, c.py - c.hotY, c.curW, c.curH
}

// clip is the rect x, y, w, h within the rect cx, cy, cw, ch.
func clip(x, y, w, h, cx, cy, cw, ch int) (int, int, int, int) {
	x0, y0 := max(x, cx), max(y, cy)
	x1, y1 := min(x+w, cx+cw), min(y+h, cy+ch)
	return x0, y0, max(0, x1-x0), max(0, y1-y0)
}

// redrawCursor tells the rects the pointer's picture was in and is in,
// once change has moved or changed it.
func (c *client) redrawCursor(change func()) {
	ox, oy, ow, oh := c.cursorRect()
	change()
	nx, ny, nw, nh := c.cursorRect()
	if ow > 0 && nw > 0 && ox < nx+nw && nx < ox+ow && oy < ny+nh && ny < oy+oh {
		x0, y0 := min(ox, nx), min(oy, ny)
		c.drawn(x0, y0, max(ox+ow, nx+nw)-x0, max(oy+oh, ny+nh)-y0)
		return
	}
	if ow > 0 {
		c.drawn(ox, oy, ow, oh)
	}
	if nw > 0 {
		c.drawn(nx, ny, nw, nh)
	}
}

func (c *client) readRaw(x, y, w, h int) error {
	row := make([]byte, 4*w)
	for j := 0; j < h; j++ {
		if _, err := io.ReadFull(c.r, row); err != nil {
			return err
		}
		d := c.fb[4*((y+j)*c.w+x):]
		for i := 0; i < w; i++ {
			d[4*i], d[4*i+1], d[4*i+2], d[4*i+3] = row[4*i], row[4*i+1], row[4*i+2], 255
		}
	}
	return nil
}

func (c *client) copyRect(x, y, w, h int) error {
	var src struct{ X, Y uint16 }
	if err := binary.Read(c.r, binary.BigEndian, &src); err != nil {
		return err
	}
	sx, sy := int(src.X), int(src.Y)
	if sx+w > c.w || sy+h > c.h {
		return errors.New("the server copied from outside its screen")
	}
	tmp := make([]byte, 4*w*h)
	for j := 0; j < h; j++ {
		copy(tmp[4*w*j:4*w*(j+1)], c.fb[4*((sy+j)*c.w+sx):])
	}
	for j := 0; j < h; j++ {
		copy(c.fb[4*((y+j)*c.w+x):4*((y+j)*c.w+x+w)], tmp[4*w*j:])
	}
	emit(event{kind: evCopy, x: x, y: y, w: w, h: h, sx: sx, sy: sy})
	// The window copied the pointer's picture with what was under it:
	// what's really there where it went, and the pointer where it is.
	if cx, cy, cw, ch := c.cursorRect(); cw > 0 {
		if ix, iy, iw, ih := clip(cx, cy, cw, ch, sx, sy, w, h); iw > 0 && ih > 0 {
			c.drawn(ix+x-sx, iy+y-sy, iw, ih)
		}
		if _, _, iw, ih := clip(cx, cy, cw, ch, x, y, w, h); iw > 0 && ih > 0 {
			c.drawn(cx, cy, cw, ch)
		}
	}
	return nil
}

func (c *client) readCursor(hotX, hotY, w, h int) error {
	if w > 256 || h > 256 {
		return errors.New("the server's cursor is too large")
	}
	if w == 0 || h == 0 {
		c.redrawCursor(func() { c.cur = nil })
		emit(event{kind: evCursor})
		return nil
	}
	pix := make([]byte, 4*w*h)
	mask := make([]byte, (w+7)/8*h)
	if _, err := io.ReadFull(c.r, pix); err != nil {
		return err
	}
	if _, err := io.ReadFull(c.r, mask); err != nil {
		return err
	}
	out := make([]byte, 4*w*h)
	stride := (w + 7) / 8
	for j := 0; j < h; j++ {
		for i := 0; i < w; i++ {
			o := 4 * (j*w + i)
			out[o], out[o+1], out[o+2] = pix[o], pix[o+1], pix[o+2]
			if mask[j*stride+i/8]&(0x80>>(i%8)) != 0 {
				out[o+3] = 255
			}
		}
	}
	c.redrawCursor(func() { c.cur, c.curW, c.curH, c.hotX, c.hotY = out, w, h, hotX, hotY })
	emit(event{kind: evCursor, x: hotX, y: hotY, w: w, h: h})
	return nil
}

// pointer moves the pointer to x, y with the buttons of mask held.
func (c *client) pointer(x, y int, mask uint8) {
	x, y = max(0, min(x, c.w-1)), max(0, min(y, c.h-1))
	if x != c.px || y != c.py || !c.ptrSeen {
		c.redrawCursor(func() { c.px, c.py, c.ptrSeen = x, y, true })
	}
	m := []byte{5, mask, 0, 0, 0, 0}
	binary.BigEndian.PutUint16(m[2:], uint16(x))
	binary.BigEndian.PutUint16(m[4:], uint16(y))
	send(m)
}

// key presses or lets go of a key: its keysym, and its XT scancode for a
// QEMU server, which then types it in the guest's own layout.
func (c *client) key(keysym, scancode uint32, down bool) {
	d := byte(0)
	if down {
		d = 1
	}
	if c.qemu && scancode != 0 {
		m := []byte{255, 0, 0, d, 0, 0, 0, 0, 0, 0, 0, 0}
		binary.BigEndian.PutUint32(m[4:], keysym)
		binary.BigEndian.PutUint32(m[8:], scancode)
		send(m)
		return
	}
	m := []byte{4, d, 0, 0, 0, 0, 0, 0}
	binary.BigEndian.PutUint32(m[4:], keysym)
	send(m)
}
