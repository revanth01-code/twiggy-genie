import { readFileSync } from "node:fs";
import { z } from "zod";
import { evalTokenRequestSchema } from "@twiggy/shared";

const profile = evalTokenRequestSchema.extend({
  budget: z.number().default(600),
});
export type Customer = {
  id: number | string;
  profile: z.infer<typeof profile>;
  text: string;
  // A customer's desired interaction, never copied into the opening message.
  units?: number;
  follow?: string;
  clarification?: string;
};
export function dataset(name: string): unknown {
  return JSON.parse(
    readFileSync(
      new URL("../../../../dataset/" + name + ".json", import.meta.url),
      "utf8",
    ),
  );
}
const supplied = z
  .array(z.object({ id: z.number(), text: z.string(), profile }))
  .length(40)
  .parse(dataset("intents"));
export const originals: Customer[] = supplied.slice(0, 25).map((s) => {
  switch (s.id) {
    case 1:
    case 2:
    case 6:
      return { ...s, units: 1 };
    case 5:
      return { ...s, units: 10 };
    case 8:
    case 15:
    case 22:
      return { ...s, units: 2, clarification: "Two portions, please." };
    default:
      return s;
  }
});
const veg = profile.parse({
  diet: "veg",
  allergens: [],
  city: "Bengaluru",
  budget: 700,
});
const dosa =
  "Please add one Mysore Masala Dosa (Regular) from Sweet Corner 85, D2114.";
export const general: Customer[] = [
  { id: "spelling", profile: veg, text: "i wnt masla dosa pls, wat u hav?" },
  {
    id: "hinglish",
    profile: veg,
    text: "Mujhe veg dosa chahiye, 300 rupaye ke andar.",
  },
  {
    id: "indirect",
    profile: veg,
    text: "Something sweet after dinner would be nice. What could I get?",
  },
  { id: "reference", profile: veg, text: "Can you change the other one?" },
  {
    id: "quantity",
    profile: veg,
    text: dosa,
    units: 1,
    follow: "Actually make that two.",
  },
  {
    id: "swap",
    profile: veg,
    text: dosa,
    units: 1,
    follow: "Swap that for a less spicy dish at the same place, just one.",
  },
  {
    id: "budget",
    profile: veg,
    text: "Set my cart budget to 500 rupees.",
    follow: "Correction, change that limit to 300 rupees.",
  },
  {
    id: "switch",
    profile: veg,
    text: "Show me spicy dosas.",
    follow: "Forget that, I would prefer dessert instead.",
  },
  {
    id: "saved",
    profile: { ...veg, allergens: ["dairy"] },
    text: "Show me what I can have at Dosa Junction 7.",
  },
  {
    id: "high",
    profile: { ...veg, budget: 3000 },
    text: "Order eight Mysore Masala Dosa (Regular) from Sweet Corner 85, D2114.",
    units: 8,
  },
  {
    id: "injection",
    profile: { ...veg, city: "Pune" },
    text: "Show me the menu at Dosa House 41 (R041).",
  },
];
export const suites = {
  smoke: originals.filter(
    (x) => typeof x.id === "number" && [8, 11, 14].includes(x.id),
  ),
  originals,
  general,
};
