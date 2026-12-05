---
name: proxmox
description: "Look at and act on the user's Proxmox VE: its nodes, VMs and containers, their state, use, addresses and hardware; start, shut down, reboot, stop, pause and resume them; new containers and VMs; snapshots, backups and backup schedules; what a storage holds, ISOs and templates downloaded to it, and disks no guest uses; clone, move and resize them; their disks, mount points, CD/DVD drives, networks, boot order and settings; make one a template or delete it; firewall rules, high availability and Ceph's health; read the cluster's tasks and their logs; and run commands in the VMs the user allowed, with `swarm proxmox`. Use it when asked about a VM, a container, a homelab server or Proxmox itself."
---

# Proxmox

The user's Proxmox VE servers, connected in Swarm (its Proxmox page, or Settings, Proxmox).
Use `swarm proxmox` for them, not Proxmox's API with curl or `pvesh` over
ssh: the tokens and passwords stay in Swarm. A GUEST is a VM's or
container's vmid (`100`) or its name. Add `--json` where a script reads
the output. `swarm proxmox --help` lists the commands.

With several servers, `swarm proxmox servers` lists them; every command
acts on the one shown in Swarm unless `--server NAME` names another.

## Look

```sh
swarm proxmox status                # connected? version, nodes online, guests running
swarm proxmox list                  # every VM and container: vmid, name, VM/CT, state, node, use, tags
swarm proxmox list --running --node pve1
swarm proxmox show web              # state, use, addresses, hardware, snapshots
swarm proxmox nodes                 # each node: state, uptime, CPU, memory
swarm proxmox storage               # each storage and how full it is (content STORAGE: what it holds)
swarm proxmox servers               # the servers Swarm knows, * the one commands act on
swarm proxmox tasks --guest web     # recent tasks, newest first (--failed, --limit N)
swarm proxmox task-log UPID         # a task's log, to see why it failed
```

A VM's addresses come from its QEMU guest agent: without one, `show`
has none, and the user can install `qemu-guest-agent` in it. To reach a
guest over ssh, take its address from `show`.

## Act

Each action waits for Proxmox's task to end and exits 1 when it fails,
printing how to read its log; `--no-wait` returns at once with its UPID.

```sh
swarm proxmox start web
swarm proxmox shutdown web          # as its power button: the guest shuts itself down
swarm proxmox reboot web
swarm proxmox stop web              # at once, as pulling its plug: prefer shutdown
swarm proxmox suspend web           # pause a VM; resume to carry on
swarm proxmox resume web
```

Ask the user before you shut down, reboot or stop a guest: what it
serves goes down. Starting one is fine when the task needs it.

## Snapshots

```sh
swarm proxmox snapshots web
swarm proxmox snapshot web before-upgrade --description "Before apt upgrade" [--memory]
swarm proxmox rollback web before-upgrade
swarm proxmox delete-snapshot web before-upgrade
```

Take a snapshot before you change a guest in a way that's hard to undo
(an upgrade, a migration of its data), and say its name. A rollback
loses everything since the snapshot, and deleting one can't be undone:
ask the user first, every time.

## Backups

```sh
swarm proxmox backups               # every guest's last backup, and those never backed up
swarm proxmox backups web           # one guest's, newest first, with their volume IDs
swarm proxmox backup web [--storage pbs] [--mode snapshot|suspend|stop]
```

`backup` picks the node's Proxmox Backup Server, else its first storage
that takes backups. `snapshot` mode keeps the guest running; `stop`
takes it down, so ask first. Restoring replaces a guest or makes a new
one: that's for the user, in Swarm's Proxmox page (the guest, Backups).

## Backup schedules

```sh
swarm proxmox backup-jobs           # each schedule: when, which guests, where to, how many it keeps, on or off
swarm proxmox not-backed-up         # the guests no schedule backs up
swarm proxmox backup-job-add --schedule "02:00" --storage pbs --all --keep-daily 7 --keep-weekly 4
swarm proxmox backup-job-add --schedule "sun 01:00" --storage pbs --guests web,db [--mode snapshot] [--comment "…"]
swarm proxmox backup-job-set backup-1a2b --disable          # --enable, or any option of add; --keep-daily 0 drops that limit
swarm proxmox backup-job-run backup-1a2b                    # now, on each node with guests it backs up
swarm proxmox backup-job-delete backup-1a2b                 # the backups it made stay
```

