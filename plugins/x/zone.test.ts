import { expect, test } from "swarm/test";
import { grok } from "./fake";
import { clock, fieldTime, hourText, parseWhen, when } from "./fmt";
import { at, dayKey, dayStart, mine, zoneOf } from "./zone";

// Times are the user's, on a computer in any zone.
test("times are said and read in the user's zone, on their clock", () => {
	mine.picked = "America/New_York";
	const now = Date.parse("2026-12-24T01:30:00Z"); // Dec 23, 8:30 PM
	expect(dayKey(now)).toBe("2026-12-23");
	expect(when("2026-12-24T02:00:00Z", now)).toBe("Today 9:00 PM");
	expect(when("2026-12-24T17:00:00Z", now)).toBe("Tomorrow 12:00 PM");
	expect(when("2026-12-31T05:05:00Z", now)).toBe("Dec 31, 12:05 AM");
	expect(hourText(0)).toBe("12 AM");
	const reads: [string, string][] = [
		["9pm", "2026-12-24T02:00:00.000Z"],
		["15:00", "2026-12-24T20:00:00.000Z"], // gone today: tomorrow's
		["tomorrow 9:30 AM", "2026-12-24T14:30:00.000Z"],
		["today at 11 pm", "2026-12-24T04:00:00.000Z"],
		["thu 10am", "2026-12-24T15:00:00.000Z"],
		["Wednesday 3 PM", "2026-12-30T20:00:00.000Z"],
		["Dec 30 3 PM", "2026-12-30T20:00:00.000Z"],
		["Jan 2, 12 AM", "2027-01-02T05:00:00.000Z"],
		["2026-12-30 15:00", "2026-12-30T20:00:00.000Z"],
		["2026-12-30T15:00", "2026-12-30T20:00:00.000Z"],
		["2026-12-30T15:00:00Z", "2026-12-30T15:00:00.000Z"],
	];
	for (const [text, iso] of reads) expect([text, parseWhen(text, now)]).toEqual([text, iso]);
	for (const bad of ["", "15", "dec 30", "13pm", "25:00", "9:75", "Feb 30 3pm", "soon 3pm", "2026-13-01 15:00"]) expect([bad, parseWhen(bad, now)]).toEqual([bad, ""]);
	// What the field shows reads back as the same time.
	for (const h24 of [false, true]) {
		mine.h24 = h24;
		for (const iso of ["2026-12-22T20:00:00.000Z", "2026-12-24T05:00:00.000Z", "2027-02-01T17:15:00.000Z"]) expect(parseWhen(fieldTime(iso, now), now)).toBe(iso);
	}
	expect(clock("2026-12-23T20:00:00Z")).toBe("15:00");
	mine.h24 = false;
	// The days the clocks change: 23 and 25 hours; the hour skipped is the one after.
	expect((dayStart(Date.parse("2026-03-08T12:00:00Z"), 1) - dayStart(Date.parse("2026-03-08T12:00:00Z"))) / 3600_000).toBe(23);
	expect((dayStart(Date.parse("2026-11-01T12:00:00Z"), 1) - dayStart(Date.parse("2026-11-01T12:00:00Z"))) / 3600_000).toBe(25);
	expect(clock(at(2026, 3, 8, 2, 30))).toBe("3:30 AM");
	expect([zoneOf("new york"), zoneOf("utc"), zoneOf("Nowhere")]).toEqual(["America/New_York", "UTC", ""]);
	mine.picked = "";
});

// The user picks their zone on a server's UTC; a draft's time is then theirs, for agents and on the page.
test("the zone picked is the one drafts are scheduled in", async (t) => {
	await grok(t);
	await t.run("accounts", "add", "swarmdotdev");
	expect((await t.run("playbook", "zone", "Tokyo")).stdout).toContain("Asia/Tokyo");
	const made = await t.run("draft", "Swarm is out.", "--at", "2030-01-02 3pm");
	expect(made.stdout).toContain("Jan 2, 3:00 PM (Tokyo time)");
	expect(JSON.parse((await t.run("drafts", "--json")).stdout)[0].at).toBe("2030-01-02T06:00:00.000Z");
	expect((await t.run("playbook")).stdout).toContain("in Asia/Tokyo");
	// Open as the zone changes, it's the same moment, said and kept.
	const w = await t.window();
	await w.click("X");
	await w.click("Start");
	await w.see("2,418", { timeout: 20_000 }); // the first sweep, done
	await w.click("Drafts");
	await w.click("Swarm is out.");
	await w.see("Jan 2, 3:00 PM");
	await t.run("playbook", "zone", "UTC");
	await w.see("Jan 2, 6:00 AM");
	await w.click("Schedule");
	await w.see("Scheduled for Jan 2, 6:00 AM: you'll be reminded.");
	expect(JSON.parse((await t.run("drafts", "--json")).stdout)[0].at).toBe("2030-01-02T06:00:00.000Z");
	expect((await t.run("playbook", "zone", "Nowhere")).code).not.toBe(0);
});
