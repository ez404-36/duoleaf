import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { FsError } from "@/types/fsError";
import { invokeCommand } from "./command";

const invokeMock = vi.mocked(invoke);

beforeEach(() => {
  invokeMock.mockReset();
});

describe("invokeCommand", () => {
  it("возвращает результат команды без изменений", async () => {
    invokeMock.mockResolvedValueOnce({ ok: true });
    await expect(invokeCommand("any_cmd", { a: 1 })).resolves.toEqual({ ok: true });
    expect(invokeMock).toHaveBeenCalledWith("any_cmd", { a: 1 });
  });

  // Обёртка обязана сохранять наблюдаемую форму вызова: `invoke(cmd,
  // undefined)` эквивалентен по смыслу, но ломает ассерты вызывающих.
  it("команду без аргументов вызывает одним параметром", async () => {
    invokeMock.mockResolvedValueOnce([]);
    await invokeCommand("fs_local_disks");
    expect(invokeMock).toHaveBeenCalledWith("fs_local_disks");
  });

  it("структурный реджект нормализуется в FsError с кодом и params", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "sshAliasExists",
      params: { alias: "web" },
      message: "alias уже существует: web",
    });

    const error = await invokeCommand("ssh_create_host", { alias: "web" }).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(FsError);
    const fsError = error as FsError;
    expect(fsError.code).toBe("sshAliasExists");
    expect(fsError.params).toEqual({ alias: "web" });
    expect(fsError.message).toBe("alias уже существует: web");
  });

  // Ключевая регрессия: без нормализации `String(e)` дал бы "[object Object]"
  // у всех существующих обработчиков `e instanceof Error ? e.message : ...`.
  it("реджект остаётся Error с рабочим message (совместимость)", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "permissionDenied",
      params: {},
      message: "os error 13",
    });

    const error = await invokeCommand("fs_local_list", { path: "/" }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect(error instanceof Error ? error.message : String(error)).toBe("os error 13");
  });

  it("payload прежнего формата (без params) нормализуется с пустой картой", async () => {
    invokeMock.mockRejectedValueOnce({ code: "notFound", message: "os error 2" });

    const error = (await invokeCommand("fs_local_list").catch((e: unknown) => e)) as FsError;

    expect(error.code).toBe("notFound");
    expect(error.params).toEqual({});
  });

  it("строковый реджект получает код other и сохраняет текст", async () => {
    invokeMock.mockRejectedValueOnce("нет активной сессии для web");

    const error = (await invokeCommand("fs_remote_list").catch((e: unknown) => e)) as FsError;

    expect(error.code).toBe("other");
    expect(error.message).toBe("нет активной сессии для web");
  });

  it("реджект неожиданной формы не теряет диагностику", async () => {
    invokeMock.mockRejectedValueOnce({ weird: true });

    const error = (await invokeCommand("any_cmd").catch((e: unknown) => e)) as FsError;

    expect(error.code).toBe("other");
    expect(error.message).toBe("[object Object]");
  });
});
