import { describe, expect, it } from "vitest";
import type { HostKeyDecision } from "./hostKey";
import { isKeyChanged, needsConfirmation } from "./hostKey";

const trusted: HostKeyDecision = { decision: "trusted" };
const unknown: HostKeyDecision = { decision: "unknown", fingerprint: "SHA256:x" };
const changed: HostKeyDecision = {
  decision: "changed",
  fingerprint: "SHA256:y",
  knownKeyType: "ssh-ed25519",
};

describe("needsConfirmation", () => {
  it("false для trusted", () => {
    expect(needsConfirmation(trusted)).toBe(false);
  });

  it("true для unknown", () => {
    expect(needsConfirmation(unknown)).toBe(true);
  });

  it("true для changed", () => {
    expect(needsConfirmation(changed)).toBe(true);
  });
});

describe("isKeyChanged", () => {
  it("true только для changed", () => {
    expect(isKeyChanged(changed)).toBe(true);
    expect(isKeyChanged(unknown)).toBe(false);
    expect(isKeyChanged(trusted)).toBe(false);
  });
});
