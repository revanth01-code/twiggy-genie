import { z } from "zod";
import type { Api } from "./api";
import type { SpeechProvider } from "./speech";

const vendor = z.enum(["sarvam", "groq"]);
export const capabilities = z.object({ providers: z.array(vendor).max(2) });
export type Vendor = z.infer<typeof vendor>;
const result = z.object({
  text: z.string().trim().min(1).max(2000),
  provider: vendor,
  latencyMs: z.number().nonnegative(),
  durationMs: z.number().positive(),
});
export type Reading = {
  provider: Vendor;
  text?: string;
  latencyMs?: number;
  durationMs?: number;
};

export function wav(samples: Float32Array) {
  const data = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(data);
  const tag = (i: number, s: string) =>
    Array.from(s).forEach((c, j) => v.setUint8(i + j, c.charCodeAt(0)));
  tag(0, "RIFF");
  v.setUint32(4, data.byteLength - 8, true);
  tag(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true);
  v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  tag(36, "data");
  v.setUint32(40, data.byteLength - 44, true);
  samples.forEach((sample, i) =>
    v.setInt16(
      44 + i * 2,
      Math.max(-32768, Math.min(32767, Math.round(sample * 32768))),
      true,
    ),
  );
  return new Blob([data], { type: "audio/wav" });
}

export function recorder(
  api: Api,
  providers: Vendor[],
  level: (n: number) => void,
  compare: (rows: Reading[]) => void,
  ready: () => void,
): SpeechProvider {
  return {
    start(language, events) {
      const cancel = new AbortController();
      const audio = new AudioContext();
      let media: MediaRecorder | undefined, stream: MediaStream | undefined;
      let timeout: number,
        frame: number,
        stopping = false;
      const release = () => {
        clearTimeout(timeout);
        cancelAnimationFrame(frame);
        stream?.getTracks().forEach((t) => t.stop());
      };
      function dispose() {
        cancel.abort();
        if (media?.state === "recording") media.stop();
        release();
        if (audio.state !== "closed") void audio.close().catch(() => {});
      }
      function fail(message: string, providerFailure=false) {
        if (cancel.signal.aborted) return;
        dispose();
        events.failed(message,providerFailure);
      }
      function stop() {
        if (stopping || cancel.signal.aborted) return;
        stopping = true;
        if (!media || media.state !== "recording")
          return fail("Microphone wasn’t ready. Tap to start again.");
        events.pending();
        media.stop();
        release();
        timeout = window.setTimeout(
          () => fail("Transcription timed out. Try again or type.",true),
          22000,
        );
      }
      async function finish(data: Blob) {
        if (cancel.signal.aborted) return;
        try {
          if (!stopping) return fail("Recording interrupted. Try again.");
          const decoded = await audio.decodeAudioData(await data.arrayBuffer());
          if (decoded.duration < 0.15 || decoded.duration > 30)
            return fail("Record between a moment and 30 seconds.");
          const render = new OfflineAudioContext(
            1,
            Math.ceil(decoded.duration * 16000),
            16000,
          );
          const source = render.createBufferSource();
          source.buffer = decoded;
          source.connect(render.destination);
          source.start();
          const blob = wav((await render.startRendering()).getChannelData(0));
          if (cancel.signal.aborted) return;
          const rows: Reading[] = await Promise.all(
            providers.map((provider) =>
              api
                .get(
                  "speech?provider=" + provider + "&language=" + language,
                  result,
                  "POST",
                  blob,
                  cancel.signal,
                )
                .catch(() => ({ provider })),
            ),
          );
          if (cancel.signal.aborted) return;
          if (rows.length > 1) compare(rows);
          const best = rows.find((r) => r.text);
          if (!best?.text)
            return fail(
              "No transcript available. Retry, switch provider or type.",true,
            );
          dispose();
          events.final({ language, text: best.text });
        } catch {
          fail("Couldn’t decode the recording. Try browser dictation or type.");
        }
      }
      async function begin() {
        try {
          const resumed = audio.resume().catch(() => undefined);
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (cancel.signal.aborted) return release();
          await resumed;
          if (cancel.signal.aborted) return release();
          const analyser = audio.createAnalyser();
          analyser.fftSize = 512;
          audio.createMediaStreamSource(stream).connect(analyser);
          const samples = new Float32Array(analyser.fftSize);
          let last = 0;
          function tick(now: number) {
            if (now - last > 75) {
              analyser.getFloatTimeDomainData(samples);
              level(
                Math.min(
                  1,
                  5 *
                    Math.sqrt(
                      samples.reduce((s, x) => s + x * x, 0) / samples.length,
                    ),
                ),
              );
              last = now;
            }
            frame = requestAnimationFrame(tick);
          }
          media = new MediaRecorder(stream);
          const chunks: Blob[] = [];
          media.ondataavailable = (e) => chunks.push(e.data);
          media.onerror = () =>
            fail("Recording failed. Check your microphone and retry.");
          media.onstop = () => void finish(new Blob(chunks));
          media.start();
          ready();
          tick(0);
          clearTimeout(timeout);
          timeout = window.setTimeout(stop, 28000);
        } catch {
          fail("Microphone unavailable. Check permission or type.");
        }
      }
      timeout = window.setTimeout(
        () => fail("Check microphone permission and retry."),
        20000,
      );
      void begin();
      return { stop, cancel: dispose };
    },
  };
}
