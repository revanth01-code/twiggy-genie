import { it, expect } from "vitest";
import { readStream, type Event } from "../app/api";

function parse(source: string, chunkSize: number) {
  const bytes = new TextEncoder().encode(source);
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < bytes.length; i += chunkSize)
        c.enqueue(bytes.slice(i, i + chunkSize));
      c.close();
    },
  });
  const events: Event[] = [];
  return readStream(stream, (e) => events.push(e)).then(() => events);
}
const end = 'id: end\nevent: message_end\ndata: {"messageId":"a"}\n\n';
it.each([1, 4, 500])(
  "assembles UTF-8, CRLF, multiline and batched frames with %i byte chunks",
  async (n) => {
    const events = await parse(
      ': ping\r\n\r\nid: 1\r\nevent: text_delta\r\ndata: {\r\ndata: "delta":"₹300 🌶"}\r\n\r\n' +
        end,
      n,
    );
    expect(events).toEqual([
      { event: "text_delta", id: "1", data: { delta: "₹300 🌶" } },
      { event: "message_end", id: "end", data: { messageId: "a" } },
    ]);
  },
);
it("fails on interruption without message_end", async () => {
  await expect(
    parse('event: text_delta\ndata: {"delta":"yes"}\n\n', 5),
  ).rejects.toThrow("interrupted");
});
it("rejects provider SSE errors even with a completion event", async () => {
  await expect(
    parse(
      'event: error\ndata: {"code":"GENIE_RATE_LIMITED","message":"quota"}\n\n' +
        end,
      50,
    ),
  ).rejects.toThrow("busy");
});
it("validates payloads", async () => {
  await expect(
    parse("event: order_placed\ndata: {}\n\n" + end, 128),
  ).rejects.toThrow();
});
