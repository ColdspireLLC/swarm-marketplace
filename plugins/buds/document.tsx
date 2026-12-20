import { ui, type Child, type Style } from "swarm";

const sheet: Style = {
	width: "100%",
	borderWidth: 1,
	borderColor: "border",
	borderRadius: 14,
	overflow: "hidden",
	boxShadow: "0 3px 10px #00000008",
};

// Space independent prose paragraphs without splitting lists, code or linked blocks.
function draftBody(body: string) {
	const parts = body.split(/\n{2,}/);
	if (parts.length > 32 || parts.some((part) => /^[\s+>#~`-]|^\*\s|^\d+[.)]|[\[\]<>\n]/.test(part)))
		return <ui.markdown>{body}</ui.markdown>;
	return (
		<ui.column style={{ gap: 36 }}>
			{parts.map((part, i) =>
				/[*_~`]|https?:/.test(part) ? (
					<ui.markdown key={i} style={{ fontSize: 15, lineHeight: 1.65 }}>
						{part}
					</ui.markdown>
				) : (
					<ui.text key={i} style={{ fontSize: 15, lineHeight: 1.65 }} selectable>
						{part}
					</ui.text>
				),
			)}
		</ui.column>
	);
}
export function documentView(text: string, subject: string, footer?: Child, compact = false) {
	const trimmed = text.trim();
	const first = trimmed.split("\n", 1)[0];
	const heading = first.match(/^#{1,3}\s+(.+?)\s*$|^\*\*(.+?)\*\*$/);
	const title = heading?.[1] || heading?.[2] || subject;
	const body = heading ? trimmed.slice(first.length).trim() : trimmed;
	const illustrated = /release notes|what.s new|announcement|changelog|launch post/i.test(title + " " + subject);
	const snippet = body
		.split(/\n\s*\n/, 1)[0]
		.slice(0, 360)
		.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
		.replace(/^(#+|[-*])\s+/gm, "")
		.replace(/\*\*|`/g, "")
		.replace(/\s+/g, " ");
	return (
		<ui.column style={sheet}>
			{illustrated ? <ui.image src="landscape.svg" alt="" style={{ width: "100%", aspectRatio: 1200 / 208 }} /> : null}
			<ui.column style={{ padding: footer ? 18 : 26, gap: footer ? 8 : 12, media: [{ maxWidth: 540, style: { padding: 14 } }] }}>
				{title ? (
					<ui.text weight={650} style={{ fontSize: footer ? 19 : 22 }} maxLines={footer ? 2 : undefined} selectable={!footer}>
						{title}
					</ui.text>
				) : null}
				{footer ? (
					snippet && snippet !== title ? (
						<ui.text tone="muted" maxLines={compact ? 3 : 2} style={{ fontSize: 14, lineHeight: 1.5 }}>
							{snippet}
						</ui.text>
					) : null
				) : (
					draftBody(body)
				)}
			</ui.column>
			{footer ? (
				<>
					<ui.divider />
					<ui.row gap="s2" align="center" style={{ padding: 11, paddingLeft: 16, paddingRight: 16 }}>
						{footer}
					</ui.row>
				</>
			) : null}
		</ui.column>
	);
}
