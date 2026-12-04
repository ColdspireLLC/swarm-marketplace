# Proxmox

Proxmox VE servers and clusters in Swarm, through their API
(`/api2/json`), signed in with an API token or a user's password (and a
TOTP code where there's a second factor).

- **Its page** (the rail's Proxmox), with a sidebar of views:
  - **Overview**: nodes online, guests running, the cluster's CPU and
    memory; what needs attention (a node offline, a guest locked, a
    storage 90% full); each node with its CPU and memory; the busiest
    guests; the last tasks, a failed one's log a click away.
  - **VMs & containers**: every guest, by node, filtered (running,
    stopped, templates) and searched by name, vmid, tag or node.
  - **Tasks**: the cluster's recent tasks, running ones on top, each
    one's log.
  - **Backups**: each guest's last backup, oldest first, those never
    backed up or not in a week marked; a guest opens on its backups.
  - **Storage**: each storage of each node, and how full it is.
  - **Each node**: its CPU, memory, swap and root disk, CPU model, load,
    I/O wait, Proxmox and kernel versions, graphs (hour, day, week), its
    guests and its syslog; Shell opens Proxmox's, Reboot and Shut down
    ask first.

  A guest opens beside the view: Start, Resume, Console (Proxmox's noVNC
  or xterm.js), Shut down, Reboot, and in More, Pause, Take snapshot,
  Back up now, Clone, Move to another node, Edit, Copy vmid, Stop at
  once; each that takes it down asks first. A template has New guest
  from it (a linked clone, or a full copy). Its tabs:
  Summary (CPU, memory, disk, its addresses from the guest agent or the
  container, graphs of CPU, memory, network and disk I/O), Hardware
  (cores, memory, disks, networks, OS type, BIOS, agent, start at boot,
  its notes), Snapshots (take one, with a VM's memory if it runs; roll
  back or delete one, after asking), Backups (each one's storage, size,
  verification; Back up now to a storage in a mode; Restore as a new
  guest or over it once it's stopped; Delete, after asking) and Tasks.
  Edit changes its name, cores, memory, tags and start at boot. Each action follows its
  task to its end, with a toast, or says why it failed.
- **Kept current** while the page shows: the resources every 10 s, and
  the guest or node opened.
- **Several servers**: each one named, added from the page's menu or
  in Settings; the sidebar's
  Servers switch between them, and every command takes `--server`.
- **Alerts** (`watch.ts`): every server is looked at every three
  minutes, the page open or not, and each of these is told once as it
  happens: a backup failed, a node offline (and back), a storage past
  its mark (90% by default), a disk SMART says is failing, Ceph's health
  turning bad (and good again), a guest HA can't keep running. Each is
  turned on or off in Settings, Proxmox, Alerts. Told as a notification
  (`ui.notify`: a toast in the window in front, the system's while it's
  away, a push to the phones away).
- **A VM from a cloud image** (the command line): `resize-disk` grows a
  disk (only grows); `cloud-init` shows and sets its user, SSH keys (added
  beside those it has), password, network and DNS, and rebuilds its drive;
  `show` gives each network's MAC, so a VM without its guest agent can
  be found on the LAN, its passed-through devices and machine type.
- **PCI passthrough** (the command line): `pci-devices` lists a node's
  GPUs and other devices, their mapping and the VMs that have each;
  `pci-add` passes one through by a resource mapping, made from its
  address when there's none (a token may use a mapping, where only
  root@pam signed in with a password may pass a raw device; Proxmox VE 8
  on); `pci-remove` takes it out; `set --machine q35` for PCI-Express.
- **New guests** (`create.tsx`): a container from a template or a VM
  booting an ISO, as Proxmox's wizard makes them, in a dialog.
- **Firewall, HA, Ceph** (`cluster.tsx`): the datacenter's firewall and
  each guest's (under its Hardware), turned on and off, rules added,
  toggled and deleted; high availability's quorum, manager and nodes,
  and the guests it keeps running; Ceph's health and checks, OSDs,
  monitors, space and pools. The Backups view shows where backups are
  kept (a Proxmox Backup Server's datastore, a directory, a share), how
  full each is, and verifications that failed.
- **Consoles in Swarm**: a container's Console, a node's Shell, and a
  VM's serial console (with a `serial0`), each a tab where its guest or
  node is, Swarm's own terminal typed into in place (`ui.terminal`),
  through Proxmox's terminal proxy (`console.ts`; its protocol in
  `consoleproto.ts`). A VM's screen shows in Swarm too, a phone's
  window's as well, through Proxmox's vncproxy: the plugin speaks VNC
  itself, in a WebAssembly module (`vnc/`, Go, built to `vnc.wasm` by
  `vnc/build.sh`; `swarm.wasm`), and draws it in a framebuffer of its own
  (`swarm.framebuffer`, `ui.framebuffer`), the server's pointer drawn in
  (`vncscreen.ts` joins them; keys go with QEMU's scancodes, `keys.ts`).
  The catalog's check builds the module again and fails where it isn't
  what's committed.
- **Temperatures** (`temps.ts`, `exporter.ts`): on a node's page, each
  named for what it is (its CPU's model, a drive's, a card's): its disks'
  from their SMART, and its sensors (the CPU's, the board's, an NVMe
  drive's) from Prometheus's node exporter on the node (port 9100) where
  it runs, else through the node's shell (`/sys/class/hwmon`; a Shell task
  in Proxmox's log each read, so as the page opens and as asked; nothing's
  typed but at a shell's prompt, and with an API token, whose shell asks
  to log in, the page says to install the exporter). With the exporter,
  the watch keeps a day of samples, which the page graphs. Each node's
  row in the overview shows its hottest reading for its kind; a drive
  past where it runs hot (NVMe 70 °C, SSD 65, HDD 55) is in Needs
  attention and an alert. `swarm proxmox temps`.
- **A node's disks**: each one's model, size, wear and SMART health; a
  failing or worn-out one under the overview's Needs attention; its
  SMART attributes, or what smartctl printed, under it.
- **Connecting on the page**: before any server, the page itself has
  the form, with where a token comes from beside it; a certificate to
  trust, a code to give, or a server that doesn't answer is asked about
  there too. Its page of Settings has the same form and the list of
  servers. Each takes the address (a bare host is
  `https://HOST:8006`), and a token's ID and secret, or a user and
  password: a ticket, renewed hourly with itself, so a second factor's
  code is asked only when it lapses (Swarm closed past two hours), on
  the page. Secrets and tickets are kept in the keychain. Proxmox's own certificate, which no authority signed, is
  shown by its fingerprint to compare with the one in Proxmox, and
  trusted once the user says so: that one alone, by Swarm's
  `fetch(url, { certificate })`. Another one later is shown, not taken.
- **For agents**, `swarm proxmox` (`status`, `list`, `show`, `start`,
  `shutdown`, `reboot`, `stop`, `suspend`, `resume`, `snapshots`,
  `snapshot`, `rollback`, `delete-snapshot`, `backups`, `backup`,
  `clone`, `migrate`, `set`, `create`, `templates`, `firewall`,
  `firewall-set`, `firewall-add`, `firewall-delete`, `ha`, `ha-add`,
  `ha-remove`, `ha-set`, `ceph`, `nodes`, `storage`,
  `tasks`, `task-log`, `exec`, `exec-allow`, `exec-deny`, `exec-log`),
  and a skill. Actions wait for their task and exit 1 when it fails.
  GUEST is a vmid or a name.
- **Commands in a VM** (`exec.ts`): `exec GUEST -- PROGRAM…` runs it
  through the VM's QEMU guest agent (`agent/exec`, then `exec-status`
  until it's done), as root, and exits with its code. Only in VMs the
  user allowed, each kept by server, vmid and name (a VM renamed, or a
  vmid reused, isn't allowed), in the plugin's storage, not a setting:
  an agent may `swarm plugin set` a plugin's settings, and none reaches
  its storage. The user allows one on its Summary, or with
  `exec-allow` from a terminal of Swarm's (`io.user`); an agent may only
  `exec-deny`. The user's own terminal runs in any VM. Each run is kept
  (the last 200), with its thread: the VM's Summary shows its last five,
  `exec-log` all. The token needs `VM.GuestAgent.Unrestricted`
  (`VM.Monitor` before Proxmox VE 9) on those VMs: given on a pool of
  them, Proxmox holds the limit too.

- `pve.ts`: the API client, and what's worked out from its answers:
  states, a guest by name, a configuration in rows, sizes and times.
- `store.ts`: what's read, kept current, and the actions.
- `page.tsx`, `view.tsx`: the page, its meters and graphs (drawn at
  their card's proportions, never stretched). `bones.tsx`: each view's
  shape while it's read.
  `actions.tsx`: backups, clone, move and edit, and the Backups view.
- `servers.ts`: the servers, their secrets and which is shown.
  `watch.ts`: the backups' watch.
- `dialog.tsx`: the dialogs every question and form opens in (Swarm's
  overlay: a sheet on a phone). An action that runs long closes its
  dialog as it starts, and the guest's pane follows it.
- `settings.tsx`: the servers' form, on the page and in Settings. `cli.ts`: the command line.
  `skills/proxmox/SKILL.md`, `AGENTS.md`: for agents.

```
swarm plugin test .      # a fake Proxmox: the command line, and the page in a window
swarm plugin link .      # run it in your Swarm as you change it
```
