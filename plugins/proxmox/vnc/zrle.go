// ZRLE (RFC 6143 7.7.6): a rect's 64 by 64 tiles, each raw, one colour,
// a palette's packed indices, or runs, through one zlib stream the whole
// connection long. A pixel is three bytes: R, G, B. From Swarm's own
// client (internal/vnc/zrle.go).
package main

import (
	"compress/zlib"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
)

// zfeed is what of the zlib stream has come and the inflater hasn't
// read. It reads byte by byte (an io.ByteReader), so the inflater takes
// no more than it needs: the server flushes at each rect's end, and what
// the rect holds inflates from what came with it.
type zfeed struct {
	b []byte
}

func (z *zfeed) Read(p []byte) (int, error) {
	if len(z.b) == 0 {
		return 0, io.ErrUnexpectedEOF
	}
	n := copy(p, z.b)
	z.b = z.b[n:]
	return n, nil
}

func (z *zfeed) ReadByte() (byte, error) {
	if len(z.b) == 0 {
		return 0, io.ErrUnexpectedEOF
	}
	b := z.b[0]
	z.b = z.b[1:]
	return b, nil
}

// maxZRLE is the most a rect's compressed data may weigh.
const maxZRLE = 64 << 20

func (c *client) readZRLE(x, y, w, h int) error {
	var n uint32
	if err := binary.Read(c.r, binary.BigEndian, &n); err != nil {
		return err
	}
	if n > maxZRLE {
		return errors.New("the server sent too large a ZRLE rect")
	}
	data := make([]byte, n)
	if _, err := io.ReadFull(c.r, data); err != nil {
		return err
	}
	if c.zsrc == nil {
		c.zsrc = &zfeed{}
	}
	c.zsrc.b = append(c.zsrc.b, data...)
	if c.zr == nil {
		zr, err := zlib.NewReader(c.zsrc)
		if err != nil {
			return fmt.Errorf("the server's ZRLE didn't inflate: %w", err)
		}
		c.zr = zr
	}
	c.tiles.r = c.zr
	for ty := y; ty < y+h; ty += 64 {
		th := min(64, y+h-ty)
		for tx := x; tx < x+w; tx += 64 {
			tw := min(64, x+w-tx)
			if err := c.tiles.tile(c.tile, tw, th); err != nil {
				return fmt.Errorf("the server's ZRLE didn't decode: %w", err)
			}
			for j := 0; j < th; j++ {
				copy(c.fb[4*((ty+j)*c.w+tx):], c.tile[4*tw*j:4*tw*(j+1)])
			}
		}
	}
	return nil
}

type tiles struct {
	r   io.Reader
	one [1]byte
	pal [128][4]byte
}

func (t *tiles) byte() (byte, error) {
	_, err := io.ReadFull(t.r, t.one[:])
	return t.one[0], err
}

func (t *tiles) pixel() ([4]byte, error) {
	var p [3]byte
	_, err := io.ReadFull(t.r, p[:])
	return [4]byte{p[0], p[1], p[2], 255}, err
}

// tile decodes a tile of w by h into out, four bytes a pixel, w a row.
func (t *tiles) tile(out []byte, w, h int) error {
	sub, err := t.byte()
	if err != nil {
		return err
	}
	n := w * h
	put := func(i int, p [4]byte) { copy(out[4*i:4*i+4], p[:]) }
	switch {
	case sub == 0:
		raw := make([]byte, 3*n)
		if _, err := io.ReadFull(t.r, raw); err != nil {
			return err
		}
		for i := 0; i < n; i++ {
			out[4*i], out[4*i+1], out[4*i+2], out[4*i+3] = raw[3*i], raw[3*i+1], raw[3*i+2], 255
		}
	case sub == 1:
		p, err := t.pixel()
		if err != nil {
			return err
		}
		for i := 0; i < n; i++ {
			put(i, p)
		}
	case sub <= 16:
		size := int(sub)
		for i := 0; i < size; i++ {
			if t.pal[i], err = t.pixel(); err != nil {
				return err
			}
		}
		bits := 4
		switch {
		case size == 2:
			bits = 1
		case size <= 4:
			bits = 2
		}
		row := (w*bits + 7) / 8
		packed := make([]byte, row*h)
		if _, err := io.ReadFull(t.r, packed); err != nil {
			return err
		}
		mask := byte(1<<bits - 1)
		for j := 0; j < h; j++ {
			for i := 0; i < w; i++ {
				bit := i * bits
				idx := packed[j*row+bit/8] >> (8 - bits - bit%8) & mask
				if int(idx) >= size {
					return errors.New("a palette index past the palette")
				}
				put(j*w+i, t.pal[idx])
			}
		}
	case sub == 128:
		for i := 0; i < n; {
			p, err := t.pixel()
			if err != nil {
				return err
			}
			run, err := t.run()
			if err != nil {
				return err
			}
			if i+run > n {
				return errors.New("a run past the tile")
			}
			for ; run > 0; run-- {
				put(i, p)
				i++
			}
		}
	case sub >= 130:
		size := int(sub) - 128
		for i := 0; i < size; i++ {
			if t.pal[i], err = t.pixel(); err != nil {
				return err
			}
		}
		for i := 0; i < n; {
			idx, err := t.byte()
			if err != nil {
				return err
			}
			run := 1
			if idx&128 != 0 {
				idx &= 127
				if run, err = t.run(); err != nil {
					return err
				}
			}
			if int(idx) >= size {
				return errors.New("a palette index past the palette")
			}
			if i+run > n {
				return errors.New("a run past the tile")
			}
			for ; run > 0; run-- {
				put(i, t.pal[idx])
				i++
			}
		}
	default:
		return fmt.Errorf("a tile of a kind ZRLE doesn't have (%d)", sub)
	}
	return nil
}

// run is a run's length: bytes summed while they're 255, plus one.
func (t *tiles) run() (int, error) {
	n := 1
	for {
		b, err := t.byte()
		if err != nil {
			return 0, err
		}
		n += int(b)
		if b != 255 {
			return n, nil
		}
		if n > 64*64 {
			return 0, errors.New("a run past the tile")
		}
	}
}
