import { describe, expect, it } from "vitest";
import type { SshHost } from "./sshHost";
import { DEFAULT_SSH_PORT, isReachable, isSshHost } from "./sshHost";

const validHost: SshHost = {
  alias: "web",
  hostname: "10.0.0.1",
  user: "deploy",
  port: 22,
  identityFile: null,
};

describe("DEFAULT_SSH_PORT", () => {
  it("равен 22", () => {
    expect(DEFAULT_SSH_PORT).toBe(22);
  });
});

describe("isReachable", () => {
  it("true для reachable", () => {
    expect(isReachable({ status: "reachable" })).toBe(true);
  });

  it("false для unreachable", () => {
    expect(isReachable({ status: "unreachable", reason: "timeout" })).toBe(false);
  });
});

describe("isSshHost", () => {
  it("принимает корректный хост", () => {
    expect(isSshHost(validHost)).toBe(true);
  });

  it("принимает хост с null user и identityFile", () => {
    expect(isSshHost({ ...validHost, user: null, identityFile: null })).toBe(true);
  });

  it("отклоняет не-объект", () => {
    expect(isSshHost(null)).toBe(false);
    expect(isSshHost(42)).toBe(false);
    expect(isSshHost("web")).toBe(false);
    expect(isSshHost(undefined)).toBe(false);
  });

  it("отклоняет при отсутствии alias", () => {
    const { alias: _alias, ...rest } = validHost;
    expect(isSshHost(rest)).toBe(false);
  });

  it("отклоняет при неверном типе port", () => {
    expect(isSshHost({ ...validHost, port: "22" })).toBe(false);
  });

  it("отклоняет при неверном типе user", () => {
    expect(isSshHost({ ...validHost, user: 123 })).toBe(false);
  });

  it("отклоняет при неверном типе identityFile", () => {
    expect(isSshHost({ ...validHost, identityFile: 5 })).toBe(false);
  });

  it("отклоняет при неверном типе hostname", () => {
    expect(isSshHost({ ...validHost, hostname: null })).toBe(false);
  });
});
