// Command sigs checks each committed plugin.sig against what git keeps:
// the files it signs are exactly those committed under its plugin's
// folder that swarm plugin pack signs, each with the sha256 of its
// committed content. What users install is a clone of a tag, so a file
// signed that git doesn't keep (plugin.schema.json, which swarm plugin
// types writes and .gitignore leaves out) makes every install of that
// release fail, "its files aren't those signed", as Buds 0.18.1 did.
//
//	go run ./ci/sigs/main.go
//	go run ./ci/sigs/main.go signed ID KEY
//
// It reads HEAD, not the working tree: a sig rewritten by a local pack,
// or a file changed and not committed, is not what ships.
//
// Only a release is held to it: a plugin whose plugin.json version has
// no tag ID/vVERSION yet (a release in progress), or whose tag points at
// HEAD (the release's own pipeline). One whose version is tagged at
// another commit is between releases: its source changes and its
// plugin.sig waits for the next release's pack, so it's skipped, saying
// so. It needs the repository's tags (CI fetches them).
//
// It also holds a plugin to its key. A Swarm that has a plugin installed
// takes only updates signed by the key that signed the one it has, so a
// release signed with another reaches its users as "author changed". So
// where the release before (the newest tag ID/vX.Y.Z below this version)
// was signed, this one is signed with the same key; and between releases
// the committed plugin.sig keeps the key of the version's own tag. A move
// to another key is allowed only by a line of ci/rekey, naming the plugin,
// the version that moves and the key it moves to.
//
// With signed, it checks the plugin.sig in the working tree, the one the
// sign job has just had packed and nobody has committed: against HEAD's
// files the same way, always, and that KEY (a public key, base64) is what
// signed it.
//
// Which files pack signs is Swarm's rule (internal/plugins/sign.go,
// fileHashes and shipped): every file of the plugin's folder but
// plugin.sig at its top, anything under a folder named .git,
// node_modules or test-shots, and any file named swarm.d.ts, *.test.ts,
// *.test.tsx, *.test.js, *.test.jsx or *.zip (an author's own, or an
// archive).
package main

import (
	"bufio"
	"bytes"
	"cmp"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"os"
	"os/exec"
	"path"
	"slices"
	"strconv"
	"strings"
)

const (
	sigFile   = "plugin.sig"
	rekeyFile = "ci/rekey"
)

// signature is a plugin.sig, as Swarm writes it (internal/plugins/sign.go).
type signature struct {
	Key     string            `json:"key"`
	ID      string            `json:"id"`
	Version string            `json:"version"`
	Files   map[string]string `json:"files"`
	Sig     string            `json:"sig"`
}

// holds is whether s is signed by the key it names: without it, the key
// would be only what the file says.
func (s signature) holds() bool {
	key, err := base64.StdEncoding.DecodeString(s.Key)
	if err != nil || len(key) != ed25519.PublicKeySize {
		return false
	}
	raw, err := base64.StdEncoding.DecodeString(s.Sig)
	if err != nil {
		return false
	}
	b, _ := json.Marshal(struct {
		ID      string            `json:"id"`
		Version string            `json:"version"`
		Files   map[string]string `json:"files"`
	}{s.ID, s.Version, s.Files})
	return ed25519.Verify(key, append([]byte("swarm plugin signature v1\x00"), b...), raw)
}

// signed is whether pack signs the file at rel, a path in a plugin's
// folder with / between folders.
func signed(rel string) bool {
	if rel == sigFile {
		return false
	}
	parts := strings.Split(rel, "/")
	for _, dir := range parts[:len(parts)-1] {
		if dir == ".git" || dir == "node_modules" || dir == "test-shots" {
			return false
		}
	}
	name := parts[len(parts)-1]
	if name == "swarm.d.ts" || strings.EqualFold(path.Ext(name), ".zip") {
		return false
	}
	for _, ext := range []string{".test.ts", ".test.tsx", ".test.js", ".test.jsx"} {
		if strings.HasSuffix(name, ext) {
			return false
		}
	}
	return true
}

type object struct{ mode, blob string }

