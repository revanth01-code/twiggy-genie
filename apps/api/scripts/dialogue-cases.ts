// Frozen before implementing the new router. These discovery dialogues do not use dataset/intents.json.
export type Target = [
  text: string,
  cuisine: string,
  budget?: number,
  eta?: number,
];
export const heldOut: Target[][] = [
  [
    ["Please find North Indian food under 360", "North Indian", 360],
    ["How about ₹620 instead?", "North Indian", 620],
  ],
  [
    ["Chinesse foood below 450", "Chinese", 450],
    ["within 38 minutes", "Chinese", 450, 38],
  ],
  [
    ["South Indian under 500", "South Indian", 500],
    ["Actually mithai dikhao", "Desserts"],
    ["₹475", "Desserts", 475],
  ],
  [
    ["Chinese within 40 minutes", "Chinese", undefined, 40],
    ["My budget is unclear", "?"],
    ["525", "Chinese", 525, 40],
  ],
  [
    ["I'm craving something delicious", "*"],
    ["Desserts under 550", "Desserts", 550],
  ],
];
export const observed = [
  ["chiness fod under 400"],
  ["Chinese under 400", "for 800?"],
  ["North Indian under", "500"],
  ["kuch sweet dikaho 1000 ke ander"],
  ["I need sweet"],
  ["anything sweet"],
  ["I want something good"],
];
