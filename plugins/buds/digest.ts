import type { Job } from "./work";

// Use only the small, bounded job records. No timeline or project reads
// when a sidebar badge or a filter changes.
export type Bucket = "Needs you" | "Working" | "Review" | "Done" | "Other";
export const isWorking = (j: Job) => [1, 2, 4, 5, 8, 9].includes(j.mode);
const inFlight = (stage?: string) => ["Working", "Verifying", "Summarizing"].includes(stage || "");
export const requestTitle = (job: Job) => job.requestTitle || job.title;
export function summarize(jobs: Job[]) {
	const latest = jobs[0];
	const id = latest.group || latest.thread;
	const lead = jobs.find((j) => j.thread === j.leadThread) || jobs.find((j) => j.thread === id) || latest;
	const blocked = jobs.filter((j) => j.mode === 6 || j.mode === 10);
	const working = jobs.filter(isWorking);
	const done = jobs.filter((j) => j.mode === 3).length;
	const stage = latest.stage;
	const paused = stage?.startsWith("Paused") || stage === "Coordination limit reached";
	const ready = (stage === "Recap ready" || !!lead.planning) && done === jobs.length;
	const reviewed = ready && jobs.every((j) => j.reviewed);
	const owner = blocked.find((j) => j.mode === 6) || blocked[0] || working[0] || lead;
	let bucket: Bucket, detail: string;
	if (blocked.length || paused) {
		bucket = "Needs you";
		detail = blocked.length ? owner.label : stage!;
	} else if (working.length || inFlight(stage)) {
		bucket = "Working";
		detail = stage === "Verifying" || stage === "Summarizing" ? stage : working[0]?.label || "Working";
	} else if (ready && !reviewed) {
		bucket = "Review";
		detail = lead.planning
			? "Planning reply ready"
			: jobs.some((j) => /^(write|writing|draft|compose)\b/i.test(j.focus || ""))
				? "Draft ready for review"
				: "Recap ready for review";
	} else if (stage === "Stopped" || latest.label === "Stopped") {
		bucket = "Other";
		detail = "Stopped";
	} else if (done === jobs.length) {
		bucket = "Done";
		detail = reviewed ? "Reviewed" : "Finished";
	} else if (stage === "Recap ready" || jobs.some((j) => j.label === "Interrupted")) {
		bucket = "Needs you";
		detail = "Incomplete reply";
	} else {
		bucket = "Other";
		detail = latest.label || "Ready";
	}
	return {
		id,
		title: requestTitle(lead),
		updated: latest.updated,
		owner,
		lead,
		blocked,
		working,
		done,
		ready,
		reviewed,
		bucket,
		detail,
		jobs,
	};
}
export type Summary = ReturnType<typeof summarize>;
export function digest(jobs: Job[]) {
	const grouped = new Map<string, Job[]>();
	for (const job of jobs) {
		const key = job.group || job.thread;
		const group = grouped.get(key);
		if (group) group.push(job);
		else grouped.set(key, [job]);
	}
	return [...grouped.values()].map(summarize);
}

export function isVerification(r: Job) {
	return r.title.startsWith("Verify · ") || /^(verify|verifier|verification|review|qa|check the draft)\b/i.test(r.focus?.trim() || "");
}
// Jobs move to the front when they report progress. Keep the diagram, checks
// and activity avatars in one order as replies arrive.
export function assignmentOrder(a: Job, b: Job) {
	const rank = (r: Job) => (r.thread === r.leadThread ? 3 : r.thread === r.group ? 0 : isVerification(r) ? 2 : 1);
	return rank(a) - rank(b) || a.thread.localeCompare(b.thread);
}