func main() {
	// signed ID KEY: the working tree's plugin.sig of ID, signed by KEY.
	var only, wantKey string
	switch args := os.Args[1:]; {
	case len(args) == 0:
	case len(args) == 3 && args[0] == "signed" && args[1] != "" && args[2] != "":
		only, wantKey = args[1], args[2]
	default:
		fail("usage: go run ./ci/sigs/main.go [signed ID KEY]")
	}
	tree, err := lsTree()
	if err != nil {
		fail("ci/sigs: %v", err)
	}
	var plugins []string
	if only != "" {
		plugins = []string{"plugins/" + only}
	}
	for p := range tree {
		if only != "" {
			break
		}
		// Each with a plugin.json: one with no plugin.sig may have had one.
		if dir, ok := strings.CutSuffix(p, "/plugin.json"); ok && strings.HasPrefix(dir, "plugins/") && strings.Count(dir, "/") == 1 {
			plugins = append(plugins, dir)
		}
	}
	slices.Sort(plugins)

	cat, err := newCat()
	if err != nil {
		fail("ci/sigs: %v", err)
	}
	head, err := revParse("HEAD")
	if err != nil || head == "" {
		fail("ci/sigs: git rev-parse HEAD: %v", err)
	}
	allowed, err := rekeys(tree, cat)
	if err != nil {
		fail("ci/sigs: %v", err)
	}
	bad, stale := 0, false
	for _, dir := range plugins {
		id := strings.TrimPrefix(dir, "plugins/")
		var manifest struct {
			Version string `json:"version"`
		}
		if o, ok := tree[dir+"/plugin.json"]; ok {
			if raw, err := cat.read(o.blob); err == nil {
				_ = json.Unmarshal(raw, &manifest)
			}
		}
		tag, at := id+"/v"+manifest.Version, ""
		if manifest.Version != "" {
			if at, err = revParse("refs/tags/" + tag + "^{commit}"); err != nil {
				fail("ci/sigs: %v", err)
			}
		}
		between := at != "" && at != head
		if between && only != "" {
			fail("%s %s: %s is already tagged, and a tag is never moved: bump its version to release it again", id, manifest.Version, tag)
		}

		var raw []byte
		o, has := tree[dir+"/"+sigFile]
		if only != "" {
			raw, err = os.ReadFile(dir + "/" + sigFile)
			has = true
		} else if has {
			raw, err = cat.read(o.blob)
		}

		// The release this one's users have: the one before it, or the
		// version's own where that's out already.
		prev := tag
		if !between {
			if prev, err = before(id, manifest.Version); err != nil {
				fail("ci/sigs: %v", err)
			}
		}
		var was *signature
		if prev != "" {
			if was, err = sigAt(prev, dir, cat); err != nil {
				fail("ci/sigs: %s: %v", prev, err)
			}
		}
		if !has {
			if was != nil && !between {
				fmt.Printf("%s %s: it has no %s, and %s, the release before it, is signed: its users' Swarms won't take an unsigned update\n", id, manifest.Version, sigFile, prev)
				bad++
			}
			continue
		}

		var sig signature
		if err == nil {
			err = json.Unmarshal(raw, &sig)
		}
		if err != nil {
			fmt.Printf("%s: its %s doesn't read: %v\n", id, sigFile, err)
			bad++
			continue
		}
		if !sig.holds() {
			fmt.Printf("%s: its %s isn't signed by the key it names\n", id, sigFile)
			bad++
			continue
		}
		if wantKey != "" && sig.Key != wantKey {
			fmt.Printf("%s %s: signed by %s, not by the release key, %s\n", id, manifest.Version, sig.Key, wantKey)
			bad++
			continue
		}
		switch {
		case was == nil:
			fmt.Printf("%s %s: key %s, the first to sign it\n", id, manifest.Version, sig.Key)
		case was.Key == sig.Key:
			fmt.Printf("%s %s: key %s, as %s\n", id, manifest.Version, sig.Key, prev)
		case !between && allowed[rekey{id, manifest.Version, sig.Key}]:
			fmt.Printf("%s %s: key %s, moved from %s's %s, as %s allows\n", id, manifest.Version, sig.Key, prev, was.Key, rekeyFile)
		default:
			fmt.Printf("%s %s: signed by another key than %s, so its users' Swarms would say its author changed:\n  %s: %s\n  now: %s\nSign it with the key it had. Only a planned move to a new key goes in %s, as the line: %s %s %s\n",
				id, manifest.Version, prev, prev, was.Key, sig.Key, rekeyFile, id, manifest.Version, sig.Key)
			bad++
			continue
		}

		if between {
			fmt.Printf("%s %s: its files skipped, %s is already tagged, so this is work between releases; its %s is checked at the next release, when its version isn't tagged yet\n", id, manifest.Version, tag, sigFile)
			continue
		}
		if sig.ID != id || sig.Version != manifest.Version {
			fmt.Printf("%s %s: its %s is of %s %s\n", id, manifest.Version, sigFile, sig.ID, sig.Version)
			bad++
			stale = true
			continue
		}

		want := map[string]object{} // committed, and pack signs it
		for p, o := range tree {
			if rel, ok := strings.CutPrefix(p, dir+"/"); ok && signed(rel) {
				want[rel] = o
			}
		}
		var extra, missing, changed, notFiles []string
		for _, rel := range slices.Sorted(maps.Keys(sig.Files)) {
			o, ok := want[rel]
			switch {
			case !ok:
				extra = append(extra, rel)
			case o.mode != "100644" && o.mode != "100755":
				notFiles = append(notFiles, rel)
			default:
				b, err := cat.read(o.blob)
				if err != nil {
					fail("ci/sigs: %s: %v", rel, err)
				}
				if sum := sha256.Sum256(b); hex.EncodeToString(sum[:]) != sig.Files[rel] {
					changed = append(changed, rel)
				}
			}
		}
		for _, rel := range slices.Sorted(maps.Keys(want)) {
			if _, ok := sig.Files[rel]; !ok {
				missing = append(missing, rel)
			}
		}
		if len(extra)+len(missing)+len(changed)+len(notFiles) == 0 {
			fmt.Printf("%s %s: %s signs its %d committed files\n", id, sig.Version, sigFile, len(sig.Files))
			continue
		}
		bad++
		stale = true
		fmt.Printf("%s %s: its %s doesn't sign what git keeps under %s, so it won't install from its tag (\"its files aren't those signed\"):\n", id, sig.Version, sigFile, dir)
		list := func(what string, files []string) {
			if len(files) > 0 {
				fmt.Printf("  %s:\n", what)
				for _, f := range files {
					fmt.Printf("    %s\n", f)
				}
			}
		}
		list("signed but not committed (git ignores it, or it isn't added)", extra)
		list("committed but not signed", missing)
		list("signed with another sha256 than the committed file's", changed)
		list("committed as a link or submodule, not a file", notFiles)
	}
	if stale && only == "" {
		fmt.Printf("\nA release is signed in CI: push its commit as sign/ID-vVERSION, start the sign job there, and commit the plugin.sig it makes (README, Releasing a plugin kept here).\n")
	}
	if stale && only != "" {
		fmt.Printf("\nPack wrote what this commit doesn't have. If it's .swarm-bundle.js, write it with ci/bundle.sh %s and commit it, then sign that commit.\n", only)
	}
	if bad > 0 {
		os.Exit(1)
	}
}

