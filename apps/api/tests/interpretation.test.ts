import { available } from "../src/genie/preferences.js";
import { describe, it, expect } from "vitest";
import { isPureApproval } from "@twiggy/shared";
import { translate, interpret, restrictions } from "../src/genie/query.js";
import { turnIntent } from "../src/genie/intent.js";
import { turnReads } from "../src/genie/search.js";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { cuisines, restaurants, dishes } from "../src/genie/vocabulary.js";

describe("catalogue interpretation", () => {
  it("reflects actual dataset labels", () => {
    const read = (file: string) =>
      z
        .array(z.object({ name: z.string(), cuisine: z.string().optional() }))
        .parse(
          JSON.parse(
            readFileSync(
              new URL("../../../dataset/" + file + ".json", import.meta.url),
              "utf8",
            ),
          ),
        );
    const r = read("restaurants");
    expect(new Set(r.map((i) => i.cuisine))).toEqual(new Set(cuisines));
    expect(new Set(r.map((i) => i.name.replace(/ \d+$/, "")))).toEqual(
      new Set(restaurants),
    );
    expect(new Set(read("dishes").map((i) => i.name.split(" (")[0]))).toEqual(
      new Set(dishes),
    );
  });
  it.each([
    [" NOETH    indian", "North Indian"],
    ["south indain", "South Indian"],
    ["chiness", "Chinese"],
    ["biriyani", "Biryani"],
    ["panner tikka", "Paneer Tikka"],
    ["masala dosaa", "Masala Dosa"],
    ["noeth indian under 300", "North Indian"],
    ["मसाला डोसा", "Masala Dosa"],
  ])("corrects %s", (s, target) => {
    const result = interpret(translate(s));
    expect(result.assumption).toBe(target);
    expect(Object.values(result.search ?? {})).toContain(target);
    expect(turnIntent(translate(s))).toBe("read");
  });
  it.each([
    "vegitarian",
    "order no peanutz",
    "no pnuts",
    "chaat",
    "unicorn soup",
    "order confrm kar do",
    "order dosa undr 300",
    "order confirm kar do isko do kar do",
    "order dosa within 3O minutes",
  ])("clarifies %s", (s) => {
    expect(interpret(translate(s)).question).toBeTruthy();
    expect(isPureApproval(s)).toBe(false);
  });
  it("preserves exclusions", () => {
    expect(restrictions("north indian no peanuts")).toEqual({
      excluded_allergens: ["peanut"],
    });
    expect(
      restrictions(translate("Peanuts nahi chahiye, Jain food suggest karo.")),
    ).toEqual({ diet: "jain", excluded_allergens: ["peanut"] });
    expect(restrictions(translate("Thoda kam teekha chahiye."))).toEqual({
      max_spice_level: 2,
    });
  });
  it("parses explicit Hinglish constraints", () => {
    const s = translate("Bhai 300 ke andar kuch spicy veg mangwa do.");
    expect(turnIntent(s)).toBe("add");
    expect(restrictions(s)).toEqual({
      max_total: 300,
      min_spice_level: 3,
      diet: "veg",
    });
    expect(interpret(s).question).toBeUndefined();
    expect(translate("Isko do kar do.")).toBe("make it 2");
    expect(isPureApproval("Order confirm kar do.")).toBe(true);
    expect(isPureApproval("ऑर्डर कन्फर्म कर दो")).toBe(true);
    expect(isPureApproval("haan")).toBe(false);
  });
  it("coalesces concurrent reads only within this turn and invalidates after writes", async () => {
    let count = 0;
    const call = async () => ({ id: ++count });
    const read = turnReads(call);
    const search = () => read("search_restaurants", { query: "dosa" });
    await Promise.all([
      search(),
      search(),
      read("search_restaurants", { query: "rice" }),
    ]);
    expect(count).toBe(2);
    await read("view_cart", {});
    await read("view_cart", {});
    await read("add_to_cart", {});
    await search();
    await turnReads(call)("search_restaurants", { query: "dosa" });
    expect(count).toBe(7);
  });
});

it("rejects a closed historical restaurant before reading a menu", () => {
  expect(
    available({ id: "R085", city: "Bengaluru", isOpen: false }, "Bengaluru", {
      remaining: 60000,
    }),
  ).toBe(false);
});
