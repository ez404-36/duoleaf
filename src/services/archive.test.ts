import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import type { PanelSource } from "@/types/panel";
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
    });
  });
});