// rekey is a line of ci/rekey: a plugin's version that moves to key.
type rekey struct{ id, version, key string }

// rekeys reads HEAD's ci/rekey: lines "ID VERSION KEY", # for a comment.
func rekeys(tree map[string]object, c *cat) (map[rekey]bool, error) {
	out := map[rekey]bool{}
	o, ok := tree[rekeyFile]
	if !ok {
		return out, nil
	}
	b, err := c.read(o.blob)
	if err != nil {
		return nil, err
	}
	for i, line := range strings.Split(string(b), "\n") {
		line, _, _ = strings.Cut(line, "#")
		f := strings.Fields(line)
		if len(f) == 0 {
			continue
		}
		if len(f) != 3 {
			return nil, fmt.Errorf("%s:%d: %q isn't ID VERSION KEY", rekeyFile, i+1, strings.TrimSpace(line))
		}
		out[rekey{f[0], f[1], f[2]}] = true
	}
	return out, nil
}

// before is id's newest tag ID/vX.Y.Z below version, "" for none. Below
// it, not the newest of all: a plugin kept for two Swarms (Buds 0.18 for
// 0.11, 0.20 for 0.12) is released on both lines.
func before(id, version string) (string, error) {
	v, ok := parse(version)
	if !ok {
		return "", fmt.Errorf("%s: %q isn't a version", id, version)
	}
	out, err := exec.Command("git", "tag", "-l", id+"/v*").Output()
	if err != nil {
		return "", fmt.Errorf("git tag: %w", err)
	}
	best, tag := [3]int{-1}, ""
	for _, t := range strings.Fields(string(out)) {
		// A pre-release's tag isn't one updates follow.
		if tv, ok := parse(strings.TrimPrefix(t, id+"/v")); ok && compare(tv, v) < 0 && compare(tv, best) > 0 {
			best, tag = tv, t
		}
	}
	return tag, nil
}

