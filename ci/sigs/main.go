// Command sigs checks each committed plugin.sig against what git keeps:
// the files it signs are exactly those committed under its plugin's
// folder that swarm plugin pack signs, each with the sha256 of its
// committed content. What users install is a clone of a tag, so a file
// signed that git doesn't keep (plugin.schema.json, which swarm plugin
// types writes and .gitignore leaves out) makes every install of that
// release fail, "its files aren't those signed", as Buds 0.18.1 did.
//
//	go run ./ci/sigs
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
	"crypto/sha256"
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

const sigFile = "plugin.sig"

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
	tree, err := lsTree()
	if err != nil {
		fail("ci/sigs: %v", err)
	}
	var plugins []string
	for p := range tree {
		if dir, ok := strings.CutSuffix(p, "/"+sigFile); ok && strings.HasPrefix(dir, "plugins/") && strings.Count(dir, "/") == 1 {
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
	bad := 0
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
		if manifest.Version != "" {
			tag := id + "/v" + manifest.Version
			at, err := revParse("refs/tags/" + tag + "^{commit}")
			if err != nil {
				fail("ci/sigs: %v", err)
			}
			if at != "" && at != head {
				fmt.Printf("%s %s: skipped, %s is already tagged, so this is work between releases; its %s is checked at the next release, when its version isn't tagged yet\n", id, manifest.Version, tag, sigFile)
				continue
			}
		}
		var sig struct {
			ID      string            `json:"id"`
			Version string            `json:"version"`
			Files   map[string]string `json:"files"`
		}
		raw, err := cat.read(tree[dir+"/"+sigFile].blob)
		if err == nil {
			err = json.Unmarshal(raw, &sig)
		}
		if err != nil {
			fmt.Printf("%s: its committed %s doesn't read: %v\n", id, sigFile, err)
			bad++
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
		fmt.Printf("%s %s: its committed %s doesn't sign what git keeps under %s, so it won't install from its tag (\"its files aren't those signed\"):\n", id, sig.Version, sigFile, dir)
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
	if bad > 0 {
		fmt.Printf("\nPack again from a clean checkout of the commit (git status empty, no plugin.schema.json or swarm.d.ts left from swarm plugin types), then commit the plugin.sig it writes.\n")
		os.Exit(1)
	}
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
