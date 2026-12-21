// Command ranges checks that each plugin kept here is offered by its
// catalog entry: the version its plugin.json is at on this branch, the
// one released last or about to be, satisfies the entry's range. An
// entry left behind its plugin (a range of ^0.17.0 once the plugin is at
// 0.18.0, as a merge of the catalog did in b2e43d6) offers no Swarm the
// release, and nothing else would say so.
//
//	go run ./ci/ranges
//
// With swarm and Swarm's released versions, it says instead which Swarm
// each plugin here is checked against, a line "ID VERSION" each: the newest
// of them its engines.swarm takes, "main" where none does (it's made for
// a Swarm not out yet, as a port to the next version's API is).
//
//	go run ./ci/ranges swarm 0.10.0 0.11.0
//
// The semver below is Swarm's (internal/plugins/semver.go), so a range
// means here what it means to the Swarm that installs from it.
package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"unicode"
)

const here = "https://github.com/ColdspireLLC/swarm-marketplace.git"

type entry struct {
	ID     string `json:"id"`
	Source struct {
		Git *struct {
			URL    string `json:"url"`
			Subdir string `json:"subdir"`
			Range  string `json:"range"`
		} `json:"git"`
	} `json:"source"`
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "swarm" {
		fmt.Print(swarmFor(os.Args[2:]))
		return
	}
	raw, err := os.ReadFile("marketplace.json")
	if err != nil {
		fail(err)
	}
	var cat struct {
		Plugins []entry `json:"plugins"`
	}
	if err := json.Unmarshal(raw, &cat); err != nil {
		fail(fmt.Errorf("marketplace.json: %w", err))
	}
	bad := false
	for _, p := range cat.Plugins {
		g := p.Source.Git
		if g == nil || g.URL != here {
			continue
		}
		mraw, err := os.ReadFile(filepath.Join(filepath.FromSlash(g.Subdir), "plugin.json"))
		if err != nil {
			fail(err)
		}
		var m struct {
			Version string `json:"version"`
		}
		if err := json.Unmarshal(mraw, &m); err != nil {
			fail(fmt.Errorf("%s/plugin.json: %w", g.Subdir, err))
		}
		ok, err := semverSatisfies(m.Version, g.Range)
		if err != nil {
			fmt.Printf("%s: %v\n", p.ID, err)
			bad = true
			continue
		}
		if !ok {
			fmt.Printf("%s: its plugin is at %s, which its range %q doesn't offer: widen the range, or it's never installed\n", p.ID, m.Version, g.Range)
			bad = true
			continue
		}
		fmt.Printf("%s %s is in %s\n", p.ID, m.Version, g.Range)
	}
	if bad {
		os.Exit(1)
	}
}

// swarmFor is, for each plugin kept here, the newest of versions its
// engines.swarm takes, "main" for none: "ID VERSION" lines.
func swarmFor(versions []string) string {
	dirs, err := filepath.Glob(filepath.Join("plugins", "*", "plugin.json"))
	if err != nil {
		fail(err)
	}
	var out strings.Builder
	for _, d := range dirs {
		raw, err := os.ReadFile(d)
		if err != nil {
			fail(err)
		}
		var m struct {
			ID      string `json:"id"`
			Engines struct {
				Swarm string `json:"swarm"`
			} `json:"engines"`
		}
		if err := json.Unmarshal(raw, &m); err != nil {
			fail(fmt.Errorf("%s: %w", d, err))
		}
		best := "main"
		var bestV semver
		for _, v := range versions {
			sv, ok := parseSemver(v)
			if !ok {
				fail(fmt.Errorf("%q isn't a version", v))
			}
			fits := true
			if m.Engines.Swarm != "" {
				if fits, err = semverSatisfies(v, m.Engines.Swarm); err != nil {
					fail(fmt.Errorf("%s: %w", d, err))
				}
			}
			if fits && (best == "main" || bestV.less(sv)) {
				best, bestV = sv.String(), sv
			}
		}
		fmt.Fprintf(&out, "%s %s\n", filepath.Base(filepath.Dir(d)), best)
	}
	return out.String()
}

func fail(err error) {
	fmt.Fprintln(os.Stderr, err)
	os.Exit(1)
}

// A small semver, enough for a plugin's version and the ranges an install
// tracks (SWARM-194): ^, ~, comparisons, a space meaning and, || meaning
// or. A pre-release satisfies a range only when the range names one.

type semver struct {
	major, minor, patch int
	pre                 []string
	ok                  bool
}

func parseSemver(s string) (semver, bool) {
	s = strings.TrimSpace(s)
	s = strings.TrimPrefix(s, "v")
	if i := strings.IndexByte(s, '+'); i >= 0 {
		s = s[:i]
	}
	num, pre, _ := strings.Cut(s, "-")
	parts := strings.Split(num, ".")
	if len(parts) == 0 || len(parts) > 3 {
		return semver{}, false
	}
	var n [3]int
	for i, p := range parts {
		if p == "" || strings.IndexFunc(p, func(r rune) bool { return !unicode.IsDigit(r) }) >= 0 {
			return semver{}, false
		}
		v, err := strconv.Atoi(p)
		if err != nil {
			return semver{}, false
		}
		n[i] = v
	}
	// 1 and 1.2 are 1.0.0 and 1.2.0.
	out := semver{major: n[0], minor: n[1], patch: n[2], ok: true}
	if pre != "" {
		out.pre = strings.Split(pre, ".")
		for _, id := range out.pre {
			if id == "" {
				return semver{}, false
			}
		}
	}
	return out, true
}