// parse is X.Y.Z, the only versions released here.
func parse(s string) (v [3]int, ok bool) {
	parts := strings.Split(s, ".")
	if len(parts) != 3 {
		return v, false
	}
	for i, p := range parts {
		n, err := strconv.Atoi(p)
		if err != nil || n < 0 {
			return v, false
		}
		v[i] = n
	}
	return v, true
}

func compare(a, b [3]int) int {
	return cmp.Or(cmp.Compare(a[0], b[0]), cmp.Compare(a[1], b[1]), cmp.Compare(a[2], b[2]))
}

// sigAt is the plugin.sig a tag has in dir, nil for none.
func sigAt(tag, dir string, c *cat) (*signature, error) {
	blob, err := revParse("refs/tags/" + tag + "^{commit}:" + dir + "/" + sigFile)
	if err != nil || blob == "" {
		return nil, err
	}
	b, err := c.read(blob)
	if err != nil {
		return nil, err
	}
	var s signature
	if err := json.Unmarshal(b, &s); err != nil {
		return nil, err
	}
	return &s, nil
}

// revParse is the object rev names, "" if there's none.
func revParse(rev string) (string, error) {
	out, err := exec.Command("git", "rev-parse", "-q", "--verify", rev).Output()
	if err != nil {
		if e, ok := err.(*exec.ExitError); ok && e.ExitCode() == 1 {
			return "", nil
		}
		return "", fmt.Errorf("git rev-parse %s: %w", rev, err)
	}
	return strings.TrimSpace(string(out)), nil
}

// lsTree is every path HEAD keeps, with its mode and blob.
func lsTree() (map[string]object, error) {
	out, err := exec.Command("git", "ls-tree", "-r", "-z", "--full-tree", "HEAD").Output()
	if err != nil {
		return nil, fmt.Errorf("git ls-tree: %w", err)
	}
	tree := map[string]object{}
	for _, line := range bytes.Split(out, []byte{0}) {
		meta, p, ok := strings.Cut(string(line), "\t")
		if !ok {
			continue
		}
		f := strings.Fields(meta) // mode type object
		tree[p] = object{mode: f[0], blob: f[2]}
	}
	return tree, nil
}

// cat reads blobs through one git cat-file --batch.
type cat struct {
	in  io.WriteCloser
	out *bufio.Reader
}

func newCat() (*cat, error) {
	cmd := exec.Command("git", "cat-file", "--batch")
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	return &cat{in, bufio.NewReader(out)}, nil
}

func (c *cat) read(blob string) ([]byte, error) {
	if _, err := fmt.Fprintln(c.in, blob); err != nil {
		return nil, err
	}
	head, err := c.out.ReadString('\n')
	if err != nil {
		return nil, err
	}
	f := strings.Fields(head) // object type size
	if len(f) != 3 {
		return nil, fmt.Errorf("git cat-file: %s", strings.TrimSpace(head))
	}
	n, err := strconv.Atoi(f[2])
	if err != nil {
		return nil, err
	}
	b := make([]byte, n+1) // and its newline
	if _, err := io.ReadFull(c.out, b); err != nil {
		return nil, err
	}
	return b[:n], nil
}

func fail(format string, args ...any) {
	fmt.Fprintf(os.Stderr, format+"\n", args...)
	os.Exit(1)
}
