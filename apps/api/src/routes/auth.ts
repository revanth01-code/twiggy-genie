import type { FastifyInstance } from "fastify";
import bcrypt from "bcrypt";
import { z } from "zod";
import { ALLOWED_DIETS } from "@twiggy/shared";
import { normalizeAllergens, normalizeCity, SUPPORTED_CITIES } from "@twiggy/shared";
import { prisma } from "../config/prisma.js";

const signupSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(72),
  city: z.string(),
  address: z.string().trim().min(1).max(500),
  diet: z.enum(ALLOWED_DIETS),
  allergens: z.array(z.string()).default([]),
  budget: z.number().int().positive().max(10_000_000),
  latitude: z.number().finite().min(-90).max(90).optional(),
  longitude: z.number().finite().min(-180).max(180).optional()
}).strict();

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(72)
}).strict();

const profilePatchSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  city: z.string().optional(),
  address: z.string().trim().min(1).max(500).optional(),
  latitude: z.number().finite().min(-90).max(90).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
  diet: z.enum(ALLOWED_DIETS).optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().int().positive().max(10_000_000).optional()
}).strict();

function safeProfile(user: {
  id: string;
  email: string | null;
  name: string | null;
  city: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  diet: string;
  allergens: string[];
  defaultBudgetPaise: number;
  isSandbox: boolean;
  profileVersion: number;
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    city: user.city,
    address: user.address,
    latitude: user.latitude,
    longitude: user.longitude,
    diet: user.diet,
    allergens: user.allergens,
    budget: user.defaultBudgetPaise,
    isSandbox: user.isSandbox,
    profileVersion: user.profileVersion
  };
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  app.post("/api/auth/signup", async (request, reply) => {
    const parsed = signupSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: { code: "VALIDATION_ERROR", message: "Invalid signup input", issues: parsed.error.issues } });
    let city: (typeof SUPPORTED_CITIES)[number];
    let allergens: string[];
    try {
      city = normalizeCity(parsed.data.city);
      allergens = normalizeAllergens(parsed.data.allergens);
    } catch (error) {
      return reply.status(400).send({ error: { code: "VALIDATION_ERROR", message: error instanceof Error ? error.message : "Invalid profile" } });
    }
    const email = parsed.data.email.toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return reply.status(409).send({ error: { code: "EMAIL_EXISTS", message: "An account already exists for this email" } });

    const workFactor = Number(process.env.BCRYPT_ROUNDS ?? 12);
    const passwordHash = await bcrypt.hash(parsed.data.password, workFactor);
    const user = await prisma.user.create({
      data: {
        email,
        name: parsed.data.name,
        passwordHash,
        city,
        address: parsed.data.address,
        latitude: parsed.data.latitude,
        longitude: parsed.data.longitude,
        diet: parsed.data.diet,
        allergens,
        defaultBudgetPaise: parsed.data.budget * 100,
        isSandbox: false
      }
    });
    const token = app.jwt.sign({ sub: user.id }, { expiresIn: "24h" });
    return reply.status(201).send({ token, user: safeProfile(user) });
  });

  app.post("/api/auth/login", async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: { code: "VALIDATION_ERROR", message: "Invalid login input" } });
    const email = parsed.data.email.toLowerCase();
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user?.passwordHash) return reply.status(401).send({ error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } });
    const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
    if (!valid) return reply.status(401).send({ error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } });
    const token = app.jwt.sign({ sub: user.id }, { expiresIn: "24h" });
    return reply.send({ token, user: safeProfile(user) });
  });

  app.get("/api/auth/me", async (request, reply) => {
    try { await request.jwtVerify(); } catch { return reply.status(401).send({ error: { code: "UNAUTHORIZED", message: "A valid bearer token is required" } }); }
    const subject = (request.user as { sub?: string }).sub;
    if (!subject) return reply.status(401).send({ error: { code: "UNAUTHORIZED", message: "Token is missing a subject" } });
    const user = await prisma.user.findUnique({ where: { id: subject } });
    if (!user) return reply.status(401).send({ error: { code: "UNKNOWN_USER", message: "Authenticated user no longer exists" } });
    return reply.send({ user: safeProfile(user) });
  });

  app.patch("/api/users/profile", async (request, reply) => {
    try { await request.jwtVerify(); } catch { return reply.status(401).send({ error: { code: "UNAUTHORIZED", message: "A valid bearer token is required" } }); }
    const subject = (request.user as { sub?: string }).sub;
    if (!subject) return reply.status(401).send({ error: { code: "UNAUTHORIZED", message: "Token is missing a subject" } });
    const current = await prisma.user.findUnique({ where: { id: subject } });
    if (!current) return reply.status(401).send({ error: { code: "UNKNOWN_USER", message: "Authenticated user no longer exists" } });

    const parsed = profilePatchSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: { code: "VALIDATION_ERROR", message: "Invalid profile input", issues: parsed.error.issues } });
    let city = current.city;
    let allergens = current.allergens;
    try {
      if (parsed.data.city) city = normalizeCity(parsed.data.city);
      if (parsed.data.allergens) allergens = normalizeAllergens(parsed.data.allergens);
    } catch (error) {
      return reply.status(400).send({ error: { code: "VALIDATION_ERROR", message: error instanceof Error ? error.message : "Invalid profile" } });
    }
    const data = {
      name: parsed.data.name,
      city: parsed.data.city === undefined ? undefined : city,
      address: parsed.data.address,
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      diet: parsed.data.diet,
      allergens: parsed.data.allergens === undefined ? undefined : allergens,
      defaultBudgetPaise: parsed.data.budget === undefined ? undefined : parsed.data.budget * 100
    };
    const hasProfileChange = Object.entries(parsed.data).some(([, value]) => value !== undefined);
    const user = await prisma.user.update({
      where: { id: subject },
      data: { ...data, ...(hasProfileChange ? { profileVersion: { increment: 1 } } : {}) }
    });
    return reply.send({ user: safeProfile(user) });
  });
}
