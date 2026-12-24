// What Buds asks for and runs without (plugin.json's permissions, all but
// required): the user may leave it off, as the install dialog does, or take
// it back. Buds then starts, and only what needs it is off, saying so where
// the user would turn it on. Swarm starts Buds again as HTTP or mentions
// are granted or taken back (they're registered as it starts), so what it
// finds here holds while it runs.

/** The optional grants Buds' start registers with. */
export type Optional = "http" | "mentions";

/** Whether each was granted, as Buds started. */
export const granted: { [k in Optional]: boolean } = { http: true, mentions: true };

/** What the user grants in Plugins, Buds, Permissions, by the name Swarm shows it. */
export const GRANT_NAMES: { [k in Optional]: string } = {
	http: "Receive HTTP requests",
	mentions: "Suggest mentions",
};

/** What a feature that needs k says, where it would be turned on, beside a link to grant it (grantHref). */
export const needs = (k: Optional, what: string) => `${what} needs Buds' ${GRANT_NAMES[k]} permission.`;

/** needs, for where there's no link to click: the command line. */
export const needsHere = (k: Optional, what: string) => `${needs(k, what)} Grant it in Plugins, Buds, Permissions.`;

/** Opens Buds' Permissions, for the user to grant k: Swarm 0.12 opens it ticked, from 0.13 the user ticks it (SWARM-540). */
export const grantHref = (k: Optional) => `swarm://grants/buds?keys=${k}`;

/** Whether e is Swarm refusing what Buds wasn't granted ("Buds may not receive HTTP: grant it in Plugins…"). */
export const refusal = (e: unknown) => e instanceof Error && / may not .*: grant it in Plugins/.test(e.message);

/** Runs a start's registration that needs k: refused, Buds runs on without it. */
export function optional(k: Optional, register: () => void) {
	try {
		register();
	} catch (e) {
		if (!refusal(e)) throw e;
		if (!granted[k]) return;
		granted[k] = false;
		console.log(`Buds runs without ${GRANT_NAMES[k]}: ${e instanceof Error ? e.message : e}`);
	}
}