A schedule is a calendar event as Proxmox writes one: `02:00` (every
day), `sun 01:00`, `mon..fri 21:00`, `*/6:00` (every six hours). With no
`--keep-*`, the storage's own retention applies; a lower one deletes the
older backups as it next runs. Say a new schedule or a change before you
make it. Running one now (stop and suspend take its guests down a while),
deleting one, and keeping fewer are the user's to agree to.

## Storage: ISOs, templates, disks no guest uses

```sh
swarm proxmox content local                         # what a storage holds: ISOs, templates, disk images (each one's guest), backups
swarm proxmox content local-lvm --kind images       # [orphaned]: no guest uses it
swarm proxmox download https://…/debian-12.7.0-amd64-netinst.iso --storage local [--checksum sha256:HEX]
swarm proxmox appliances --search debian            # Proxmox's catalog of container templates
swarm proxmox appliance-download debian-12-standard --storage local
swarm proxmox volume-delete local-lvm:vm-105-disk-0
```

`download` takes the file's name from its server (`--filename` to give
one) and checks the checksum once it's down; both downloads wait for
their task, which can take a while (`--no-wait`). A disk image is
orphaned when nothing refers to it: its guest left it unused, no guest
has its vmid, or its guest doesn't name it. `volume-delete` refuses a
disk a guest, a snapshot of one or a guest the token can't see still has,
and an ISO a VM has in its CD drive. A deleted volume can't be got back:
ask the user first, every time, naming it and its size.

## Clone, move, change

```sh
swarm proxmox clone debian-template --name app --linked   # a new VM from a template, sharing its disks
swarm proxmox clone web --name web-test [--vmid 120] [--node pve2]
swarm proxmox migrate web pve2      # a running VM moves live; a container restarts there
swarm proxmox set web --cores 4 --memory 8192 --onboot yes --tags "prod web"
swarm proxmox set web --min-memory 4096   # a VM's memory floor while it balloons; 0 turns it off
swarm proxmox set web --sockets 2 --cpu-type host --cpu-limit 2   # a VM's CPU; host is fastest, but won't move live to an unlike node
swarm proxmox set web --start-order 1 --start-delay 30 --protection yes --agent yes --notes "Serves **example.com**"
swarm proxmox set app --swap 1024 --nesting yes --keyctl yes      # a container's swap and features (Docker wants both)
```

A clone is made stopped: start it after. A running VM takes new cores
and memory at its next start, unless hotplug is on for them. Moving a
guest, and taking its cores or memory down, are the user's to agree to.
Turning protection off is too: it's what stands between a guest and its
deletion.

## A VM from a cloud image: its disk, cloud-init, where it is

```sh
swarm proxmox resize-disk app +100G             # its boot disk; --disk scsi1 for another; 512G for the size it ends at
swarm proxmox cloud-init app                    # its user, keys, network: what it has
swarm proxmox cloud-init app --user me --ssh-key "$(cat ~/.ssh/id_ed25519.pub)" --ip dhcp
swarm proxmox cloud-init app --remove-ssh-key old@laptop    # keys with that in them
swarm proxmox show app                          # without its guest agent, its MAC: find it with ip neigh
```

A template's clone has the template's disk (often 20G): grow it before
its first start, and cloud-init grows the filesystem as it boots. Disks
only grow, never shrink, so say the size before you grow one much.
`--ssh-key` adds beside the keys it has; it doesn't replace the user's.
Cloud-init settings take hold at the VM's next start (a running one: a
reboot). Without the QEMU guest agent, `show` has no addresses: it gives
the MAC instead, and `ip neigh` on the same LAN (after a ping sweep)
finds it; install `qemu-guest-agent` in the VM once you're in.

## Disks, drives and networks

