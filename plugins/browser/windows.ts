// A Windows computer's browsers, through PowerShell, which every Windows
// has (sqlite3 it hasn't): their profiles listed, and one's cookie file
// sent back whole, gzipped, to be read here, with the key of a Chromium's
// Local State that DPAPI opens for the user it runs as. Chrome's own
// app-bound key (v20) is Chrome's alone, and isn't asked for. No "swarm"
// here: tested as it is.

/** Where each browser keeps its profiles on Windows, and the cookie file a profile has. */
export const WINDOWS_BROWSERS = [
	{ name: "Chrome", kind: "chromium", root: "%LOCALAPPDATA%\\Google\\Chrome\\User Data", file: "Cookies" },
	{ name: "Chromium", kind: "chromium", root: "%LOCALAPPDATA%\\Chromium\\User Data", file: "Cookies" },
	{ name: "Brave", kind: "chromium", root: "%LOCALAPPDATA%\\BraveSoftware\\Brave-Browser\\User Data", file: "Cookies" },
	{ name: "Edge", kind: "chromium", root: "%LOCALAPPDATA%\\Microsoft\\Edge\\User Data", file: "Cookies" },
	{ name: "Firefox", kind: "firefox", root: "%APPDATA%\\Mozilla\\Firefox\\Profiles", file: "cookies.sqlite" },
] as const;

/** What the script does: list the profiles, or send one's cookies. */
export type WindowsAsk = { mode: "list" } | { mode: "read"; kind: "chromium" | "firefox"; dir: string };

/** What it answers: the profiles found, or a profile's files and key; error where it couldn't, busy where the browser holds the file. */
export type WindowsAnswer = {
	found?: { name: string; dir: string; folder: string; appBound?: boolean }[];
	db?: string;
	wal?: string;
	key?: string;
	appBound?: boolean;
	error?: string;
	busy?: boolean;
};

const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$a = '__ASK__' | ConvertFrom-Json
function Say($o) { [Console]::Out.Write((ConvertTo-Json -InputObject $o -Compress -Depth 5)) }
function Packed($f) {
	$s = [IO.File]::Open($f, 'Open', 'Read', 'ReadWrite, Delete')
	try {
		$ms = New-Object IO.MemoryStream
		$gz = New-Object IO.Compression.GZipStream($ms, [IO.Compression.CompressionMode]::Compress)
		$s.CopyTo($gz)
		$gz.Close()
		[Convert]::ToBase64String($ms.ToArray())
	} finally { $s.Close() }
}
try {
	if ($a.mode -eq 'list') {
		$found = @()
		foreach ($b in $a.browsers) {
			$root = [Environment]::ExpandEnvironmentVariables($b.root)
			if (-not (Test-Path -LiteralPath $root)) { continue }
			$bound = $false
			$state = Join-Path $root 'Local State'
			if ($b.kind -eq 'chromium' -and (Test-Path -LiteralPath $state)) {
				try { $bound = [bool](Get-Content -LiteralPath $state -Raw -Encoding UTF8 | ConvertFrom-Json).os_crypt.app_bound_encrypted_key } catch { }
			}
			foreach ($d in @(Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue)) {
				if ((Test-Path -LiteralPath (Join-Path $d.FullName $b.file)) -or (Test-Path -LiteralPath (Join-Path $d.FullName "Network\$($b.file)"))) {
					$found += @{ name = $b.name; dir = $d.FullName; folder = $d.Name; appBound = $bound }
				}
			}
		}
		Say @{ found = @($found) }
		exit 0
	}
	$r = @{}
	if ($a.kind -eq 'firefox') {
		$f = Join-Path $a.dir 'cookies.sqlite'
	} else {
		$f = Join-Path $a.dir 'Network\Cookies'
		if (-not (Test-Path -LiteralPath $f)) { $f = Join-Path $a.dir 'Cookies' }
		$state = Join-Path (Split-Path $a.dir -Parent) 'Local State'
		if (Test-Path -LiteralPath $state) {
			$crypt = (Get-Content -LiteralPath $state -Raw -Encoding UTF8 | ConvertFrom-Json).os_crypt
			$r.appBound = [bool]$crypt.app_bound_encrypted_key
			if ($crypt.encrypted_key) {
				$sealed = [Convert]::FromBase64String($crypt.encrypted_key)
				Add-Type -AssemblyName System.Security
				$key = [Security.Cryptography.ProtectedData]::Unprotect($sealed[5..($sealed.Length - 1)], $null, 'CurrentUser')
				$r.key = [Convert]::ToBase64String($key)
			}
		}
	}
	if (-not (Test-Path -LiteralPath $f)) { Say @{ error = "There are no cookies in $($a.dir)." }; exit 0 }
	$r.db = Packed $f
	if (Test-Path -LiteralPath "$f-wal") { $r.wal = Packed "$f-wal" }
	Say $r
} catch {
	$e = $_.Exception
	while ($e.InnerException) { $e = $e.InnerException }
	Say @{ error = $e.Message; busy = ($e.HResult -eq -2147024864 -or $e.HResult -eq -2147024863) }
}
`;

/** The arguments powershell runs the script with, asked ask: encoded, so that no quoting of Windows' is in the way. */
export function windowsScript(ask: WindowsAsk): string[] {
	const json = JSON.stringify(ask.mode === "list" ? { ...ask, browsers: WINDOWS_BROWSERS } : ask).replace(/'/g, "''");
	const script = SCRIPT.replace("__ASK__", () => json);
	// -EncodedCommand takes UTF-16LE, in base64.
	const bytes = new Uint8Array(script.length * 2);
	for (let i = 0; i < script.length; i++) {
		const c = script.charCodeAt(i);
		bytes[2 * i] = c & 0xff;
		bytes[2 * i + 1] = c >> 8;
	}
	return ["-NoProfile", "-NonInteractive", "-EncodedCommand", base64(bytes)];
}

function base64(bytes: Uint8Array): string {
	let s = "";
	for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(s);
}

/** The bytes of base64. */
export function unbase64(text: string): Uint8Array {
	const s = atob(text);
	const out = new Uint8Array(s.length);
	for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
	return out;
}

/** The bytes of a gzip. */
export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
	const ds = new DecompressionStream("gzip");
	const w = ds.writable.getWriter();
	void w.write(new Uint8Array(bytes)).then(() => w.close()).catch(() => {});
	const r = ds.readable.getReader();
	const parts: Uint8Array[] = [];
	let n = 0;
	for (;;) {
		const { done, value } = await r.read();
		if (done) break;
		parts.push(value);
		n += value.length;
	}
	const out = new Uint8Array(n);
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.length;
	}
	return out;
}

/** What the script printed: its answer, or what went wrong in words. */
export function windowsAnswer(stdout: string, stderr: string, code: number): WindowsAnswer {
	const text = stdout.trim();
	if (text.startsWith("{")) {
		try {
			return JSON.parse(text) as WindowsAnswer;
		} catch {
			// Cut short, or not the script's: said below.
		}
	}
	// PowerShell's own errors, with its output redirected, come as CLIXML: their words alone.
	const said = [...stderr.matchAll(/<S S="Error">([^<]*)<\/S>/g)].map((m) => m[1]!.replace(/_x000D__x000A_/g, " ").trim()).filter(Boolean).join(" ");
	return { error: said || stderr.trim().split("\n").pop() || `PowerShell exited ${code}` };
}
