// Pictures that ship drawn, so a first look at Bots draws nothing: the
// templates, by their key (render.ts' keyOf), at the sizes they're shown;
// and every shape's tile, plain, as cells of one picture (SHAPES: a window
// keeps only so many pictures, and the studio shows every shape at once).
// Written by tools/pictures.ts; see README.md.
export const BUNDLED: { [key: string]: string } = {
	"ba0.2.2-c4|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|28": "pictures/162075e2faf0ce7e.png",
	"ba0.2.2-c4|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|40": "pictures/5b9ebced613e5eef.png",
	"ba0.2.2-c4|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|56": "pictures/cffce7c7b2e4c21f.png",
	"ba0.2.2-c4|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||working|40": "pictures/e05d73526de947ce.png",
	"ba0.2.2-c4|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||working|44": "pictures/01b33274451ee254.png",
	"ba0.2.2-c4|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|28": "pictures/f1d838f190b3c653.png",
	"ba0.2.2-c4|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|40": "pictures/25e50c32d630c40d.png",
	"ba0.2.2-c4|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|56": "pictures/ccb6a4fbb9340b54.png",
	"ba0.2.2-c4|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||working|40": "pictures/10693bdf21719056.png",
	"ba0.2.2-c4|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||working|44": "pictures/f965023f16976dfb.png",
	"ba0.2.2-c4|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|28": "pictures/daebe105fbf4b9d9.png",
	"ba0.2.2-c4|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|40": "pictures/0528266c611257f3.png",
	"ba0.2.2-c4|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|56": "pictures/45075b3bd5aadffa.png",
	"ba0.2.2-c4|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||working|40": "pictures/ee837ab8f10e5330.png",
	"ba0.2.2-c4|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||working|44": "pictures/c9ddca3d5fd4f8f2.png",
	"ba0.2.2-c4|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|28": "pictures/aea866437b4a5a6f.png",
	"ba0.2.2-c4|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|40": "pictures/51f03308684746f8.png",
	"ba0.2.2-c4|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|56": "pictures/a96d0ddcc9dd2bc8.png",
	"ba0.2.2-c4|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||working|40": "pictures/453eb2f54ea83559.png",
	"ba0.2.2-c4|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||working|44": "pictures/044ff29e02e893cb.png",
	"ba0.2.2-c4|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|28": "pictures/871739e7f0634232.png",
	"ba0.2.2-c4|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|40": "pictures/3f049a51e7116cc3.png",
	"ba0.2.2-c4|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|56": "pictures/01c77e7ff3e56e4a.png",
	"ba0.2.2-c4|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||working|40": "pictures/d7b9a30ba1ec2958.png",
	"ba0.2.2-c4|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||working|44": "pictures/9bd8b5d691c082cc.png",
};

/** The shapes' tiles: the picture, its cells a row, and each type's cell. */
export const SHAPES: { src: string; cols: number; at: { [type: string]: number } } = {
	src: "pictures/shapes.png",
	cols: 10,
	at: { clover: 0, flower: 1, triangle: 2, square: 3, blob: 4, ghost: 5, circle: 6, drop: 7, star: 8, droid: 9, mech: 10, alien: 11, hexagon: 12, cat: 13, cloud: 14, pill: 15, pebble: 16, puddle: 17, bunny: 18, bear: 19, mouse: 20, pig: 21, fox: 22, owl: 23, frog: 24, chick: 25, heart: 26, mushroom: 27, egg: 28, ufo: 29, octopus: 30, tooth: 31, pumpkin: 32, bat: 33, cactus: 34, gem: 35, penguin: 36, dog: 37, panda: 38, koala: 39, lion: 40, tiger: 41, monkey: 42, elephant: 43, cow: 44, sheep: 45, deer: 46, hedgehog: 47, whale: 48, shark: 49, bee: 50, dino: 51, crab: 52, raccoon: 53, axolotl: 54, ladybug: 55, fish: 56, giraffe: 57 },
};
