// Pictures that ship drawn, so a first look at Bots draws nothing: the
// templates, by their key (render.ts' keyOf), at the sizes they're shown;
// and every shape's tile, plain, as cells of one picture (SHAPES: a window
// keeps only so many pictures, and the studio shows every shape at once).
// Written by tools/pictures.ts; see README.md.
export const BUNDLED: { [key: string]: string } = {
	"ba0.2.2-c6|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|28": "pictures/478cdff90707a839.png",
	"ba0.2.2-c6|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|40": "pictures/3c42ca00dee8af63.png",
	"ba0.2.2-c6|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|56": "pictures/cab1ba465b4aab30.png",
	"ba0.2.2-c6|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||working|40": "pictures/01633d9d57b34677.png",
	"ba0.2.2-c6|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||working|44": "pictures/4818e683e1a7a154.png",
	"ba0.2.2-c6|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|28": "pictures/f1cb3cda12667edb.png",
	"ba0.2.2-c6|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|40": "pictures/d7a9e6cc03c462fc.png",
	"ba0.2.2-c6|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|56": "pictures/984af9708feb5386.png",
	"ba0.2.2-c6|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||working|40": "pictures/3d49efc303efe11d.png",
	"ba0.2.2-c6|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||working|44": "pictures/03f2b068b2df6277.png",
	"ba0.2.2-c6|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|28": "pictures/59524b458c9880dd.png",
	"ba0.2.2-c6|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|40": "pictures/58268590c6e9aae0.png",
	"ba0.2.2-c6|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|56": "pictures/ffa79b7fa97454fa.png",
	"ba0.2.2-c6|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||working|40": "pictures/1c649c01f70575f4.png",
	"ba0.2.2-c6|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||working|44": "pictures/a16a2f7ce4629746.png",
	"ba0.2.2-c6|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|28": "pictures/a9e52b9b741346b0.png",
	"ba0.2.2-c6|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|40": "pictures/f8416229db0d2d13.png",
	"ba0.2.2-c6|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|56": "pictures/e915b24b3c3c59a7.png",
	"ba0.2.2-c6|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||working|40": "pictures/9affae1e2879c83a.png",
	"ba0.2.2-c6|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||working|44": "pictures/a9d7c080d8ee1576.png",
	"ba0.2.2-c6|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|28": "pictures/5ede3fa042cd94e6.png",
	"ba0.2.2-c6|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|40": "pictures/fcf75ec16bc3c7cc.png",
	"ba0.2.2-c6|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|56": "pictures/eb0672af8e731796.png",
	"ba0.2.2-c6|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||working|40": "pictures/90c1e994f0ab3ce8.png",
	"ba0.2.2-c6|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||working|44": "pictures/aea48df30d0fb8ce.png",
};

/** The shapes' tiles: the picture, its cells a row, and each type's cell. */
export const SHAPES: { src: string; cols: number; at: { [type: string]: number } } = {
	src: "pictures/shapes.png",
	cols: 10,
	at: { clover: 0, flower: 1, triangle: 2, square: 3, blob: 4, ghost: 5, circle: 6, drop: 7, star: 8, droid: 9, mech: 10, alien: 11, hexagon: 12, cat: 13, cloud: 14, pill: 15, pebble: 16, puddle: 17, bunny: 18, bear: 19, mouse: 20, pig: 21, fox: 22, owl: 23, frog: 24, chick: 25, heart: 26, mushroom: 27, egg: 28, ufo: 29, octopus: 30, tooth: 31, pumpkin: 32, bat: 33, cactus: 34, gem: 35, penguin: 36, dog: 37, panda: 38, koala: 39, lion: 40, tiger: 41, monkey: 42, elephant: 43, cow: 44, sheep: 45, deer: 46, hedgehog: 47, whale: 48, shark: 49, bee: 50, dino: 51, crab: 52, raccoon: 53, axolotl: 54, ladybug: 55, fish: 56, giraffe: 57 },
};
