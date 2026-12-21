import { z } from "zod";
import { profileSchema } from "./profile.js";

export const evalTokenRequestSchema = z.object({
  diet: profileSchema.shape.diet,
  allergens: z.array(z.string()).default([]),
  city: z.string(),
  budget: z.number().int().positive()
});

export type EvalTokenRequest = z.infer<typeof evalTokenRequestSchema>;
