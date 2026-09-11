import { describe, expect, it } from "vitest";
import type { MountPoint } from "@/services/fs";
import { diskIdForPath, findDiskForPath, isPrefixPath, tabGroupKey } from "./diskRoot";

const disks: MountPoint[] = [
  { name: "/", path: "/", mounted: true, device: "/dev/sda1" },
  { name: "/media/user/USB", path: "/media/user/USB", mounted: true, device: "/dev/sdb1" },
  { name: "Games", path: "", mounted: false, device: "/dev/sdc1" },
];

describe("isPrefixPath", () => {
  it("совпадающий путь — префикс самого себя", () => {
    expect(isPrefixPath("/mnt/data", "/mnt/data")).toBe(true);
  });

  it("корень — префикс любого абсолютного пути", () => {
    expect(isPrefixPath("/", "/home/user")).toBe(true);
  });

  it("не считает /mnt префиксом /mnt2 (граница компонента пути)", () => {
    expect(isPrefixPath("/mnt", "/mnt2")).toBe(false);
  });

  it("настоящий вложенный путь — совпадение", () => {
    expect(isPrefixPath("/mnt", "/mnt/data")).toBe(true);
  });

  // Регрессия: реализация ранее считала разделителем только `/`, из-за чего
  // Windows-диск (`C:\`) никогда не совпадал ни с одним Windows-путём —
  // `diskIdForPath`/`findDiskForPath` не находили диск-владелец, и группировка
  // вкладок «хост + диск» деградировала бы для ЛЮБОГО Windows-пути.
  it("Windows drive-root — префикс любого пути на этом диске", () => {
    expect(isPrefixPath("C:\\", "C:\\Users\\egor")).toBe(true);
  });

  it("Windows: не считает C: префиксом C:2 (граница компонента пути, drive-letter случай)", () => {
    expect(isPrefixPath("C:\\Data", "C:\\Data2")).toBe(false);
  });

  it("Windows: вложенный путь на другом диске не совпадает", () => {
    expect(isPrefixPath("C:\\", "D:\\Data")).toBe(false);
  });
});

describe("findDiskForPath", () => {
  it("выбирает самый длинный совпадающий префикс", () => {
    const disk = findDiskForPath(disks, "/media/user/USB/photos");
    expect(disk?.path).toBe("/media/user/USB");
  });

  it("падает на корень, если нет более специфичного совпадения", () => {
    const disk = findDiskForPath(disks, "/home/user");
    expect(disk?.path).toBe("/");
  });

  it("не учитывает несмонтированные диски (path пуст)", () => {
    const disk = findDiskForPath(disks, "/home/user");
    expect(disk?.name).not.toBe("Games");
  });

  it("null для пустого списка дисков", () => {
    expect(findDiskForPath([], "/home")).toBeNull();
  });
});

describe("diskIdForPath", () => {
  it("использует device, когда он известен", () => {
    expect(diskIdForPath(disks, "/media/user/USB/photos")).toBe("/dev/sdb1");
  });

  it("падает на path диска, если device отсутствует (Windows)", () => {
    const winDisks: MountPoint[] = [{ name: "C:", path: "C:\\", mounted: true, device: null }];
    expect(diskIdForPath(winDisks, "C:\\Users")).toBe("C:\\");
  });

  it("пустая строка, если диск не определён", () => {
    expect(diskIdForPath([], "/home")).toBe("");
  });
});

describe("tabGroupKey", () => {
  it("remote группируется только по alias, независимо от пути", () => {
    const remote = { kind: "remote" as const, alias: "web" };
    expect(tabGroupKey(remote, "/srv/a", disks)).toBe(tabGroupKey(remote, "/srv/b", disks));
    expect(tabGroupKey(remote, "/srv", disks)).toBe("remote:web");
  });

  it("local на разных дисках даёт разные ключи", () => {
    const local = { kind: "local" as const };
    const rootKey = tabGroupKey(local, "/home/user", disks);
    const usbKey = tabGroupKey(local, "/media/user/USB/photos", disks);
    expect(rootKey).not.toBe(usbKey);
  });

  it("local на одном диске (разные пути) даёт одинаковый ключ", () => {
    const local = { kind: "local" as const };
    expect(tabGroupKey(local, "/home/a", disks)).toBe(tabGroupKey(local, "/home/b", disks));
  });

  it("remote и local с одинаковым путём — разные ключи", () => {
    const local = { kind: "local" as const };
    const remote = { kind: "remote" as const, alias: "web" };
    expect(tabGroupKey(local, "/home", disks)).not.toBe(tabGroupKey(remote, "/home", disks));
  });

  // Регрессия: device-источник проваливался в local-ветку, и вкладка устройства
  // на "/" получала ключ local-диска "/" — смешивалась с local-вкладками
  // корневого диска в одном списке вкладок.
  it("device даёт собственный ключ и не смешивается с local на том же пути", () => {
    const device = { kind: "device" as const };
    const local = { kind: "local" as const };
    expect(tabGroupKey(device, "/", disks)).toBe("device");
    expect(tabGroupKey(device, "/DCIM", disks)).toBe(tabGroupKey(device, "/", disks));
    expect(tabGroupKey(device, "/", disks)).not.toBe(tabGroupKey(local, "/", disks));
  });
});
