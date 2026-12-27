import Fastify from "fastify";
import jwt from "@fastify/jwt";
import { afterEach, expect, it, vi } from "vitest";
import { speechRoutes } from "../src/routes/speech.js";

vi.mock("../src/config/prisma.js", () => ({
  prisma: {
    user: { findUnique: async ({ where }: { where: { id: string } }) => where },
  },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("authenticates WAV uploads, enforces provider access and limits, and keeps upstream errors private", async () => {
  vi.stubEnv("VOICE_ALLOW_ALL_AUTHENTICATED", "false");
  vi.stubEnv("VOICE_USER_IDS", "tester");
  vi.stubEnv("VOICE_PROVIDERS", "sarvam,groq");
  vi.stubEnv("SARVAM_API_KEY", "fake");
  vi.stubEnv("GROQ_API_KEY", "fake");

  const fetcher = vi
    .fn()
    .mockImplementation(async () =>
      Response.json({ transcript: "దోస", text: "दो" }),
    );

  vi.stubGlobal("fetch", fetcher);

  const app = Fastify();
  await app.register(jwt, { secret: crypto.randomUUID() });
  await app.register(speechRoutes);

  try {
    const wav = Buffer.alloc(32044);
    wav.write("RIFF");
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(16000, 24);
    wav.writeUInt32LE(32000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(32000, 40);

    const post = (
      payload: Buffer,
      sub = "tester",
      provider = "sarvam",
      mime = "audio/wav",
    ) =>
      app.inject({
        method: "POST",
        url: "/api/speech?language=te-IN&provider=" + provider,
        headers: {
          "content-type": mime,
          ...(sub ? { authorization: "Bearer " + app.jwt.sign({ sub }) } : {}),
        },
        payload,
      });

    expect((await post(wav, "")).statusCode).toBe(401);
    expect((await post(wav, "other")).statusCode).toBe(403);
    expect((await post(wav, "tester", "invalid")).statusCode).toBe(400);

    expect(
      (await post(wav, "tester", "groq", "application/json")).statusCode,
    ).toBe(415);

    expect((await post(wav.subarray(0, 5000))).statusCode).toBe(400);
    expect((await post(Buffer.alloc(960045))).statusCode).toBe(413);
    expect(fetcher).not.toHaveBeenCalled();

    const pair = await Promise.all([post(wav), post(wav)]);

    expect(pair.map((r) => r.statusCode).sort()).toEqual([200, 409]);

    expect(pair.find((r) => r.statusCode === 200)?.json()).toMatchObject({
      text: "దోస",
      durationMs: 1000,
    });

    expect((await post(wav, "tester", "groq")).json()).toMatchObject({
      text: "दो",
    });

    expect(fetcher.mock.calls[0]![1].body.get("mode")).toBe("codemix");
    expect(fetcher.mock.calls[1]![1].body.get("language")).toBe("te");

    fetcher.mockResolvedValueOnce(
      new Response("private failure", { status: 403 }),
    );

    wav[45] = 1;

    const failure = await post(wav);

    expect(failure.statusCode).toBe(502);
    expect(failure.body).not.toContain("private");

    for (let i = 2; i <= 6; i++) {
      wav[45] = i;
      expect((await post(wav)).statusCode).toBe(200);
    }

    wav[45] = 7;

    expect((await post(wav)).statusCode).toBe(429);
    expect(fetcher).toHaveBeenCalledTimes(8);
  } finally {
    await app.close();
  }
});

it("enables voice for all authenticated users when explicitly configured", async () => {
  vi.stubEnv("VOICE_ALLOW_ALL_AUTHENTICATED", "true");
  vi.stubEnv("VOICE_USER_IDS", "");
  vi.stubEnv("VOICE_PROVIDERS", "sarvam,groq");
  vi.stubEnv("SARVAM_API_KEY", "fake");
  vi.stubEnv("GROQ_API_KEY", "fake");

  const fetcher = vi.fn().mockImplementation(async () =>
    Response.json({
      transcript: "Masala dosa",
      text: "Masala dosa",
    }),
  );

  vi.stubGlobal("fetch", fetcher);

  const app = Fastify();
  await app.register(jwt, { secret: crypto.randomUUID() });
  await app.register(speechRoutes);

  try {
    const unauthenticated = await app.inject({
      method: "GET",
      url: "/api/speech",
    });

    expect(unauthenticated.statusCode).toBe(401);

    const wav = Buffer.alloc(32044);
    wav.write("RIFF");
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(16000, 24);
    wav.writeUInt32LE(32000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(32000, 40);

    const url = "/api/speech?language=en-IN&provider=sarvam";

    const denied = await app.inject({
      method: "POST",
      url,
      headers: { "content-type": "audio/wav" },
      payload: wav,
    });

    expect(denied.statusCode).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();

    for (const sub of ["existing-user", "new-user", "evaluator"]) {
      const authorization = "Bearer " + app.jwt.sign({ sub });

      const response = await app.inject({
        method: "GET",
        url: "/api/speech",
        headers: { authorization },
      });

      expect(response.statusCode).toBe(200);

      expect(response.json().providers).toEqual(
        expect.arrayContaining(["sarvam", "groq"]),
      );

      const transcription = await app.inject({
        method: "POST",
        url,
        headers: {
          authorization,
          "content-type": "audio/wav",
        },
        payload: wav,
      });

      expect(transcription.statusCode).toBe(200);

      expect(transcription.json()).toMatchObject({
        text: "Masala dosa",
      });
    }

    expect(fetcher).toHaveBeenCalledTimes(3);
  } finally {
    await app.close();
  }
});
