import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import type { SshHost } from "@/types/sshHost";
import { FsError } from "@/types/fsError";
import {
  checkReachability,
  cancelConnect,
  connect,
  createHost,
  deleteHost,
  deletePassword,
  editHost,
  listHosts,
  newConnectOperationId,
  renameHost,
  setPassword,
} from "./sshInventory";

const invokeMock = vi.mocked(invoke);

const host: SshHost = {
  alias: "web",
  hostname: "10.0.0.1",
  user: "deploy",
  port: 2222,
  identityFile: null,
};

beforeEach(() => {
  invokeMock.mockReset();
});

describe("listHosts", () => {
  it("возвращает валидный список", async () => {
    invokeMock.mockResolvedValueOnce([host]);
    await expect(listHosts()).resolves.toEqual([host]);
    expect(invokeMock).toHaveBeenCalledWith("ssh_list_hosts");
  });

  it("бросает при не-массиве", async () => {
    invokeMock.mockResolvedValueOnce({ not: "array" });
    await expect(listHosts()).rejects.toThrow("неожиданного формата");
  });

  it("бросает при некорректном элементе", async () => {
    invokeMock.mockResolvedValueOnce([{ alias: 1 }]);
    await expect(listHosts()).rejects.toThrow("неожиданного формата");
  });
});

describe("mutating commands", () => {
  it("createHost передаёт alias и draft", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await createHost("web", { hostname: "10.0.0.1", port: 2222 });
    expect(invokeMock).toHaveBeenCalledWith("ssh_create_host", {
      alias: "web",
      draft: { hostname: "10.0.0.1", port: 2222 },
    });
  });

  it("editHost передаёт alias и draft", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await editHost("web", { user: "root" });
    expect(invokeMock).toHaveBeenCalledWith("ssh_edit_host", {
      alias: "web",
      draft: { user: "root" },
    });
  });

  it("deleteHost передаёт alias", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await deleteHost("web");
    expect(invokeMock).toHaveBeenCalledWith("ssh_delete_host", { alias: "web" });
  });

  it("renameHost передаёт oldAlias и newAlias", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await renameHost("web", "web2");
    expect(invokeMock).toHaveBeenCalledWith("ssh_rename_host", {
      oldAlias: "web",
      newAlias: "web2",
    });
  });

  it("пробрасывает ошибку backend", async () => {
    invokeMock.mockRejectedValueOnce(new Error("alias уже существует: web"));
    await expect(createHost("web", {})).rejects.toThrow("уже существует");
  });
});

describe("checkReachability", () => {
  it("возвращает reachable", async () => {
    invokeMock.mockResolvedValueOnce({ status: "reachable" });
    await expect(checkReachability("10.0.0.1", 22)).resolves.toEqual({ status: "reachable" });
    expect(invokeMock).toHaveBeenCalledWith("ssh_check_reachability", {
      host: "10.0.0.1",
      port: 22,
      timeoutMs: undefined,
    });
  });

  it("возвращает unreachable с reason", async () => {
    invokeMock.mockResolvedValueOnce({ status: "unreachable", reason: "timeout" });
    await expect(checkReachability("10.0.0.1", 22, 500)).resolves.toEqual({
      status: "unreachable",
      reason: "timeout",
    });
  });

  it("бросает при неизвестном формате", async () => {
    invokeMock.mockResolvedValueOnce({ status: "weird" });
    await expect(checkReachability("10.0.0.1", 22)).rejects.toThrow("неожиданного формата");
  });

  it("бросает при не-объекте", async () => {
    invokeMock.mockResolvedValueOnce("nope");
    await expect(checkReachability("10.0.0.1", 22)).rejects.toThrow("неожиданного формата");
  });

  it("бросает при unreachable без reason", async () => {
    invokeMock.mockResolvedValueOnce({ status: "unreachable" });
    await expect(checkReachability("10.0.0.1", 22)).rejects.toThrow("неожиданного формата");
  });
});

