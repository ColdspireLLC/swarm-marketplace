import { ui, type Child, type Style } from "swarm";

const sheet: Style = {
	width: "100%",
	borderWidth: 1,
	borderColor: "edge",
	borderRadius: "card",
	overflow: "hidden",
	boxShadow: "0 3px 10px #00000008",
};

export function documentView(text: string, subject: string, footer?: Child) {
	const trimmed = text.trim();
	const first = trimmed.split("\n", 1)[0];
	const heading = first.match(/^#{1,3}\s+(.+?)\s*$|^\*\*(.+?)\*\*$/);
	const title = heading?.[1] || heading?.[2] || subject;
	const body = heading ? trimmed.slice(first.length).trim() : trimmed;
	const illustrated = /release notes|what.s new|announcement|changelog|launch post/i.test(title + " " + subject);
	const snippet = body
		.slice(0, 360)
		.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
		.replace(/^(#+|[-*])\s+/gm, "")
		.replace(/\*\*|`/g, "")
		.replace(/\s+/g, " ");
	return (
		<ui.column style={sheet}>
			{illustrated ? <ui.image src="landscape.svg" alt="" style={{ width: "100%", aspectRatio: 1200 / 208 }} /> : null}
			<ui.column style={{ padding: footer ? 18 : 24, gap: 12, media: [{ maxWidth: 540, style: { padding: 14 } }] }}>
				{title ? (
					<ui.text weight={650} style={{ fontSize: footer ? 19 : 22 }} maxLines={footer ? 2 : undefined} selectable={!footer}>
						{title}
					</ui.text>
				) : null}
				{footer ? (
					snippet && snippet !== title ? (
						<ui.text tone="muted" maxLines={3}>
							{snippet}
						</ui.text>
					) : null
				) : (
					<ui.markdown>{body}</ui.markdown>
				)}
			</ui.column>
			{footer ? (
				<>
					<ui.divider />
					<ui.row gap="s2" align="center" style={{ padding: 12 }}>
						{footer}
					</ui.row>
				</>
			) : null}
		</ui.column>
	);
}