func (v semver) String() string {
	s := fmt.Sprintf("%d.%d.%d", v.major, v.minor, v.patch)
	if len(v.pre) > 0 {
		s += "-" + strings.Join(v.pre, ".")
	}
	return s
}

// less reports whether v is before o. A pre-release is before its release.
func (v semver) less(o semver) bool {
	if v.major != o.major {
		return v.major < o.major
	}
	if v.minor != o.minor {
		return v.minor < o.minor
	}
	if v.patch != o.patch {
		return v.patch < o.patch
	}
	if len(v.pre) == 0 {
		return false
	}
	if len(o.pre) == 0 {
		return true
	}
	for i := 0; i < len(v.pre) && i < len(o.pre); i++ {
		if v.pre[i] == o.pre[i] {
			continue
		}
		vn, vok := strconv.Atoi(v.pre[i])
		on, ook := strconv.Atoi(o.pre[i])
		switch {
		case vok == nil && ook == nil:
			return vn < on
		case vok == nil:
			return true
		case ook == nil:
			return false
		default:
			return v.pre[i] < o.pre[i]
		}
	}
	return len(v.pre) < len(o.pre)
}

func (v semver) equal(o semver) bool { return !v.less(o) && !o.less(v) }

// semverSatisfies reports whether version satisfies range. An empty range
// is any release. A version that isn't semver never satisfies one.
func semverSatisfies(version, constraint string) (bool, error) {
	v, ok := parseSemver(version)
	if !ok {
		return false, fmt.Errorf("%q isn't a version", version)
	}
	constraint = strings.TrimSpace(constraint)
	if constraint == "" || constraint == "*" || constraint == "x" {
		return len(v.pre) == 0, nil
	}
	allowPre := strings.Contains(constraint, "-")
	if len(v.pre) > 0 && !allowPre {
		return false, nil
	}
	var err error
	for or := range strings.SplitSeq(constraint, "||") {
		ok, err = andSatisfies(v, strings.TrimSpace(or))
		if err != nil {
			return false, err
		}
		if ok {
			return true, nil
		}
	}
	return false, nil
}

func andSatisfies(v semver, expr string) (bool, error) {
	expr = strings.TrimSpace(expr)
	if expr == "" {
		return false, fmt.Errorf("an empty range")
	}
	// 1.2.3 - 2.0.0
	if left, right, ok := strings.Cut(expr, " - "); ok {
		return compare(v, ">=", left) && compare(v, "<=", right), nil
	}
	ok := true
	for _, part := range strings.Fields(expr) {
		match, err := oneSatisfies(v, part)
		if err != nil {
			return false, err
		}
		if !match {
			ok = false
		}
	}
	return ok, nil
}

func oneSatisfies(v semver, part string) (bool, error) {
	if part == "*" || part == "x" {
		return true, nil
	}
	for _, op := range []string{">=", "<=", "!=", ">", "<", "=", "^", "~"} {
		if rest, ok := strings.CutPrefix(part, op); ok && rest != part {
			if _, parsed := parseSemver(rest); !parsed {
				return false, fmt.Errorf("%q isn't a version range", part)
			}
			return compare(v, op, rest), nil
		}
	}
	// A bare version is that version. 1.2 is 1.2.0.
	want, ok := parseSemver(part)
	if !ok {
		return false, fmt.Errorf("%q isn't a version range", part)
	}
	return v.equal(want), nil
}

func compare(v semver, op, raw string) bool {
	raw = strings.TrimSpace(raw)
	switch op {
	case "^":
		return caret(v, raw)
	case "~":
		return tilde(v, raw)
	}
	floor, ok := parseSemver(raw)
	if !ok {
		return false
	}
	switch op {
	case "=":
		return v.equal(floor)
	case "!=":
		return !v.equal(floor)
	case ">":
		return floor.less(v)
	case ">=":
		return floor.less(v) || v.equal(floor)
	case "<":
		return v.less(floor)
	case "<=":
		return v.less(floor) || v.equal(floor)
	default:
		return false
	}
}

// caret is ^1.2.3: at least that, below the next left-most non-zero
// component. ^0.0.3 stays on the patch.
func caret(v semver, raw string) bool {
	floor, ok := parseSemver(raw)
	if !ok {
		return false
	}
	if v.less(floor) {
		return false
	}
	var ceil semver
	switch {
	case floor.major > 0:
		ceil = semver{major: floor.major + 1, ok: true}
	case floor.minor > 0:
		ceil = semver{minor: floor.minor + 1, ok: true}
	default:
		ceil = semver{patch: floor.patch + 1, ok: true}
	}
	return v.less(ceil)
}

// tilde is ~1.2.3: at least that, below the next minor. ~1.2 is the same.
func tilde(v semver, raw string) bool {
	floor, ok := parseSemver(raw)
	if !ok {
		return false
	}
	if v.less(floor) {
		return false
	}
	ceil := semver{major: floor.major, minor: floor.minor + 1, ok: true}
	return v.less(ceil)
}
