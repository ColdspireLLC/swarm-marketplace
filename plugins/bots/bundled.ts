// Pictures that ship drawn, so a first look at Bots draws nothing: the
// templates, by their key (render.ts' keyOf), at the sizes they're shown;
// every shape's tile, plain, as cells of one picture (SHAPES: a window
// keeps only so many pictures, and the studio shows every shape at once);
// and every choice's tile of the studio's (choices.ts), cells of another.
// Written by tools/pictures.ts; see README.md.
export const BUNDLED: { [key: string]: string } = {
	"ba0.2.2-c9|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|none||default|28": "pictures/77837ac6de876701.png",
	"ba0.2.2-c9|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|none||default|40": "pictures/0fd76dfd20a87235.png",
	"ba0.2.2-c9|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|none||default|44": "pictures/95fb3406d215d7bf.png",
	"ba0.2.2-c9|flower||normal|fabric|classic||none|none|mouth||none|freckles|none|0|none|beanie|none|0|none||default|56": "pictures/e1257555ec6fc297.png",
	"ba0.2.2-c9|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|none||default|28": "pictures/92e035644b75621b.png",
	"ba0.2.2-c9|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|none||default|40": "pictures/733dd9f592ea74cb.png",
	"ba0.2.2-c9|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|none||default|44": "pictures/7e70648757977564.png",
	"ba0.2.2-c9|fox||normal|fabric|classic||none|none|mouth||button|blush|none|0|none|none|none|0|none||default|56": "pictures/b2069ab7843e18e3.png",
	"ba0.2.2-c9|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|none||default|28": "pictures/9b8bb18183ca42f5.png",
	"ba0.2.2-c9|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|none||default|40": "pictures/7e0c19a2fde09046.png",
	"ba0.2.2-c9|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|none||default|44": "pictures/d50f13b396ef7c3f.png",
	"ba0.2.2-c9|mech||normal|fabric|classic||none|none|eyes||none|none|soft|0|none|none|none|1|none||default|56": "pictures/ccedd99446ceb085.png",
	"ba0.2.2-c9|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|bow||default|28": "pictures/d37351e0da5631c4.png",
	"ba0.2.2-c9|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|bow||default|40": "pictures/e05bd7be624a95ab.png",
	"ba0.2.2-c9|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|bow||default|44": "pictures/d74c2a8c6fe763e7.png",
	"ba0.2.2-c9|owl||normal|fabric|classic|own:|none|none|eyes||beak|none|bold|0|none|none|round|0|bow||default|56": "pictures/deae7401333bb750.png",
	"ba0.2.2-c9|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|none||default|28": "pictures/8d6a2607e52d2a11.png",
	"ba0.2.2-c9|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|none||default|40": "pictures/717e3d5c5f731c5b.png",
	"ba0.2.2-c9|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|none||default|44": "pictures/c08560f5d9a90ae8.png",
	"ba0.2.2-c9|star||normal|fabric|classic||none|none|mouth||none|blush|none|1|none|party|none|0|none||default|56": "pictures/27f6dc6c9c021edb.png",
};

/** The shapes' tiles: the picture, and the one at three pixels to a point; its cells a row, its rows, and each type's cell. */
export const SHAPES: { src: string; sharp: string; cols: number; rows: number; at: { [type: string]: number } } = {
	src: "pictures/shapes.png",
	sharp: "pictures/shapes@3x.png",
	cols: 10,
	rows: 6,
	at: { clover: 0, flower: 1, triangle: 2, square: 3, blob: 4, ghost: 5, circle: 6, drop: 7, star: 8, droid: 9, mech: 10, alien: 11, hexagon: 12, cat: 13, cloud: 14, pill: 15, pebble: 16, puddle: 17, bunny: 18, bear: 19, mouse: 20, pig: 21, fox: 22, owl: 23, frog: 24, chick: 25, heart: 26, mushroom: 27, egg: 28, ufo: 29, octopus: 30, tooth: 31, pumpkin: 32, bat: 33, cactus: 34, gem: 35, penguin: 36, dog: 37, panda: 38, koala: 39, lion: 40, tiger: 41, monkey: 42, elephant: 43, cow: 44, sheep: 45, deer: 46, hedgehog: 47, whale: 48, shark: 49, bee: 50, dino: 51, crab: 52, raccoon: 53, axolotl: 54, ladybug: 55, fish: 56, giraffe: 57 },
};

/** The choices' tiles: the picture, and the one for a display of three pixels to a point; its cells' side in points, its cells a row, its rows, and each choice's cell. */
export const CHOICES: { src: string; sharp: string; cell: number; cols: number; rows: number; at: { [key: string]: number } } = {
	src: "pictures/choices.png",
	sharp: "pictures/choices@3x.png",
	cell: 60,
	cols: 10,
	rows: 10,
	at: { "tone-soft": 0, "tone-normal": 1, "tone-vivid": 2, "mat-fabric": 3, "mat-plastic": 4, "mat-smooth": 5, "mat-crisp": 6, "mat-flat": 7, "fur-classic": 8, "fur-short": 9, "fur-shaggy": 10, "fur-curly": 11, "fur-sleek": 12, "mark-none": 13, "mark-belly": 14, "mark-front": 15, "mark-muzzle": 16, "mark-mask": 17, "mark-patches": 18, "mark-stripes": 19, "mark-spots": 20, "mark-dipped": 21, "ears-none": 22, "ears-pointy": 23, "ears-round": 24, "ears-bunny": 25, "ears-mouse": 26, "ears-floppy": 27, "ears-antlers": 28, "ears-wings": 29, "top-none": 30, "top-antenna": 31, "top-antennae": 32, "top-horns": 33, "top-unicorn": 34, "top-sprout": 35, "top-flower": 36, "top-bow": 37, "top-mohawk": 38, "top-tuft": 39, "top-heart": 40, "top-star": 41, "face-eyes": 42, "face-mouth": 43, "nose-none": 44, "nose-button": 45, "nose-heart": 46, "nose-snout": 47, "nose-beak": 48, "nose-whiskers": 49, "nose-big": 50, "nose-clown": 51, "cheeks-none": 52, "cheeks-blush": 53, "cheeks-freckles": 54, "cheeks-both": 55, "brows-none": 56, "brows-soft": 57, "brows-bold": 58, "lashes": 59, "mouth-none": 60, "mouth-fangs": 61, "mouth-teeth": 62, "mouth-tongue": 63, "mouth-mustache": 64, "hat-none": 65, "hat-beret": 66, "hat-beanie": 67, "hat-party": 68, "hat-crown": 69, "hat-tophat": 70, "hat-cowboy": 71, "hat-wizard": 72, "hat-cap": 73, "hat-chef": 74, "hat-santa": 75, "hat-viking": 76, "hat-flowers": 77, "hat-halo": 78, "glasses-none": 79, "glasses-round": 80, "glasses-square": 81, "glasses-shades": 82, "glasses-aviators": 83, "glasses-tiny": 84, "glasses-visor": 85, "glasses-monocle": 86, "glasses-patch": 87, "neck-none": 88, "neck-bow": 89, "neck-tie": 90, "neck-bandana": 91, "neck-bell": 92, "neck-medal": 93, "headphones": 94 },
};
