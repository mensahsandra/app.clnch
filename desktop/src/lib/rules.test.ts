import { describe, expect, it } from "vitest";
import { classifyClipboard, classifyImage, classifyScreenCapture, detectSecrets } from "./rules";

describe("classifyClipboard", () => {
  it("matches URLs and suggests a link reason", () => {
    const result = classifyClipboard("https://clnch.tech/docs");
    expect(result.matched).toBe(true);
    expect(result.kind).toBe("url");
    expect(result.tags).toContain("link");
    expect(result.suggestedReason.length).toBeGreaterThan(0);
    expect(result.isSecret).toBe(false);
  });

  it("detects job and career URLs as opportunities", () => {
    const result = classifyClipboard("https://boards.greenhouse.io/acme/jobs/123");
    expect(result.tags).toContain("opportunity");
    expect(result.kind).toBe("opportunity");
  });

  it("matches scholarship and grant keywords", () => {
    const result = classifyClipboard("Fulbright scholarship application opens in March");
    expect(result.matched).toBe(true);
    expect(result.tags).toContain("opportunity");
    expect(result.suggestedReason).toMatch(/opportunity/i);
  });

  it("matches deadline language", () => {
    const result = classifyClipboard("The deadline is March 12");
    expect(result.matched).toBe(true);
    expect(result.tags).toContain("deadline");
  });

  it("matches task-like notes", () => {
    const result = classifyClipboard("todo: email the admissions office");
    expect(result.matched).toBe(true);
    expect(result.tags).toContain("task");
  });

  it("matches email addresses", () => {
    const result = classifyClipboard("Contact sandra@example.com for the form");
    expect(result.matched).toBe(true);
    expect(result.tags).toContain("email");
  });

  it("matches code snippets", () => {
    const result = classifyClipboard("function capture() {\n  return true;\n}");
    expect(result.matched).toBe(true);
    expect(result.tags).toContain("code");
  });

  it("does not interrupt on unmatched prose", () => {
    const result = classifyClipboard("The weather is mild this afternoon.");
    expect(result.matched).toBe(false);
    expect(result.kind).toBe("none");
  });

  it("flags API keys and does not treat them as ordinary captures", () => {
    const result = classifyClipboard("sk-abcdefghijklmnopqrstuvwxyz1234");
    expect(result.isSecret).toBe(true);
    expect(result.kind).toBe("secret");
  });

  it("flags GitHub tokens", () => {
    expect(detectSecrets("ghp_abcdefghijklmnopqrstuvwxyz1234")).toContain("github token");
  });

  it("flags JWTs", () => {
    const jwt =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123signature";
    expect(detectSecrets(jwt)).toContain("jwt");
  });

  it("flags standalone OTP-like codes", () => {
    expect(detectSecrets("482913")).toContain("otp-like code");
    expect(classifyClipboard("482913").isSecret).toBe(true);
  });

  it("does not treat a year inside a sentence as an OTP", () => {
    expect(detectSecrets("The deadline is 2026")).not.toContain("otp-like code");
  });

  it("flags private keys", () => {
    const pem = "-----BEGIN RSA PRIVATE KEY-----\nMIIEow...\n-----END RSA PRIVATE KEY-----";
    expect(detectSecrets(pem)).toContain("private key");
  });

  it("flags password assignments", () => {
    expect(detectSecrets("password: hunter2-not-real")).toContain("password assignment");
  });

  it("flags long high-entropy strings", () => {
    expect(detectSecrets("aB3$kL9mN2pQ7rS1tU5vW8xY0zC4dE6f")).toContain("high-entropy secret");
  });
});

describe("classifyScreenCapture", () => {
  it("does not treat a Password field label as a copied secret", () => {
    const result = classifyScreenCapture(
      "Acme Climate Fellowship\nFull name:\nPassword:\nCard number:\nWhy this role?",
    );
    expect(result.isSecret).toBe(false);
    expect(result.tags).toContain("screen");
  });
});

describe("classifyImage", () => {
  it("suggests a screenshot reason without inventing image contents", () => {
    const result = classifyImage();
    expect(result.kind).toBe("image");
    expect(result.suggestedReason).toMatch(/screenshot/i);
    expect(result.tags).toContain("screenshot");
  });
});
