import { describe, expect, it } from "vitest";
import {
  approvalIncludesModification,
  hashPreviewValue,
  isPureApproval
} from "../../src/genie/confirmation-controller.js";

describe("Genie confirmation controller", () => {
  it("recognizes only explicit unambiguous approvals", () => {
    expect(isPureApproval("yes")).toBe(true);
    expect(isPureApproval("place the order")).toBe(true);
    expect(isPureApproval("yes, make it two")).toBe(false);
    expect(isPureApproval("maybe")).toBe(false);
  });

  it("detects approval messages that also change the order", () => {
    expect(approvalIncludesModification("yes, make it two")).toBe(true);
    expect(approvalIncludesModification("swap it for paneer")).toBe(true);
    expect(approvalIncludesModification("yes")).toBe(false);
  });

  it("hashes preview snapshots deterministically", () => {
    const snapshot = { cartVersion: 4, dishIds: ["D2114"], totalPaise: 27200 };
    expect(hashPreviewValue(snapshot)).toBe(hashPreviewValue(JSON.parse(JSON.stringify(snapshot))));
  });
});
