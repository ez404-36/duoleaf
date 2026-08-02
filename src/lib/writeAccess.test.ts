import { describe, expect, it } from "vitest";
import { canModifyEntries, canModifyEntry } from "./writeAccess";
import type { DirWriteCheck } from "@/services/fs";
import type { FileEntry } from "@/types/sftp";

const entryOf = (name: string, uid: number | null): FileEntry => ({
  name,
  kind: "file",
  size: 1,
  uid,
  gid: null,
  permissions: null,
  atime: null,
  mtime: null,
  birthtime: null,
});

const checkOf = (over: Partial<DirWriteCheck> = {}): DirWriteCheck => ({
  writable: true,
  sticky: false,
  dirUid: 1000,
  currentUid: 1000,
  isRoot: false,
  ...over,
});

const own = entryOf("own.txt", 1000);
const foreign = entryOf("foreign.txt", 2000);

describe("canModifyEntry", () => {
  it("check === null (неизвестно) — permissive", () => {
    expect(canModifyEntry(null, foreign)).toBe(true);
  });

  it("директория без write-права — запрещено", () => {
    expect(canModifyEntry(checkOf({ writable: false }), own)).toBe(false);
  });

  it("не-sticky директория с write-правом — разрешено даже для чужого файла", () => {
    // Классический случай: в обычном каталоге write-бит даёт право удалять
    // любые записи, независимо от их владельца.
    expect(canModifyEntry(checkOf({ sticky: false }), foreign)).toBe(true);
  });

  it("sticky: владелец директории может трогать чужой файл", () => {
    const check = checkOf({ sticky: true, dirUid: 1000, currentUid: 1000 });
    expect(canModifyEntry(check, foreign)).toBe(true);
  });

  it("sticky: владелец файла может трогать свой файл в чужой директории", () => {
    const check = checkOf({ sticky: true, dirUid: 0, currentUid: 1000 });
    expect(canModifyEntry(check, own)).toBe(true);
  });

  it("sticky: ни владелец директории, ни владелец файла — запрещено", () => {
    const check = checkOf({ sticky: true, dirUid: 0, currentUid: 1000 });
    expect(canModifyEntry(check, foreign)).toBe(false);
  });

  it("sticky + root — разрешено (root обходит ограничение)", () => {
    const check = checkOf({ sticky: true, dirUid: 0, currentUid: 0, isRoot: true });
    expect(canModifyEntry(check, foreign)).toBe(true);
  });

  it("root, но директория недоступна на запись — всё равно запрещено", () => {
    // `writable` уже вычислен ядром через access(2): под root он был бы true.
    // Если backend всё же сказал false — доверяем ему, а не флагу isRoot.
    const check = checkOf({ writable: false, isRoot: true, sticky: true });
    expect(canModifyEntry(check, foreign)).toBe(false);
  });

  it("sticky, но currentUid неизвестен (Windows/remote) — permissive", () => {
    const check = checkOf({ sticky: true, dirUid: null, currentUid: null });
    expect(canModifyEntry(check, foreign)).toBe(true);
  });

  it("sticky, чужая директория, uid записи неизвестен — permissive", () => {
    const check = checkOf({ sticky: true, dirUid: 0, currentUid: 1000 });
    expect(canModifyEntry(check, entryOf("unknown", null))).toBe(true);
  });

  it("sticky, dirUid неизвестен, но uid записи совпадает с текущим — разрешено", () => {
    const check = checkOf({ sticky: true, dirUid: null, currentUid: 1000 });
    expect(canModifyEntry(check, own)).toBe(true);
  });

  it("sticky, dirUid неизвестен, uid записи чужой — запрещено", () => {
    const check = checkOf({ sticky: true, dirUid: null, currentUid: 1000 });
    expect(canModifyEntry(check, foreign)).toBe(false);
  });

  it("uid == 0 у записи не путается с null (root-владелец файла)", () => {
    const rootFile = entryOf("rootfile", 0);
    const check = checkOf({ sticky: true, dirUid: 1000, currentUid: 0, isRoot: false });
    // currentUid=0, но isRoot=false (гипотетически) — совпадение по uid файла.
    expect(canModifyEntry(check, rootFile)).toBe(true);
    // А чужой файл в той же ситуации — запрещён.
    expect(canModifyEntry(check, foreign)).toBe(false);
  });

  it("permissive-результат (remote/Windows) ничего не блокирует", () => {
    const permissive: DirWriteCheck = {
      writable: true,
      sticky: false,
      dirUid: null,
      currentUid: null,
      isRoot: false,
    };
    expect(canModifyEntry(permissive, foreign)).toBe(true);
  });
});

describe("canModifyEntries", () => {
  it("пустой набор — false (нет целей)", () => {
    expect(canModifyEntries(checkOf(), [])).toBe(false);
    expect(canModifyEntries(null, [])).toBe(false);
  });

  it("все цели доступны — true", () => {
    expect(canModifyEntries(checkOf(), [own, foreign])).toBe(true);
  });

  it("хотя бы одна недоступная цель делает весь набор недоступным", () => {
    const check = checkOf({ sticky: true, dirUid: 0, currentUid: 1000 });
    expect(canModifyEntries(check, [own])).toBe(true);
    expect(canModifyEntries(check, [own, foreign])).toBe(false);
    // Порядок не влияет.
    expect(canModifyEntries(check, [foreign, own])).toBe(false);
  });

  it("недоступная директория делает недоступным любой набор", () => {
    const check = checkOf({ writable: false });
    expect(canModifyEntries(check, [own])).toBe(false);
    expect(canModifyEntries(check, [own, foreign])).toBe(false);
  });

  it("check === null — permissive для непустого набора", () => {
    expect(canModifyEntries(null, [own, foreign])).toBe(true);
  });
});
