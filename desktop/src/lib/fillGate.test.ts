import { describe, expect, it, vi } from "vitest";
import {
  acceptAllReviewed,
  acceptDraft,
  applyServerDrafts,
  createFillSession,
  editDraft,
  fillAcceptedFields,
  rejectDraft,
  type DetectedField,
} from "./fillGate";

const fields: DetectedField[] = [
  { id: "name", label: "Full name", kind: "text" },
  { id: "why", label: "Why this role?", kind: "textarea" },
  { id: "pw", label: "Password", kind: "password" },
  { id: "card", label: "Card number", kind: "payment" },
];

describe("approval gate", () => {
  it("fills nothing until the user accepts a draft", async () => {
    const fill = vi.fn(async () => ({ method: "clipboard", instruction: "paste" }));
    let session = createFillSession(fields);
    session = applyServerDrafts(session, [
      {
        fieldId: "name",
        value: "Sandra Mensah",
        sources: [{ kind: "profile", quote: "Sandra Mensah" }],
        needsYourInput: false,
      },
    ]);
    session = await fillAcceptedFields(session, { fill }, { sourcePage: "mock" });
    expect(fill).not.toHaveBeenCalled();
    expect(session.filled).toHaveLength(0);
    expect(session.submitted).toBe(false);
  });

  it("fills only after Accept and still never submits", async () => {
    const fill = vi.fn(async () => ({ method: "clipboard", instruction: "paste" }));
    const submit = vi.fn(async () => undefined);
    let session = createFillSession(fields);
    session = applyServerDrafts(session, [
      {
        fieldId: "name",
        value: "Sandra Mensah",
        sources: [{ kind: "profile", quote: "Sandra Mensah" }],
        needsYourInput: false,
      },
    ]);
    session = acceptDraft(session, "name");
    session = await fillAcceptedFields(session, { fill, submit }, { sourcePage: "https://example.invalid/apply" });
    expect(fill).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
    expect(session.submitted).toBe(false);
    expect(session.filled[0]?.fieldLabel).toBe("Full name");
    expect(session.filled[0]?.value).toBeUndefined();
  });

  it("refuses password and payment fields even if a draft is forced", async () => {
    const fill = vi.fn(async () => ({ method: "clipboard", instruction: "paste" }));
    let session = createFillSession(fields);
    session = {
      ...session,
      drafts: session.drafts.map((draft) =>
        draft.fieldId === "pw" || draft.fieldId === "card"
          ? {
              ...draft,
              value: "should-not-fill",
              sources: [{ kind: "thoughts", quote: "no" }],
              needsYourInput: false,
              refused: false,
              decision: "accepted",
            }
          : draft,
      ),
    };
    session = await fillAcceptedFields(session, { fill }, { sourcePage: "mock" });
    expect(fill).not.toHaveBeenCalled();
    expect(session.filled).toHaveLength(0);
  });

  it("requires provenance and keeps open-ended fields blocked without thoughts or edits", async () => {
    let session = createFillSession(fields);
    session = applyServerDrafts(session, [
      {
        fieldId: "why",
        value: "Invented passion",
        sources: [],
        needsYourInput: false,
      },
    ]);
    expect(session.drafts.find((draft) => draft.fieldId === "why")?.value).toBe("");
    expect(session.drafts.find((draft) => draft.fieldId === "why")?.needsYourInput).toBe(true);

    session = editDraft(session, "why", "I care about the climate work described on the page.");
    session = acceptDraft(session, "why");
    expect(session.drafts.find((draft) => draft.fieldId === "why")?.decision).toBe("accepted");
  });

  it("accept all reviewed skips refused and unfinished drafts", () => {
    let session = createFillSession(fields);
    session = applyServerDrafts(session, [
      {
        fieldId: "name",
        value: "Sandra Mensah",
        sources: [{ kind: "profile", quote: "Sandra Mensah" }],
        needsYourInput: false,
      },
      {
        fieldId: "why",
        value: "",
        sources: [],
        needsYourInput: true,
      },
    ]);
    session = acceptAllReviewed(session);
    expect(session.drafts.find((draft) => draft.fieldId === "name")?.decision).toBe("accepted");
    expect(session.drafts.find((draft) => draft.fieldId === "why")?.decision).toBe("pending");
    session = rejectDraft(session, "name");
    expect(session.drafts.find((draft) => draft.fieldId === "name")?.decision).toBe("rejected");
  });
});
