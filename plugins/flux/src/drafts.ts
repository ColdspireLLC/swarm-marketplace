// What someone is typing, kept here so a recording of the page does not
// put the server's copy back over it. A picture still uploading stays
// until its URL arrives.
import { ui } from "swarm";

// Tracked: what reads a draft renders again as it's typed, and nothing else.
// Each window its own, and its own saves: what's typed on a phone isn't
// the desktop's until Flux has it.
const drafts = ui.store(new Map<string, string>(), { window: true });
const timers = ui.store(new Map<string, number>(), { window: true });

export function drafted(key: string, server: string): string {
	return drafts.has(key) ? drafts.get(key)! : server;
}

export function setDraft(key: string, markdown: string) {
	drafts.set(key, markdown);
}

/**
 * Keeps what's typed, and saves it once typing pauses. The draft goes once
 * saved, unless keep says it's still being written: Flux's copy can differ
 * (a title it trims), and it would come back over what's typed after it.
 */
export function editDraft(key: string, markdown: string, save: (markdown: string) => Promise<void>, keep?: () => boolean) {
	drafts.set(key, markdown);
	if (markdown.includes("flux-local:")) return;
	const pending = timers.get(key);
	if (pending) clearTimeout(pending);
	timers.set(key, setTimeout(() => {
		timers.delete(key);
		const current = drafts.get(key);
		if (current === undefined || current.includes("flux-local:")) return;
		void save(current).then(() => {
			if (drafts.get(key) === current && !keep?.()) drafts.delete(key);
		}, (error: unknown) => {
			ui.toast(error instanceof Error ? error.message : String(error));
		});
	}, 400));
}

/** Puts an uploaded picture's URL where its placeholder was, and saves. keep leaves the draft, as a comment still being written. */
export async function finishUpload(key: string, fileId: string, url: string, save: (markdown: string) => Promise<void>, keep = false) {
	const current = drafts.get(key);
	if (current === undefined || !current.includes("flux-local:" + fileId)) return;
	const next = current.replaceAll("flux-local:" + fileId, url);
	drafts.set(key, next);
	if (next.includes("flux-local:")) return;
	await save(next);
	if (!keep && drafts.get(key) === next) drafts.delete(key);
}

export function clearDraft(key: string) {
	drafts.delete(key);
	const pending = timers.get(key);
	if (pending) clearTimeout(pending);
	timers.delete(key);
}
