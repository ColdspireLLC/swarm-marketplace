// Pictures that ship drawn, so a first look at Bots draws nothing: the
// templates, by their key (render.ts' keyOf), at the sizes they're shown;
// and every shape's tile, plain, as cells of one picture (SHAPES: a window
// keeps only so many pictures, and the studio shows every shape at once).
// Written by tools/pictures.ts; see README.md.
export const BUNDLED: { [key: string]: string } = {
	"ba0.2.2-c8|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|28": "pictures/fd1bf7db6db80144.png",
	"ba0.2.2-c8|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|40": "pictures/e8716700c6591341.png",
	"ba0.2.2-c8|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|56": "pictures/5e1f04233bbcf112.png",
	"ba0.2.2-c8|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||working|40": "pictures/b5599c0e635ccb87.png",
	"ba0.2.2-c8|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||working|44": "pictures/9913a9cb3cab2b9a.png",
	"ba0.2.2-c8|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|28": "pictures/ff3c722d7576696a.png",
	"ba0.2.2-c8|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|40": "pictures/b7356a984675e6ff.png",
	"ba0.2.2-c8|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|56": "pictures/928c03e2cf81c150.png",
	"ba0.2.2-c8|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||working|40": "pictures/3c3bb2028cb6539e.png",
	"ba0.2.2-c8|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||working|44": "pictures/2857a6f03243105b.png",
	"ba0.2.2-c8|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|28": "pictures/c5d72e36f035fdcc.png",
	"ba0.2.2-c8|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|40": "pictures/6262c55191395bc9.png",
	"ba0.2.2-c8|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|56": "pictures/b971438824b0ec1f.png",
	"ba0.2.2-c8|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||working|40": "pictures/515212fce032dc24.png",
	"ba0.2.2-c8|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||working|44": "pictures/410f2d11a906006c.png",
	"ba0.2.2-c8|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|28": "pictures/89e92f0be59c5394.png",
	"ba0.2.2-c8|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|40": "pictures/dcf297d14b4837db.png",
	"ba0.2.2-c8|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|56": "pictures/e3436c38f70fa321.png",
	"ba0.2.2-c8|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||working|40": "pictures/fad4e53feb3a8beb.png",
	"ba0.2.2-c8|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||working|44": "pictures/eaeaf7dd2c138534.png",
	"ba0.2.2-c8|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|28": "pictures/a24472891f0ff9b3.png",
	"ba0.2.2-c8|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|40": "pictures/99c6915f712edcf5.png",
	"ba0.2.2-c8|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|56": "pictures/2bc15b4d15c8719c.png",
	"ba0.2.2-c8|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||working|40": "pictures/277fd859274a8940.png",
	"ba0.2.2-c8|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||working|44": "pictures/60b9240f8b1d034e.png",
};

/** The shapes' tiles: the picture, its cells a row, and each type's cell. */
export const SHAPES: { src: string; cols: number; at: { [type: string]: number } } = {
	src: "pictures/shapes.png",
	cols: 10,
	at: { clover: 0, flower: 1, triangle: 2, square: 3, blob: 4, ghost: 5, circle: 6, drop: 7, star: 8, droid: 9, mech: 10, alien: 11, hexagon: 12, cat: 13, cloud: 14, pill: 15, pebble: 16, puddle: 17, bunny: 18, bear: 19, mouse: 20, pig: 21, fox: 22, owl: 23, frog: 24, chick: 25, heart: 26, mushroom: 27, egg: 28, ufo: 29, octopus: 30, tooth: 31, pumpkin: 32, bat: 33, cactus: 34, gem: 35, penguin: 36, dog: 37, panda: 38, koala: 39, lion: 40, tiger: 41, monkey: 42, elephant: 43, cow: 44, sheep: 45, deer: 46, hedgehog: 47, whale: 48, shark: 49, bee: 50, dino: 51, crab: 52, raccoon: 53, axolotl: 54, ladybug: 55, fish: 56, giraffe: 57 },
};
