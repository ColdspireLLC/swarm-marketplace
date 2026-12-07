// Pictures that ship drawn, so a first look at Bots draws nothing: the
// templates, by their key (render.ts' keyOf), at the sizes they're shown;
// and every shape's tile, plain, as cells of one picture (SHAPES: a window
// keeps only so many pictures, and the studio shows every shape at once).
// Written by tools/pictures.ts; see README.md.
export const BUNDLED: { [key: string]: string } = {
	"ba0.2.2-c9|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|none||default|28": "pictures/77837ac6de876701.png",
	"ba0.2.2-c9|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|none||default|40": "pictures/0fd76dfd20a87235.png",
	"ba0.2.2-c9|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|none||default|56": "pictures/e1257555ec6fc297.png",
	"ba0.2.2-c9|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|none||working|40": "pictures/8d477406dd892b1a.png",
	"ba0.2.2-c9|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|none||working|44": "pictures/1b187fb732793411.png",
	"ba0.2.2-c9|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|none||default|28": "pictures/92e035644b75621b.png",
	"ba0.2.2-c9|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|none||default|40": "pictures/733dd9f592ea74cb.png",
	"ba0.2.2-c9|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|none||default|56": "pictures/b2069ab7843e18e3.png",
	"ba0.2.2-c9|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|none||working|40": "pictures/6e743dd149c2dbc3.png",
	"ba0.2.2-c9|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|none||working|44": "pictures/6d00ac922c3eadd3.png",
	"ba0.2.2-c9|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|none||default|28": "pictures/9b8bb18183ca42f5.png",
	"ba0.2.2-c9|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|none||default|40": "pictures/7e0c19a2fde09046.png",
	"ba0.2.2-c9|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|none||default|56": "pictures/ccedd99446ceb085.png",
	"ba0.2.2-c9|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|none||working|40": "pictures/ebf634c118073d10.png",
	"ba0.2.2-c9|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|none||working|44": "pictures/278c0c572f621878.png",
	"ba0.2.2-c9|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|bow||default|28": "pictures/d37351e0da5631c4.png",
	"ba0.2.2-c9|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|bow||default|40": "pictures/e05bd7be624a95ab.png",
	"ba0.2.2-c9|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|bow||default|56": "pictures/deae7401333bb750.png",
	"ba0.2.2-c9|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|bow||working|40": "pictures/7c8b19661ef96e09.png",
	"ba0.2.2-c9|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|bow||working|44": "pictures/538d7c8de37432ea.png",
	"ba0.2.2-c9|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|none||default|28": "pictures/8d6a2607e52d2a11.png",
	"ba0.2.2-c9|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|none||default|40": "pictures/717e3d5c5f731c5b.png",
	"ba0.2.2-c9|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|none||default|56": "pictures/27f6dc6c9c021edb.png",
	"ba0.2.2-c9|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|none||working|40": "pictures/b78ed20cac07a0e1.png",
	"ba0.2.2-c9|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|none||working|44": "pictures/35301bc41c5e57b7.png",
};

/** The shapes' tiles: the picture, its cells a row, and each type's cell. */
export const SHAPES: { src: string; cols: number; at: { [type: string]: number } } = {
	src: "pictures/shapes.png",
	cols: 10,
	at: { clover: 0, flower: 1, triangle: 2, square: 3, blob: 4, ghost: 5, circle: 6, drop: 7, star: 8, droid: 9, mech: 10, alien: 11, hexagon: 12, cat: 13, cloud: 14, pill: 15, pebble: 16, puddle: 17, bunny: 18, bear: 19, mouse: 20, pig: 21, fox: 22, owl: 23, frog: 24, chick: 25, heart: 26, mushroom: 27, egg: 28, ufo: 29, octopus: 30, tooth: 31, pumpkin: 32, bat: 33, cactus: 34, gem: 35, penguin: 36, dog: 37, panda: 38, koala: 39, lion: 40, tiger: 41, monkey: 42, elephant: 43, cow: 44, sheep: 45, deer: 46, hedgehog: 47, whale: 48, shark: 49, bee: 50, dino: 51, crab: 52, raccoon: 53, axolotl: 54, ladybug: 55, fish: 56, giraffe: 57 },
};
