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
    Its schedules (Proxmox's backup jobs): each one's time in words
    (Sundays at 01:00), its guests, where to, how many it keeps; turned
    on and off, made and changed in a dialog (every day, once a week or
    any calendar event; all guests or some; snapshot, suspend or stop;
    keep last, daily, weekly, monthly), deleted after asking, and run
    now, as Proxmox's Run now does (vzdump on each node with its guests).
    The guests no schedule backs up, each a click from its backups.
  - **Storage**: each storage (a shared one once) and how full it is.
    One opened shows what it holds by kind: ISO images and container
    templates, downloaded from a URL (its name and size asked of its
    server, a checksum checked) or Proxmox's catalog; each disk image's
    guest, and those nothing uses marked orphaned (left unused by its
    guest, of no guest, or one its guest doesn't name): one read of the
    configuration of each guest that owns one, its snapshots' where it
    doesn't have it, and a vmid no guest the token sees has is asked of
    /cluster/nextid, so a hidden guest's disk isn't taken for no one's.
    An ISO, a template or an orphaned disk is deleted after asking (an
    unused one with its line of its guest's configuration, as Proxmox's
    own Remove does); never a disk in use, nor an ISO in a CD drive.
  - **Each node**: its CPU, memory, swap and root disk, CPU model, load,
    I/O wait, Proxmox and kernel versions, graphs (hour, day, week), its
    guests and its syslog; Shell opens Proxmox's, Reboot and Shut down
    ask first.

  A guest opens beside the view: Start, Resume, Console (Proxmox's noVNC
  or xterm.js), Shut down, Reboot, and in More, Pause, Take snapshot,
  Back up now, Clone, Move to another node, Edit, Copy vmid, Make it a
  template, Reset at once, Stop at once, Delete; each that takes it
  down, or can't be undone, asks first, and Delete wants its name typed
  (a protected guest is refused). A template has New guest from it (a
  linked clone, or a full copy), and Delete. Its tabs:
  Summary (CPU, memory, disk, its addresses from the guest agent or the
  container, graphs of CPU, memory, network and disk I/O), Hardware
  (`hardware.tsx`, each part changed where it shows: processor and
  memory, sockets, CPU type and limit, ballooning, a container's swap;
  disks and mount points added, grown, moved to another storage, their
  options (backups, SSD, discard, I/O thread, cache, read-only, path),
  detached, an unused one attached again or deleted; CD/DVD drives with
  an ISO put in or ejected; a cloud-init drive added; networks added,
  edited (card, bridge, VLAN, rate, MAC, firewall, a container's
  addresses), disconnected and removed; a VM's cloud-init and PCI
  devices; options: start at boot, start order, protection, the guest
  agent, boot order, OS type, machine, a container's features; its
  notes; its firewall), Snapshots (take one, with a VM's memory if it runs; roll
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
- **A VM from a cloud image**: a disk grown (only grows); its cloud-init
  (user, SSH keys added beside those it has, password, network and DNS)
  shown and set, its drive rebuilt, on its Hardware or with `resize-disk`
  and `cloud-init`; `show` gives each network's MAC, so a VM without its
  guest agent can be found on the LAN, its passed-through devices and
  machine type.
- **PCI passthrough**: a node's GPUs and other devices, their mapping and
  the VMs that have each (`pci-devices`, and the VM's Hardware, Pass
  through); passed through by a resource mapping, made from its address
  when there's none (a token may use a mapping, where only root@pam
  signed in with a password may pass a raw device; Proxmox VE 8 on), and
  taken out; q35 for PCI-Express. Where another VM passes it with a ROM
  file only root@pam may set, it's refused until that's said to be
  understood (`--without-rom`, or the dialog's box). The page and the
  command line share it, and every hardware change, in `hw.ts`.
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
  `ha-remove`, `ha-set`, `ceph`, `nodes`, `storage`, `content`,
  `download`, `appliances`, `appliance-download`, `volume-delete`,
  `backup-jobs`, `backup-job-add`, `backup-job-set`, `backup-job-delete`,
  `backup-job-run`, `not-backed-up`,
  `tasks`, `task-log`, `exec`, `exec-allow`, `exec-deny`, `exec-log`;
  and from `clihw.ts`, `disks`, `disk-add`, `disk-set`, `disk-move`,
  `disk-detach`, `disk-attach`, `disk-delete`, `cdrom`, `drive-remove`,
  `networks`, `net-add`, `net-set`, `net-remove`, `boot-order`, `reset`,
  `template`, `destroy`),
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
  `hw.ts`: a guest's hardware as its configuration has it (drives,
  networks, boot order, PCI devices) and as it's changed, refused in
  words where it can't be; `hardware.tsx` its tab, `clihw.ts` its
  commands.
- `store.ts`: what's read, kept current, and the actions.
- `page.tsx`, `view.tsx`: the page, its meters and graphs (drawn at
  their card's proportions, never stretched). `bones.tsx`: each view's
  shape while it's read.
  `actions.tsx`: backups, clone, move and edit, and the Backups view.
  `volumes.ts`, `storageview.tsx`: what a storage holds, downloads and
  deletes, and the Storage view. `jobs.ts`, `schedules.tsx`: the backup
  schedules, in words, and their part of the Backups view. `work.tsx`:
  what those have under way (a download holds up nothing else).
  `clistorage.ts`: their commands.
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
