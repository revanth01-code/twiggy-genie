import { Flame, Leaf, Clock3, ArrowUpRight } from "lucide-react";
import {
  ALLOWED_DIETS,
  SUPPORTED_CITIES,
  CANONICAL_ALLERGENS,
  profileSchema,
} from "@twiggy/shared";
import type { User } from "./api";
export function Mark({ size = 42 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
    >
      <path
        d="M2 19Q2 16 6 16H42Q46 16 45 20Q43 33 31 38L32 44L21 40Q5 39 2 19"
        fill="#f45d20"
      />
      <path
        d="M14 24v3m18-3v3m-12 3q4 4 8 0"
        stroke="white"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M25 0Q26 9 35 9Q26 10 25 18Q24 10 15 9Q24 8 25 0M10 5Q11 10 16 10Q11 11 10 15Q9 11 4 10Q9 10 10 5"
        fill="#f45d20"
      />
    </svg>
  );
}
export function Brand({ href = "#home" }: { href?: string }) {
  return (
    <a href={href} className="brand">
      <Mark />
      <span>
        Twiggy <b>Genie</b>
      </span>
    </a>
  );
}
const examples = [
  { icon: Flame, text: "Spicy vegetarian food under ₹300" },
  { icon: Leaf, text: "Something Jain-friendly for dinner" },
  { icon: Clock3, text: "Chinese food within 30 minutes" },
];
export function Prompts({ pick }: { pick: (text: string) => void }) {
  return (
    <div className="prompts">
      {examples.map(({ icon: Icon, text }) => (
        <button key={text} onClick={() => pick(text)}>
          <span className="tile">
            <Icon size={23} />
          </span>
          <span>{text}</span>
          <ArrowUpRight size={18} />
        </button>
      ))}
    </div>
  );
}

export const diets = {
  veg: "Vegetarian",
  nonveg: "Non-vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
};
export function Preferences({ user }: { user?: User }) {
  return (
    <>
      <label>
        Your name
        <input
          required
          name="name"
          autoComplete="name"
          maxLength={100}
          defaultValue={user?.name ?? ""}
        />
      </label>
      <div className="fields">
        <label>
          City
          <select name="city" defaultValue={user?.city}>
            {SUPPORTED_CITIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Budget (₹)
          <input
            required
            name="budget"
            type="number"
            min="1"
            max="10000000"
            defaultValue={user ? user.budget / 100 : 600}
          />
        </label>
      </div>
      <label>
        Delivery address
        <input
          required
          name="address"
          autoComplete="street-address"
          maxLength={500}
          defaultValue={user?.address ?? ""}
        />
      </label>
      <label>
        Diet
        <select name="diet" defaultValue={user?.diet}>
          {ALLOWED_DIETS.map((d) => (
            <option key={d} value={d}>
              {diets[d]}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>Exclude listed allergens</legend>
        <div className="checks">
          {CANONICAL_ALLERGENS.map((a) => (
            <label key={a}>
              <input
                type="checkbox"
                name="allergens"
                value={a}
                disabled={user?.allergens.includes(a)}
                defaultChecked={user?.allergens.includes(a)}
              />
              {a.replace("_", " ")}
            </label>
          ))}
        </div>
        <small>Based on listed allergens. Cross-contact is possible.</small>
      </fieldset>
    </>
  );
}
export function preferences(form: FormData) {
  return profileSchema.parse({
    ...Object.fromEntries(form),
    allergens: form.getAll("allergens"),
    budget: Number(form.get("budget")),
  });
}
