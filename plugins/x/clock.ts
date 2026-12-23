// Follows the user's clock (zone.ts): the zone picked in the Playbook, and
// Swarm's Time format and the window's zone, which its shared prefs say.
import { call, on, ui } from "swarm";
import { playbook } from "./playbook";
import { mine, track, zoneOf } from "./zone";

function told(p: { clock24?: boolean; timeZone?: string } | null | undefined) {
	mine.h24 = !!p?.clock24;
	mine.window = zoneOf(p?.timeZone ?? "");
}

export function followClock() {
	track(ui.store({ picked: playbook().timeZone, window: "", h24: false }));
	on("event", (e) => {
		if (e.type === "prefs.set") told(e.data.Prefs);
	});
	call("Prefs").then(told, () => {});
}
