import { describe, expect, it } from "vitest";
import { commandIntent, detectFieldsFromText, mergeDetectedFields } from "./formDetect";
import { draftLocally } from "./draft";

describe("form detection", () => {
  it("finds labels and questions from page text", () => {
    const fields = detectFieldsFromText("Full name:\nEmail:\nWhy this role?\nPassword:");
    expect(fields.map((field) => field.label)).toEqual([
      "Full name",
      "Email",
      "Why this role?",
      "Password",
    ]);
    expect(fields.find((field) => field.label === "Password")?.kind).toBe("password");
  });

  it("prefers accessibility fields over OCR guesses", () => {
    const merged = mergeDetectedFields(
      [{ id: "a11y-1", label: "Email", kind: "text", value: "" }],
      detectFieldsFromText("Email:\nWhy this role?"),
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]?.id).toBe("a11y-1");
  });

  it("recognizes typed capture and fill commands", () => {
    expect(commandIntent("capture this")).toBe("capture");
    expect(commandIntent("Help me fill this")).toBe("fill");
    expect(commandIntent("save this")).toBeNull();
  });

  it("local drafts never invent unsupported answers", () => {
    const drafts = draftLocally({
      fields: [
        { id: "1", label: "Email", kind: "text" },
        { id: "2", label: "Why this role?", kind: "textarea" },
        { id: "3", label: "Password", kind: "password" },
      ],
      rawThoughts: "",
      profileEmail: "sandra@example.com",
    });
    expect(drafts[0]?.value).toBe("sandra@example.com");
    expect(drafts[0]?.sources[0]?.kind).toBe("profile");
    expect(drafts[1]?.needsYourInput).toBe(true);
    expect(drafts[1]?.value).toBe("");
    expect(drafts[2]?.refused).toBe(true);
  });

  it("does not paste unrelated thoughts into a salary field", () => {
    const drafts = draftLocally({
      fields: [{ id: "salary", label: "Salary expectation", kind: "text" }],
      rawThoughts: "I care about the climate work described on this page.",
    });
    expect(drafts[0]?.value).toBe("");
    expect(drafts[0]?.needsYourInput).toBe(true);
  });
});
