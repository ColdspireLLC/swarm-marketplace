// Pictures that ship drawn, so a first look at Bots draws nothing: the
// templates, by their key (render.ts' keyOf), at the sizes they're shown;
// and every shape's tile, plain, as cells of one picture (SHAPES: a window
// keeps only so many pictures, and the studio shows every shape at once).
// Written by tools/pictures.ts; see README.md.
export const BUNDLED: { [key: string]: string } = {
	"ba0.2.2-c5|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|28": "pictures/cf4b991af45e411a.png",
	"ba0.2.2-c5|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|40": "pictures/5826c527e36db757.png",
	"ba0.2.2-c5|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|56": "pictures/c145e2e827282f22.png",
	"ba0.2.2-c5|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||working|40": "pictures/8dc2b4319310d719.png",
	"ba0.2.2-c5|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||working|44": "pictures/0e05684ea3b2e4cd.png",
	"ba0.2.2-c5|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|28": "pictures/2ba837171a4dfba5.png",
	"ba0.2.2-c5|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|40": "pictures/963613567e8df1b5.png",
	"ba0.2.2-c5|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|56": "pictures/347b0944a312b595.png",
	"ba0.2.2-c5|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||working|40": "pictures/72bd04c8cbd6c3f7.png",
	"ba0.2.2-c5|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||working|44": "pictures/6dbddc43d4605f7a.png",
	"ba0.2.2-c5|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|28": "pictures/cf09a7942c0fe64a.png",
	"ba0.2.2-c5|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|40": "pictures/3570115c2406ebd9.png",
	"ba0.2.2-c5|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|56": "pictures/05e83e1db8733371.png",
	"ba0.2.2-c5|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||working|40": "pictures/85096bf67a0102d5.png",
	"ba0.2.2-c5|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||working|44": "pictures/f5101a900f22e822.png",
	"ba0.2.2-c5|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|28": "pictures/a03c369241734561.png",
	"ba0.2.2-c5|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|40": "pictures/def0c86382d05d07.png",
	"ba0.2.2-c5|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|56": "pictures/b33c3f194781d722.png",
	"ba0.2.2-c5|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||working|40": "pictures/e4db6c07b67e8bca.png",
	"ba0.2.2-c5|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||working|44": "pictures/424b015b56fd291f.png",
	"ba0.2.2-c5|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|28": "pictures/a4b84f1315bfd261.png",
	"ba0.2.2-c5|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|40": "pictures/94ed45242ed84942.png",
	"ba0.2.2-c5|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|56": "pictures/e38e3b131bb0c528.png",
	"ba0.2.2-c5|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||working|40": "pictures/1be2aaf4e4229cde.png",
	"ba0.2.2-c5|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||working|44": "pictures/6948fca5c766ef12.png",
};

/** The shapes' tiles: the picture, its cells a row, and each type's cell. */
export const SHAPES: { src: string; cols: number; at: { [type: string]: number } } = {
	src: "pictures/shapes.png",
	cols: 10,
	at: { clover: 0, flower: 1, triangle: 2, square: 3, blob: 4, ghost: 5, circle: 6, drop: 7, star: 8, droid: 9, mech: 10, alien: 11, hexagon: 12, cat: 13, cloud: 14, pill: 15, pebble: 16, puddle: 17, bunny: 18, bear: 19, mouse: 20, pig: 21, fox: 22, owl: 23, frog: 24, chick: 25, heart: 26, mushroom: 27, egg: 28, ufo: 29, octopus: 30, tooth: 31, pumpkin: 32, bat: 33, cactus: 34, gem: 35, penguin: 36, dog: 37, panda: 38, koala: 39, lion: 40, tiger: 41, monkey: 42, elephant: 43, cow: 44, sheep: 45, deer: 46, hedgehog: 47, whale: 48, shark: 49, bee: 50, dino: 51, crab: 52, raccoon: 53, axolotl: 54, ladybug: 55, fish: 56, giraffe: 57 },
};
