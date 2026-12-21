import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ALLOWED_DIETS } from "@twiggy/shared";
import { CITY_FALLBACK_COORDINATES, normalizeAllergens, normalizeCity } from "@twiggy/shared";
import { prisma } from "../config/prisma.js";

const evalSchema = z.object({
  diet: z.enum(ALLOWED_DIETS),
  allergens: z.array(z.string()).default([]),
  city: z.string(),
  budget: z.number().int().positive().max(10_000_000)
}).strict();

export async function registerEvalRoutes(app: FastifyInstance): Promise<void> {
  app.post("/api/eval/token", async (request, reply) => {
    const parsed = evalSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: { code: "VALIDATION_ERROR", message: "Invalid evaluation profile", issues: parsed.error.issues } });
    let city: keyof typeof CITY_FALLBACK_COORDINATES;
    let allergens: string[];
    try {
      city = normalizeCity(parsed.data.city);
      allergens = normalizeAllergens(parsed.data.allergens);
    } catch (error) {
      return reply.status(400).send({ error: { code: "VALIDATION_ERROR", message: error instanceof Error ? error.message : "Invalid evaluation profile" } });
    }
    const fallback = CITY_FALLBACK_COORDINATES[city];
    const user = await prisma.user.create({
      data: {
        email: null,
        name: "Evaluation User",
        passwordHash: null,
        city,
        address: null,
        latitude: fallback.latitude,
        longitude: fallback.longitude,
        diet: parsed.data.diet,
        allergens,
        defaultBudgetPaise: parsed.data.budget * 100,
        isSandbox: true
      }
    });
    const token = app.jwt.sign({ sub: user.id, sandbox: true }, { expiresIn: "24h" });
    return reply.status(200).send({ token });
  });
}
