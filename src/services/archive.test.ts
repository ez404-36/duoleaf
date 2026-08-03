import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import type { PanelSource } from "@/types/panel";
import { FsError } from "@/types/fsError";
import {
  ARCHIVE_EXTENSIONS,
  createArchive,
  extractArchive,
  isSupportedArchiveName,
} from "./archive";

const invokeMock = vi.mocked(invoke);
const local: PanelSource = { kind: "local" };
const remote: PanelSource = { kind: "remote", alias: "web" };

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue(undefined);
});

describe("isSupportedArchiveName", () => {
  it("принимает известные форматы (регистронезависимо)", () => {
    expect(isSupportedArchiveName("a.zip")).toBe(true);
    expect(isSupportedArchiveName("a.TAR")).toBe(true);
    expect(isSupportedArchiveName("a.tar.gz")).toBe(true);
    expect(isSupportedArchiveName("a.TGZ")).toBe(true);
  });

  it("отклоняет неизвестные форматы", () => {
    expect(isSupportedArchiveName("a.rar")).toBe(false);
    expect(isSupportedArchiveName("noext")).toBe(false);
  });

  it("экспортирует список расширений", () => {
    expect(ARCHIVE_EXTENSIONS).toContain(".zip");
    expect(ARCHIVE_EXTENSIONS).toContain(".tar.gz");
  });
});

describe("createArchive", () => {
  it("local вызывает archive_create_local", async () => {
    const sources = [{ name: "d", path: "/home/d" }];
    await createArchive(local, "/home/a.zip", sources);
    expect(invokeMock).toHaveBeenCalledWith("archive_create_local", {
      dest: "/home/a.zip",
      sources,
    });
  });

  it("remote вызывает archive_create_remote с alias", async () => {
    const sources = [{ name: "d", path: "/srv/d" }];
    await createArchive(remote, "/srv/a.tar.gz", sources);
    expect(invokeMock).toHaveBeenCalledWith("archive_create_remote", {
      alias: "web",
      dest: "/srv/a.tar.gz",
      sources,
      user: null,
    });
  });
});

describe("extractArchive", () => {
  it("local вызывает archive_extract_local", async () => {
    await extractArchive(local, "/home/a.zip", "/home/out");
    expect(invokeMock).toHaveBeenCalledWith("archive_extract_local", {
      src: "/home/a.zip",
      destDir: "/home/out",
    });
  });

  it("remote вызывает archive_extract_remote с alias", async () => {
    await extractArchive(remote, "/srv/a.zip", "/srv/out");
    expect(invokeMock).toHaveBeenCalledWith("archive_extract_remote", {
      alias: "web",
      src: "/srv/a.zip",
      destDir: "/srv/out",
      user: null,
    });
  });
});

describe("структурные ошибки архивации", () => {
  it("неизвестный формат отдаёт код archiveUnknownFormat с именем", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "archiveUnknownFormat",
      params: { name: "bad.rar" },
      message: "нераспознанный формат архива: bad.rar",
    });

    const error = (await createArchive(local, "/home/bad.rar", []).catch(
      (e: unknown) => e,
    )) as FsError;

    expect(error).toBeInstanceOf(FsError);
    expect(error.code).toBe("archiveUnknownFormat");
    expect(error.params).toEqual({ name: "bad.rar" });
  });

  it("Zip-Slip отдаёт код archiveUnsafeEntry с путём атаки", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "archiveUnsafeEntry",
      params: { path: "../../etc/passwd" },
      message: "небезопасный путь в архиве: ../../etc/passwd",
    });

    const error = (await extractArchive(local, "/home/evil.zip", "/home/out").catch(
      (e: unknown) => e,
    )) as FsError;

    expect(error.code).toBe("archiveUnsafeEntry");
    expect(error.params.path).toBe("../../etc/passwd");
    // Путь атаки остаётся и в техническом тексте — он важен для разбора.
    expect(error.message).toContain("../../etc/passwd");
  });

  it("отсутствующий источник отдаёт код archiveSourceMissing", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "archiveSourceMissing",
      params: { path: "/srv/gone" },
      message: "источник не найден: /srv/gone",
    });

    const error = (await createArchive(remote, "/srv/a.zip", [
      { name: "gone", path: "/srv/gone" },
    ]).catch((e: unknown) => e)) as FsError;

    expect(error.code).toBe("archiveSourceMissing");
  });

  // Файловые сбои архивации переиспользуют коды ФС, а не дублируют их.
  it("сбой ввода-вывода отдаёт код ФС", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "permissionDenied",
      params: {},
      message: "ошибка ввода-вывода: Отказано в доступе (os error 13)",
    });

    const error = (await extractArchive(local, "/home/a.zip", "/root").catch(
      (e: unknown) => e,
    )) as FsError;

    expect(error.code).toBe("permissionDenied");
  });

  // Обёртка чужой библиотеки: переводить нечего, показывается её текст.
  it("ошибка zip-библиотеки остаётся кодом other с техническим текстом", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "other",
      params: {},
      message: "ошибка zip: invalid Zip archive",
    });

    const error = (await extractArchive(local, "/home/broken.zip", "/home/out").catch(
      (e: unknown) => e,
    )) as FsError;

    expect(error.code).toBe("other");
    expect(error.message).toContain("invalid Zip archive");
  });
});
