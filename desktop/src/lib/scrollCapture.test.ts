import { describe, expect, it } from "vitest";
import { newUniqueChars, shouldStopScroll, stitchTextChunks } from "./scrollCapture";

describe("scroll capture", () => {
  it("dedupes overlapping chunks from a scrolled post", () => {
    const stitched = stitchTextChunks([
      "Fellowship opens Monday\nWe fund climate work\nApply with a CV",
      "Apply with a CV\nDeadline is 12 March\nQuestions to hello@example.org",
    ]);
    expect(stitched).toBe(
      "Fellowship opens Monday\nWe fund climate work\nApply with a CV\nDeadline is 12 March\nQuestions to hello@example.org",
    );
  });

  it("stops when the page no longer yields new text", () => {
    const result = shouldStopScroll({
      step: 2,
      previousText: "Same post\nSame ending",
      nextText: "Same post\nSame ending",
    });
    expect(result.stop).toBe(true);
    expect(result.reason).toBe("no-new-text");
  });

  it("stops on user Stop, user input, and max steps", () => {
    expect(
      shouldStopScroll({
        step: 1,
        userStopped: true,
        previousText: "a",
        nextText: "a\nb extra line here",
      }).reason,
    ).toBe("user-stop");
    expect(
      shouldStopScroll({
        step: 1,
        userInput: true,
        previousText: "a",
        nextText: "a\nb extra line here",
      }).reason,
    ).toBe("user-input");
    expect(
      shouldStopScroll({
        step: 8,
        previousText: "a",
        nextText: "a\ncompletely new paragraph of text",
      }).reason,
    ).toBe("max-steps");
  });

  it("counts only unseen lines as new content", () => {
    expect(newUniqueChars("Hello world", "Hello world")).toBe(0);
    expect(newUniqueChars("Hello world", "Hello world\nAnother line")).toBeGreaterThan(0);
  });
});
