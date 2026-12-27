import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authenticatedUser } from "../common/auth.js";
import { readEnvironment } from "../config/env.js";

const provider = z.enum(["sarvam", "groq"]);
type Provider = z.infer<typeof provider>;
const query = z.strictObject({
  provider,
  language: z.enum(["en-IN", "hi-IN", "te-IN"]),
});
const limit = 44 + 30 * 32000;
const text = z.string().trim().min(1).max(2000);

// Accept only our canonical 16 kHz mono PCM envelope. Never trust filename,
// Content-Length or a client-reported duration.
function validAudio(b: unknown): b is Buffer {
  return (
    Buffer.isBuffer(b) &&
    b.length >= 4844 &&
    b.length <= limit &&
    b.length % 2 === 0 &&
    b.toString("latin1", 0, 4) === "RIFF" &&
    b.readUInt32LE(4) === b.length - 8 &&
    b.toString("latin1", 8, 16) === "WAVEfmt " &&
    b.readUInt32LE(16) === 16 &&
    b.readUInt16LE(20) === 1 &&
    b.readUInt16LE(22) === 1 &&
    b.readUInt32LE(24) === 16000 &&
    b.readUInt32LE(28) === 32000 &&
    b.readUInt16LE(32) === 2 &&
    b.readUInt16LE(34) === 16 &&
    b.toString("latin1", 36, 40) === "data" &&
    b.readUInt32LE(40) === b.length - 44
  );
}

async function recognize(
  audio: Buffer,
  p: z.infer<typeof query>,
  key: string,
  signal: AbortSignal,
) {
  const sarvam = p.provider === "sarvam";
  const body = new FormData();
  body.set(
    "file",
    new Blob([new Uint8Array(audio)], { type: "audio/wav" }),
    "speech.wav",
  );
  body.set("model", sarvam ? "saaras:v4" : "whisper-large-v3-turbo");
  if (sarvam) {
    body.set("language_code", p.language);
    body.set("mode", p.language === "en-IN" ? "transcribe" : "codemix");
  } else body.set("language", p.language.slice(0, 2));
  const response = await fetch(
    sarvam
      ? "https://api.sarvam.ai/speech-to-text"
      : "https://api.groq.com/openai/v1/audio/transcriptions",
    {
      method: "POST",
      body,
      signal,
      redirect: "error",
      headers: sarvam
        ? { "api-subscription-key": key }
        : { Authorization: "Bearer " + key },
    },
  );
  if (!response.ok) {
    await response.body?.cancel();
    return { status: response.status === 429 ? 429 : 502 };
  }
  const data: unknown = await response.json();
  const transcript = sarvam
    ? z.object({ transcript: text }).parse(data).transcript
    : z.object({ text }).parse(data).text;
  return { transcript };
}

export async function speechRoutes(app: FastifyInstance) {
  const env = readEnvironment();
  const keys = { sarvam: env.sarvamApiKey, groq: env.groqApiKey };
  const enabled = new Set(
    (process.env.VOICE_PROVIDERS ?? "").split(",").map((s) => s.trim()),
  );
  const users = new Set(
    (process.env.VOICE_USER_IDS ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const allowAllAuthenticated =
    process.env.VOICE_ALLOW_ALL_AUTHENTICATED === "true";

  const available = (id: string) =>
    allowAllAuthenticated || users.has(id)
      ? provider.options.filter((p) => enabled.has(p) && Boolean(keys[p]))
      : [];
  const recent: { id: string; hash: string; at: number; provider: Provider }[] =
    [];
  app.addContentTypeParser(
    "audio/wav",
    { parseAs: "buffer", bodyLimit: limit },
    (_req, body, done) => done(null, body),
  );
  app.get("/api/speech", async (req, reply) => {
    const user = await authenticatedUser(req);
    return reply
      .header("Cache-Control", "no-store")
      .send({ providers: available(user.id) });
  });
  // Authenticate before reading the body, including oversized or malformed uploads.
  app.post(
    "/api/speech",
    {
      bodyLimit: limit,
      onRequest: async (req, reply) => {
        const user = await authenticatedUser(req);
        const p = query.safeParse(req.query);
        if (!p.success) return reply.code(400).send({});
        if (!available(user.id).includes(p.data.provider))
          return reply.code(403).send({});
        if (req.headers["content-type"] !== "audio/wav")
          return reply.code(415).send({});
      },
    },
    async (req, reply) => {
      const p = query.parse(req.query);
      const id = z.object({ sub: z.string() }).parse(req.user).sub;
      reply.header("Cache-Control", "no-store");
      if (!validAudio(req.body)) return reply.code(400).send({});
      const now = Date.now();
      while (recent[0] && now - recent[0].at >= 60000) recent.shift();
      const hash = createHash("sha256").update(req.body).digest("hex");
      const mine = recent.filter((r) => r.id === id);
      if (mine.some((r) => r.provider === p.provider && r.hash === hash))
        return reply.code(409).send({});
      if (mine.length >= 8 || recent.length >= 40)
        return reply.code(429).send({});
      recent.push({ id, hash, at: now, provider: p.provider });
      const cancel = new AbortController();
      const close = () => cancel.abort();
      reply.raw.once("close", close);
      const signal = AbortSignal.any([
        cancel.signal,
        AbortSignal.timeout(15000),
      ]);
      try {
        const result = await recognize(req.body, p, keys[p.provider]!, signal);
        if (!result.transcript)
          return reply.code(result.status ?? 502).send({});
        return {
          text: result.transcript,
          provider: p.provider,
          durationMs: (req.body.length - 44) / 32,
          latencyMs: Date.now() - now,
        };
      } catch {
        return reply.code(signal.aborted ? 504 : 502).send({});
      } finally {
        reply.raw.off("close", close);
      }
    },
  );
}
