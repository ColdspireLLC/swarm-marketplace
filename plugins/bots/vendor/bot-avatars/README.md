# bot-avatars

The renderer of [bot-avatars](https://github.com/Jakubantalik/Libraries.dev/tree/main/packages/bot-avatars)
by Jakub Antalik (MIT, `LICENSE`), the animated 3D avatars of
[libraries.dev/bots](https://libraries.dev/bots): its rig (`engine.ts`), its
drawing (`draw.ts`, `mesh.ts`, `plastic.ts`, `wear.ts`) and its shapes,
presets and colours, unchanged, from commit
`a1b5bde2fb00fcecc4143f0f1d516f3bb5e5759a` (2026-12-03), version 0.2.2.
Each file has a `// @ts-nocheck` line added at its top (its types are
the browser's, which a plugin's don't include), and a few additions to
`draw.ts` and `wear.ts`, each marked "Bots": a call of `cfg.features`, given the face's
`at` (which places a feature on the turned head, as the eyes are), so
Bots can draw a nose, cheeks and brows (`../../features.ts`); and
`cfg.partsKey`, the key the thin parts' forms are kept by when it isn't
the body's (an antenna changed, the body's fur kept); a call of
`cfg.coat` before the face, given the body's transform and its front's,
so Bots can lay markings in a second colour on it (`../../coat.ts`); and
`cfg.mouthInk`, the mouth's ink where it isn't the eyes'; and
`cfg.wearPath` and `cfg.wearCap`, the outline what's worn is fitted to
where it isn't the whole body's (its head, without its flippers), and
how low a hat may sit (just over its eyes), which `wear.ts` keeps to
(`seated`, `seatCap`, marked "Bots" too); and `cfg.hatPath`, an outline
of its own for a hat where its head's would make it a lid; and in
`wear.ts`, `Wear.more`, two hooks through which Bots draws hats and
neckwear of its own (`../../wearmore.ts`) from this file's pieces, given
out as `wearKit`; three more glasses' frames (`aviators`, `tiny`,
`visor`, a frame's dark lenses now its `dark`); a hat's meshes kept by
its head and how low it may sit (`capOwner`: kept by its head alone, a
hat stayed where it was as glasses came on under it); and headphones
sized by a head's height over its ears as well as its width
(`phonesOf`). And `plastic.ts`
has a hook, its lines marked "Bots" too: `setNative`, through which
Bots has canvas.wasm bake the plush pile (`furJob`) and make the matcaps
(`buildMatcap`, `buildFabricMatcap`) in their place, ported to Rust in
`../../canvas/src/fur.rs` and `matcap.rs`: the same pixels, in a
fiftieth of the time QuickJS took; and its forms are kept by when last
used, 96 of them, where it let all 48 go at once. And `color.ts`' `richer` keeps what it made (a few
hundred colours), marked "Bots": each picture asked it again.

Its React component and its animation ticker are left out: Bots draws
frames with `Sim` and `draw` on the canvas `../../canvas.ts` gives the
plugin, and the window plays them (`../../render.ts`).

To update it, copy those files from a newer release over these, add the
line and those marked back, and check the pictures (`bots.test.ts`'
shots). Where the release changed the pile or the matcaps, port the
change to the Rust as well: `tools/nativecheck.ts` compares the two
pixel for pixel, and fails while they differ.
