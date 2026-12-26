import { expect, it } from "vitest";
import { mealContext } from "../src/genie/meal.js";

it.each([
  ["23:29", "04:59", "late night"],
  ["23:30", "05:00", "breakfast"],
  ["05:30", "11:00", "lunch"],
  ["10:30", "16:00", "evening snacks"],
  ["13:30", "19:00", "dinner"],
  ["17:30", "23:00", "late night"],
  ["18:30", "00:00", "late night"],
])(
  "converts %s UTC to the supported cities' local meal period",
  (utc, time, meal) => {
    expect(mealContext(new Date("2026-12-26T" + utc + ":00Z"))).toEqual({
      time,
      meal,
    });
  },
);