describe("connect", () => {
  it("успешное подключение — connected: true, без decision", async () => {
    invokeMock.mockResolvedValueOnce({
      connected: true,
      hostKeyDecision: null,
      needsPassword: false,
    });
    await expect(connect("web", true)).resolves.toEqual({
      connected: true,
      hostKeyDecision: null,
      needsPassword: false,
    });
    expect(invokeMock).toHaveBeenCalledWith("ssh_connect", {
      alias: "web",
      trustUnknown: true,
      userOverride: null,
      connectId: null,
    });
  });

  it("передаёт connectId попытки для реестра отмены", async () => {
    invokeMock.mockResolvedValueOnce({
      connected: true,
      hostKeyDecision: null,
      needsPassword: false,
    });
    await connect("web", false, undefined, "connect-1");
    expect(invokeMock).toHaveBeenCalledWith("ssh_connect", {
      alias: "web",
      trustUnknown: false,
      userOverride: null,
      connectId: "connect-1",
    });
  });

  it("cancelConnect вызывает ssh_connect_cancel и возвращает boolean", async () => {
    invokeMock.mockResolvedValueOnce(true);
    await expect(cancelConnect("connect-1")).resolves.toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("ssh_connect_cancel", { connectId: "connect-1" });

    invokeMock.mockResolvedValueOnce(false);
    await expect(cancelConnect("connect-2")).resolves.toBe(false);
  });

  it("newConnectOperationId генерирует уникальные id", () => {
    const a = newConnectOperationId();
    const b = newConnectOperationId();
    expect(a).toMatch(/^connect-\d+-\d+$/);
    expect(a).not.toBe(b);
  });

  it("host-key требует подтверждения — connected: false, decision unknown", async () => {
    invokeMock.mockResolvedValueOnce({
      connected: false,
      hostKeyDecision: { decision: "unknown", fingerprint: "SHA256:abc" },
      needsPassword: false,
    });
    const result = await connect("web", false);
    expect(result.connected).toBe(false);
    expect(result.hostKeyDecision).toEqual({ decision: "unknown", fingerprint: "SHA256:abc" });
    expect(result.needsPassword).toBe(false);
  });

  it("host-key изменился — decision changed", async () => {
    invokeMock.mockResolvedValueOnce({
      connected: false,
      hostKeyDecision: {
        decision: "changed",
        fingerprint: "SHA256:def",
        knownKeyType: "ssh-ed25519",
      },
      needsPassword: false,
    });
    const result = await connect("web", false);
    expect(result.hostKeyDecision).toEqual({
      decision: "changed",
      fingerprint: "SHA256:def",
      knownKeyType: "ssh-ed25519",
    });
  });

  it("аутентификация не удалась — connected: false, needsPassword: true", async () => {
    invokeMock.mockResolvedValueOnce({
      connected: false,
      hostKeyDecision: null,
      needsPassword: true,
    });
    const result = await connect("web", true);
    expect(result.connected).toBe(false);
    expect(result.hostKeyDecision).toBeNull();
    expect(result.needsPassword).toBe(true);
  });

  it("бросает при некорректном формате результата", async () => {
    invokeMock.mockResolvedValueOnce({ connected: "yes" });
    await expect(connect("web", true)).rejects.toThrow("неожиданного формата");
  });

  it("бросает при отсутствии needsPassword", async () => {
    invokeMock.mockResolvedValueOnce({ connected: true, hostKeyDecision: null });
    await expect(connect("web", true)).rejects.toThrow("неожиданного формата");
  });

  it("бросает при некорректном hostKeyDecision", async () => {
    invokeMock.mockResolvedValueOnce({
      connected: false,
      hostKeyDecision: { decision: "weird" },
      needsPassword: false,
    });
    await expect(connect("web", false)).rejects.toThrow("неожиданного формата");
  });

  it("пробрасывает ошибку backend (напр. хост не найден)", async () => {
    invokeMock.mockRejectedValueOnce(new Error("хост не найден в инвентаре: ghost"));
    await expect(connect("ghost", true)).rejects.toThrow("не найден");
  });

  // Структурная ошибка домена доезжает с кодом и alias — UI переводит её сам,
  // а не показывает технический текст backend-а.
  it("структурный реджект connect сохраняет код и alias", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "sshHostNotFound",
      params: { alias: "ghost" },
      message: "хост не найден в инвентаре: ghost",
    });

    const error = (await connect("ghost", true).catch((e: unknown) => e)) as FsError;

    expect(error).toBeInstanceOf(FsError);
    expect(error.code).toBe("sshHostNotFound");
    expect(error.params).toEqual({ alias: "ghost" });
  });

  it("структурный реджект connect по host-key несёт отпечаток", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "sshHostKeyChanged",
      params: { fingerprint: "SHA256:new", knownKeyType: "ssh-ed25519" },
      message: "host-key изменился: новый отпечаток SHA256:new",
    });

    const error = (await connect("web", false).catch((e: unknown) => e)) as FsError;

    expect(error.code).toBe("sshHostKeyChanged");
    expect(error.params.fingerprint).toBe("SHA256:new");
    expect(error.params.knownKeyType).toBe("ssh-ed25519");
  });
});

