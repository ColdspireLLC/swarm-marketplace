// Pictures that ship drawn, so a first look at Bots draws nothing: the
// templates, by their key (render.ts' keyOf), at the sizes they're shown;
// and every shape's tile, plain, as cells of one picture (SHAPES: a window
// keeps only so many pictures, and the studio shows every shape at once).
// Written by tools/pictures.ts; see README.md.
export const BUNDLED: { [key: string]: string } = {
	"ba0.2.2-c7|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|28": "pictures/9880beb1339fabf0.png",
	"ba0.2.2-c7|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|40": "pictures/063d4158bef8bb35.png",
	"ba0.2.2-c7|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||default|56": "pictures/ddd54ff9ba2f8a83.png",
	"ba0.2.2-c7|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||working|40": "pictures/55f4f59d56417af0.png",
	"ba0.2.2-c7|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|0||working|44": "pictures/a938077459b65afc.png",
	"ba0.2.2-c7|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|28": "pictures/c2823b5e51b35449.png",
	"ba0.2.2-c7|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|40": "pictures/b0dd71e355d49198.png",
	"ba0.2.2-c7|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||default|56": "pictures/a298f18db9652b42.png",
	"ba0.2.2-c7|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||working|40": "pictures/ecd8cd574792db7b.png",
	"ba0.2.2-c7|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|0||working|44": "pictures/ba9e61fc07d7782c.png",
	"ba0.2.2-c7|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|28": "pictures/cec78c60a8b2a2a9.png",
	"ba0.2.2-c7|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|40": "pictures/283a1264e0249fa7.png",
	"ba0.2.2-c7|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||default|56": "pictures/e84660b5ca8674e4.png",
	"ba0.2.2-c7|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||working|40": "pictures/98dd003d50345551.png",
	"ba0.2.2-c7|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|0||working|44": "pictures/a5a2e2d04f28bc78.png",
	"ba0.2.2-c7|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|28": "pictures/c36ea1039dce9c12.png",
	"ba0.2.2-c7|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|40": "pictures/f6af034ef2e57721.png",
	"ba0.2.2-c7|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||default|56": "pictures/d78ee69127a489ff.png",
	"ba0.2.2-c7|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||working|40": "pictures/c022803fcc15d75d.png",
	"ba0.2.2-c7|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|1||working|44": "pictures/019457b8d8e659da.png",
	"ba0.2.2-c7|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|28": "pictures/a807bbfec32ec8d1.png",
	"ba0.2.2-c7|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|40": "pictures/cba94c6b3a19992b.png",
	"ba0.2.2-c7|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||default|56": "pictures/18e1ef0e0c81b253.png",
	"ba0.2.2-c7|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||working|40": "pictures/d55fc44a480d3589.png",
	"ba0.2.2-c7|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|0||working|44": "pictures/0c0ed608e8dedf2e.png",
};

/** The shapes' tiles: the picture, its cells a row, and each type's cell. */
export const SHAPES: { src: string; cols: number; at: { [type: string]: number } } = {
	src: "pictures/shapes.png",
	cols: 10,
	at: { clover: 0, flower: 1, triangle: 2, square: 3, blob: 4, ghost: 5, circle: 6, drop: 7, star: 8, droid: 9, mech: 10, alien: 11, hexagon: 12, cat: 13, cloud: 14, pill: 15, pebble: 16, puddle: 17, bunny: 18, bear: 19, mouse: 20, pig: 21, fox: 22, owl: 23, frog: 24, chick: 25, heart: 26, mushroom: 27, egg: 28, ufo: 29, octopus: 30, tooth: 31, pumpkin: 32, bat: 33, cactus: 34, gem: 35, penguin: 36, dog: 37, panda: 38, koala: 39, lion: 40, tiger: 41, monkey: 42, elephant: 43, cow: 44, sheep: 45, deer: 46, hedgehog: 47, whale: 48, shark: 49, bee: 50, dino: 51, crab: 52, raccoon: 53, axolotl: 54, ladybug: 55, fish: 56, giraffe: 57 },
};
