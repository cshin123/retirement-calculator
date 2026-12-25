/** What the hiker can wear, and keeping the choice in the browser. */
const SKINS = [
  ['Porcelain', '#f6d7c3'],
  ['Fair', '#eebf9f'],
  ['Tan', '#d99a72'],
  ['Olive', '#c08a5a'],
  ['Brown', '#9a6240'],
  ['Deep brown', '#744529'],
  ['Dark', '#4e2e1f'],
];
const HAIR_COLORS = [
  ['Black', '#221c1e'],
  ['Dark brown', '#46291c'],
  ['Chestnut', '#7a4526'],
  ['Auburn', '#a5441f'],
  ['Blond', '#dcae62'],
  ['Grey', '#a9acae'],
  ['White', '#eeece6'],
  ['Pink', '#e8739c'],
  ['Blue', '#3f82c4'],
];
const COLORS = [
  ['Coral', '#e2502b'],
  ['Gold', '#f7b23f'],
  ['Leaf', '#4f9a5c'],
  ['Teal', '#1d7f86'],
  ['Sky', '#5aa9dc'],
  ['Navy', '#26406e'],
  ['Plum', '#7d4a86'],
  ['Pink', '#e8839b'],
  ['Cream', '#f7ead6'],
  ['Slate', '#4d5a63'],
  ['Black', '#23282c'],
];
export const LOOK_PAGES = {
  Face: [
    { key: 'skin', label: 'Skin', colors: SKINS },
    {
      key: 'beard',
      label: 'Beard',
      options: [
        ['none', 'None'],
        ['short', 'Short'],
        ['full', 'Full'],
      ],
    },
    {
      key: 'glasses',
      label: 'Glasses',
      options: [
        ['none', 'None'],
        ['round', 'Round'],
        ['shades', 'Sunglasses'],
      ],
    },
  ],
  Hair: [
    {
      key: 'hair',
      label: 'Style',
      options: [
        ['short', 'Short'],
        ['long', 'Long'],
        ['ponytail', 'Ponytail'],
        ['bun', 'Bun'],
        ['curly', 'Curly'],
        ['bald', 'Bald'],
      ],
    },
    { key: 'hairColor', label: 'Color', colors: HAIR_COLORS },
    {
      key: 'greys',
      label: 'On the walk',
      options: [
        ['yes', 'Goes grey with age'],
        ['no', 'Stays the same'],
      ],
    },
  ],
  Clothes: [
    {
      key: 'outfit',
      label: 'Outfit',
      options: [
        ['jacket', 'Jacket'],
        ['tee', 'T-shirt and shorts'],
        ['dress', 'Dress'],
      ],
    },
    { key: 'top', label: 'Top color', colors: COLORS },
    { key: 'bottom', label: 'Pants and shoes', colors: COLORS },
    {
      key: 'hat',
      label: 'Hat',
      options: [
        ['none', 'None'],
        ['sun', 'Sun hat'],
        ['cap', 'Cap'],
        ['beanie', 'Beanie'],
      ],
    },
    { key: 'hatColor', label: 'Hat color', colors: COLORS },
  ],
  Extras: [
    {
      key: 'bag',
      label: 'Carrying',
      options: [
        ['pack', 'Backpack'],
        ['guitar', 'Guitar'],
        ['none', 'Nothing'],
      ],
    },
    { key: 'bagColor', label: 'Bag color', colors: COLORS },
    {
      key: 'pet',
      label: 'Walks with',
      options: [
        ['none', 'No pet'],
        ['dog', 'A dog'],
        ['cat', 'A cat'],
      ],
      shared: true,
    },
    {
      key: 'petColor',
      label: 'Pet color',
      colors: [
        ['Golden', '#d99a4e'],
        ['Brown', '#7a4a2c'],
        ['Black', '#2b2829'],
        ['White', '#f3ece0'],
        ['Grey', '#8d9196'],
      ],
      shared: true,
    },
  ],
};
export const FIRST_LOOKS = [
  {
    skin: '#d99a72',
    beard: 'none',
    glasses: 'none',
    hair: 'short',
    hairColor: '#46291c',
    greys: 'yes',
    outfit: 'jacket',
    top: '#e2502b',
    bottom: '#26406e',
    hat: 'sun',
    hatColor: '#1d7f86',
    bag: 'pack',
    bagColor: '#f7b23f',
    pet: 'dog',
    petColor: '#d99a4e',
  },
  {
    skin: '#9a6240',
    beard: 'none',
    glasses: 'round',
    hair: 'curly',
    hairColor: '#221c1e',
    greys: 'yes',
    outfit: 'jacket',
    top: '#f7b23f',
    bottom: '#1d7f86',
    hat: 'none',
    hatColor: '#e2502b',
    bag: 'pack',
    bagColor: '#7d4a86',
    pet: 'none',
    petColor: '#d99a4e',
  },
];

const STORAGE_KEY = 'island-look';
const ALL_PARTS = Object.values(LOOK_PAGES).flat();

const isChoice = ({ colors, options }, value) =>
  colors ? colors.some(([, color]) => color === value) : options.some(([id]) => id === value);

/** The saved looks for both hikers, skipping anything that isn't a choice today. */
export function loadLooks(storage) {
  let saved = null;
  try {
    saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
  } catch {
    // Unreadable or blocked, so start with the first looks.
  }
  return FIRST_LOOKS.map((first, i) => {
    const look = { ...first };
    for (const part of ALL_PARTS) {
      const value = saved?.[i]?.[part.key];
      if (isChoice(part, value)) look[part.key] = value;
    }
    return look;
  });
}

export function saveLooks(storage, looks) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(looks));
  } catch {
    // Storage is full or blocked. The look still works for this visit.
  }
}

/** Gives one hiker a new look. The pet belongs to the first hiker. */
export function randomizeLook(looks, who, random = Math.random) {
  const any = (list) => list[Math.floor(random() * list.length)];
  for (const { key, colors, options, shared } of ALL_PARTS) {
    if (key === 'greys' || (shared && who)) continue;
    if (colors) looks[who][key] = any(colors)[1];
    else looks[who][key] = key === 'beard' && random() < 0.5 ? 'none' : any(options)[0];
  }
}
