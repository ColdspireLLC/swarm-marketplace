// Which of Chrome for Testing's builds a computer takes.

/** Chrome for Testing's name for this computer, "" where it has no build. */
export function cftPlatformOf(platform: string, userAgent: string): string {
	const arm = /arm64|aarch64/i.test(userAgent);
	if (platform === "darwin") return arm ? "mac-arm64" : "mac-x64";
	if (platform === "windows") return arm ? "" : "win64";
	return arm ? "" : "linux64";
}
