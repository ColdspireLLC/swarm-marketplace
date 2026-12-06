# bot-avatars

The renderer of [bot-avatars](https://github.com/Jakubantalik/Libraries.dev/tree/main/packages/bot-avatars)
by Jakub Antalik (MIT, `LICENSE`), the animated 3D avatars of
[libraries.dev/bots](https://libraries.dev/bots): its rig (`engine.ts`), its
drawing (`draw.ts`, `mesh.ts`, `plastic.ts`, `wear.ts`) and its shapes,
presets and colours, unchanged, from commit
`a1b5bde2fb00fcecc4143f0f1d516f3bb5e5759a` (2026-12-03), version 0.2.2.
Each file has a `// @ts-nocheck` line added at its top (its types are
the browser's, which a plugin's don't include), and two lines of
`draw.ts`, each marked "Bots": a call of `cfg.features`, given the face's
`at` (which places a feature on the turned head, as the eyes are), so
Bots can draw a nose, cheeks and brows (`../../features.ts`); and
`cfg.partsKey`, the key the thin parts' forms are kept by when it isn't
the body's (an antenna changed, the body's fur kept).

Its React component and its animation ticker are left out: Bots draws
frames with `Sim` and `draw` on the canvas `../../canvas.ts` gives the
plugin, and the window plays them (`../../render.ts`).

To update it, copy those files from a newer release over these, add the
line and those two back, and check the pictures (`bots.test.ts`' shots).