describe("структурные ошибки команд инвентаря", () => {
  it("createHost с занятым alias отдаёт код sshAliasExists", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "sshAliasExists",
      params: { alias: "web" },
      message: "alias уже существует: web",
    });

    const error = (await createHost("web", {}).catch((e: unknown) => e)) as FsError;

    expect(error.code).toBe("sshAliasExists");
    expect(error.params).toEqual({ alias: "web" });
    // Технические детали не теряются — они нужны для диагностики.
    expect(error.message).toContain("web");
  });

  it("renameHost с некорректным alias отдаёт код sshInvalidAlias", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "sshInvalidAlias",
      params: { alias: "a b" },
      message: 'некорректный alias: "a b"',
    });

    const error = (await renameHost("web", "a b").catch((e: unknown) => e)) as FsError;

    expect(error.code).toBe("sshInvalidAlias");
    expect(error.params).toEqual({ alias: "a b" });
  });

  it("deleteHost с отсутствующим alias отдаёт код sshAliasNotFound", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "sshAliasNotFound",
      params: { alias: "ghost" },
      message: "alias не найден: ghost",
    });

    const error = (await deleteHost("ghost").catch((e: unknown) => e)) as FsError;

    expect(error.code).toBe("sshAliasNotFound");
  });

  // Ошибки ввода-вывода над `~/.ssh/config` переиспользуют коды ФС, а не
  // заводят SSH-дубликаты с тем же смыслом.
  it("сбой чтения конфигурации отдаёт код ФС", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "permissionDenied",
      params: {},
      message: "ошибка ввода-вывода: Отказано в доступе (os error 13)",
    });

    const error = (await listHosts().catch((e: unknown) => e)) as FsError;

    expect(error.code).toBe("permissionDenied");
  });
});

describe("setPassword", () => {
  it("передаёт alias и password", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await setPassword("web", "s3cret");
    expect(invokeMock).toHaveBeenCalledWith("ssh_set_password", {
      alias: "web",
      password: "s3cret",
    });
  });

  it("пробрасывает ошибку backend (напр. keychain недоступен)", async () => {
    invokeMock.mockRejectedValueOnce(new Error("ошибка keychain: dbus down"));
    await expect(setPassword("web", "s3cret")).rejects.toThrow("keychain");
  });
});

describe("deletePassword", () => {
  it("передаёт alias", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await deletePassword("web");
    expect(invokeMock).toHaveBeenCalledWith("ssh_delete_password", { alias: "web" });
  });
});
