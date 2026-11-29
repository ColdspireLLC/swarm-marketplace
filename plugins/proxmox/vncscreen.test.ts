// The screen's input as VNC takes it. The protocol itself is the
// module's, tested with it (vnc/session_test.go, run by vnc/build.sh
// --check).
import { expect, test } from "swarm/testing";
import { vncButtons } from "./vncscreen";
import { scancodeOf } from "./keys";

test("VNC's buttons: the middle and secondary swap", () => {
	expect([vncButtons(1), vncButtons(2), vncButtons(4), vncButtons(7)]).toEqual([1, 4, 2, 7]);
});

test("keys' scancodes, as QEMU takes them: an 0xE0 one with its high bit set", () => {
	expect([scancodeOf("KeyA"), scancodeOf("ArrowUp"), scancodeOf("ControlRight"), scancodeOf("")]).toEqual([0x1e, 0xc8, 0x9d, 0]);
});