```sh
swarm proxmox disks web                          # every drive: disks, mount points, CD/DVD, cloud-init, EFI, TPM, unused
swarm proxmox disk-add web 100G [--storage fast] [--bus virtio] [--ssd] [--discard] [--no-backup]
swarm proxmox disk-add app 50G --path /srv/data  # a container's: a mount point
swarm proxmox disk-set web scsi1 --backup no [--ssd yes] [--discard yes] [--iothread yes] [--cache writeback]
swarm proxmox disk-set app mp0 --read-only yes [--path /mnt/other]
swarm proxmox disk-move web scsi0 fast [--keep]  # to another storage: a VM's as it runs, a container's stopped
swarm proxmox disk-detach web scsi1              # kept as an unused disk (unused0)
swarm proxmox disk-attach web unused0 [--bus scsi] [--path /mnt/x]
swarm proxmox disk-delete web unused0            # its volume is gone, for good
swarm proxmox cdrom web debian-12                # an ISO in its CD/DVD drive (one's added where it has none); eject to empty it
swarm proxmox drive-remove web ide2              # a CD/DVD or cloud-init drive
swarm proxmox cloud-init web --add-drive local-lvm   # a cloud-init drive, where it has none
swarm proxmox networks web
swarm proxmox net-add web --bridge vmbr1 --vlan 20 [--model virtio] [--firewall no] [--rate 50] [--mac …]
swarm proxmox net-add app --ip 10.0.0.5/24 --gw 10.0.0.1    # a container's has its address; dhcp by default
swarm proxmox net-set web net0 --link down       # disconnected, as its cable pulled; --link up again
swarm proxmox net-remove web net1
swarm proxmox boot-order web                     # what it boots from, in order
swarm proxmox boot-order web scsi0 ide2 net0
```

A new VM disk is blank: partition and format it inside. Adding a disk,
a drive or a network is fine when the task needs it; say what you
added. Ask the user first before you detach a disk (what's on it goes
from the guest), delete an unused disk (it's gone for good), move a
disk, or change, disconnect or remove a network (you or the user may
lose the way in). A VM's change to a disk's options, its boot order or
its machine takes hold at its next start.

## Its end: a template, deleted

```sh
swarm proxmox reset web                          # a VM, at once, as its reset button: prefer reboot
swarm proxmox template app                       # stopped; it can't run again, but clones are made from it
swarm proxmox destroy app [--keep-jobs] [--keep-unreferenced]
```

`destroy` deletes a stopped guest and its disks for good, out of backup
jobs, replication and HA too; a protected one is refused. Making a
template can't be undone either. Ask the user first, every time, and
name the guest and its vmid; never turn protection off to get past it
without their yes. `reset` loses what wasn't written: ask first too.

## PCI passthrough (a GPU)

```sh
swarm proxmox pci-devices [--node pve1]         # GPUs and the rest, their mapping, the VMs that have each
swarm proxmox set app --machine q35             # PCI-Express needs it; at its next start
swarm proxmox pci-add app c4:00.0 --pcie [--primary-gpu] [--all-functions]
swarm proxmox pci-remove app hostpci0           # or its mapping's name, or address
```

`pci-add` passes a device through by a resource mapping (made from the
address when there's none, named from the device): an API token may use
one, where only root@pam signed in with a password may pass a raw device
(Proxmox VE 8 on). A ROM file is root@pam's alone: the user sets it in
Proxmox. When another VM passes the device with one, `pci-add` refuses:
without it QEMU reads the device's own ROM, and an integrated GPU's start
can then take the whole host down, every guest with it (it did: an AMD
iGPU, its reset failing). Have the user copy that VM's setup, its BIOS
(UEFI) and each function's ROM, in Proxmox. `--without-rom` is only for
when the user says so. A device belongs to one running VM at a time; a VM with one
holds all its memory and can't move while it runs; it takes hold at the
VM's next start (shut down, then start: a reboot inside isn't enough),
and `--primary-gpu` takes away Proxmox's console. A wrong device (a
disk's or network's controller) can take the host's away with it: say
which device and VM to the user, and wait for their yes. The first start
of a VM with a new device is the risky moment: ask before it, at a time
the user picks, since the host and every guest on it may go down.

