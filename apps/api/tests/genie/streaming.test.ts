import { describe, expect, it } from "vitest";
import { PassThrough } from "node:stream";
import { endSse, startSse, writeSse } from "../../src/genie/event-stream.js";

describe("Genie SSE events", () => {
  it("writes safe typed events and closes the stream", () => {
    const stream = new PassThrough();
    Object.assign(stream, {
      writeHead: () => stream,
      destroyed: false
    });
    let output = "";
    stream.on("data", (chunk) => {
      output += chunk.toString();
    });
    startSse(stream as unknown as import("node:http").ServerResponse);
    writeSse(stream as unknown as import("node:http").ServerResponse, {
      id: "1",
      event: "text_delta",
      data: { delta: "Hello" }
    });
    endSse(stream as unknown as import("node:http").ServerResponse);
    expect(output).toContain("event: text_delta");
    expect(output).toContain('"delta":"Hello"');
  });
});
