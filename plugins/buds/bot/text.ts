// Text cut short for a line: what the Inbox and the Team page show of a
// reply or a question. Pure, so the tests read it without a Swarm.

/** A line of text, cut at a word near max. */
export function clip(s: string, max: number): string {
	const t = s.replace(/\s+/g, " ").trim();
	if (t.length <= max) return t;
	const cut = t.slice(0, max - 1);
	const sp = cut.lastIndexOf(" ");
	return (sp > max * 0.6 ? cut.slice(0, sp) : cut) + "…";
}

/** What a reply leads with: its first sentence or line, plain, and the line after. */
export function summary(markdown: string): { title: string; detail: string } {
	const lines = markdown
		.replace(/```[\s\S]*?(```|$)/g, " ")
		.split("\n")
		.map((l) =>
			l
				.replace(/^#+\s*|^[-*>]\s+|^\d+\.\s+/, "")
				.replace(/[*_`]/g, "")
				.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
				.trim(),
		)
		.filter(Boolean);
	const first = lines[0] ?? "";
	const sentence = /^(.{20,}?[.!?])\s/.exec(first + " ")?.[1] ?? first;
	const rest = first.length > sentence.length ? first.slice(sentence.length).trim() : (lines[1] ?? "");
	return { title: clip(sentence, 140), detail: clip(rest, 160) };
}

/** A model's ID as its name reads: "claude-opus-5-6" is "Opus 5.6", "gpt-5.5" "GPT 5.5"; a dated or sized one without its date or size. */
export function modelName(id: string): string {
	return id
		.replace(/\[.*\]$|-\d{8}$/g, "")
		.replace(/^claude-/, "")
		.replace(/(\d)-(?=\d)/g, "$1.")
		.split(/[-_ ]+/)
		.filter(Boolean)
		.map((w) => (w === "gpt" ? "GPT" : w.slice(0, 1).toUpperCase() + w.slice(1)))
		.join(" ");
}

/** A time soon to come, as a line says it: "today 09:00", "tomorrow 09:00", "Tue 06:00". */
export function dayTime(d: Date): string {
	const now = new Date();
	const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
	const same = d.toDateString() === now.toDateString();
	const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toDateString() === d.toDateString();
	return `${same ? "today" : tomorrow ? "tomorrow" : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]} ${time}`;
}