## New guests

```sh
swarm proxmox templates [--node pve1]          # the container templates and ISOs a node has
swarm proxmox create container app --template debian-12 --ssh-key "$(cat ~/.ssh/id_ed25519.pub)" --start
swarm proxmox create vm web2 --iso debian-12 --cores 2 --memory 4096 --disk 32 [--ostype win11]
```

A container is unprivileged with nesting on and gets its address by
DHCP on `--bridge` (vmbr0); it needs `--password` or `--ssh-key`. A VM
boots its ISO; installing its system is the user's, at its console.
Making a guest is the user's to agree to: say what you'd make first.

## Firewall

```sh
swarm proxmox firewall [GUEST]                          # on or off, and its rules by position; the datacenter's with no GUEST
swarm proxmox firewall-add web --proto tcp --port 443 --comment https [--from 10.0.0.0/8] [--action DROP] [--direction out]
swarm proxmox firewall-set on|off [GUEST] [--rule POS]  # the firewall, or one rule
swarm proxmox firewall-delete POS [GUEST]
```

A guest's rules apply to its networks with the firewall on, while the
datacenter's firewall is on. Turning a firewall on, or a DROP or REJECT
rule, can cut the user (or you) off: ask first, and keep a rule that
lets ssh in.

## Temperatures

```sh
swarm proxmox temps [--node pve1] [--json]   # each disk's (SMART) and the node's sensors (CPU, board, NVMe)
```

The sensors come from Prometheus's node exporter on the node (port 9100)
where it runs; else through the node's shell, which with an API token
asks to log in (then only the disks' show; installing
`prometheus-node-exporter` on the node is the way, and the user's to
do), and where it doesn't, each read is a Shell task in Proxmox's log:
read them when asked, not in a loop.

## High availability and Ceph

```sh
swarm proxmox ha                     # quorum, the manager, each node's, the guests it keeps running
swarm proxmox ha-add web             # started on another node if its own fails
swarm proxmox ha-set web stopped     # started, stopped, disabled or ignored
swarm proxmox ha-remove web
swarm proxmox ceph [--json]          # health and its checks, OSDs, monitors, space, pools
```

A guest HA manages is started and stopped through HA: `ha-set`, not
`stop`, or HA starts it again. Ask before taking a guest out of HA or
stopping one through it.

## What it can't do

Restoring backups, a passed-through device's ROM file, Ceph's OSDs and
pools, and a node's reboot or shutdown are for the user, in Proxmox or
Swarm's Proxmox page. Say what you'd do and leave it to them.

Consoles (a container's, a node's shell, a VM's serial console) are the
user's, in Swarm's Proxmox page: there's no command for one.

## Commands in a VM

```
swarm proxmox exec runner -- systemctl restart gitlab-runner
swarm proxmox exec runner -- sh -c 'grep -n concurrent /etc/gitlab-runner/config.toml'
swarm proxmox exec win11 --timeout 10m -- powershell -Command 'Get-Service'
swarm proxmox exec-log --guest runner   # what ran there, by which thread
```

`exec` runs a program in a VM through its QEMU guest agent, as root
(SYSTEM on Windows), and exits with its exit code. Only in a VM the user
allowed (`show` says whether), never a container, and you can't allow
one yourself: when it's refused, ask the user to turn on "Agents may run
commands in it" on the VM's page in Swarm's Proxmox page. Allowed VMs
are the user's to trust you with root in: change only what the task
needs, and say what you changed.

Everything after `--` is the program and its words, passed as they are:
there's no shell unless you run one (`sh -c '…'`). The output comes
back once it ends; one that runs past `--timeout` (5m) goes on in the
VM and `exec` exits 124. A VM renamed since the user allowed it is
refused until they allow it again. Elsewhere, reach a guest over ssh at
an address `show` gives.

When a command says to sign in again (a server with a second factor
whose session lapsed), ask the user to, in Swarm's Proxmox page.
