import { describe, expect, it } from "vitest";
import { sameDisk } from "./sameDisk";
import type { MountPoint } from "@/services/fs";

const disks: MountPoint[] = [
  { name: "/", path: "/", mounted: true, device: null },
  { name: "Data", path: "/mnt/data", mounted: true, device: null },
];

describe("sameDisk", () => {
  it("пути на одном корне — один диск", () => {
    expect(sameDisk("/home/egor/a.txt", "/home/egor/b", disks)).toBe(true);
  });

  it("разные точки монтирования — разные диски", () => {
    expect(sameDisk("/home/egor/a.txt", "/mnt/data/b", disks)).toBe(false);
  });

  it("граница префикса не даёт ложного совпадения (/mnt/data2 ≠ /mnt/data)", () => {
    expect(sameDisk("/mnt/data2/x", "/mnt/data/y", disks)).toBe(false);
  });

  it("путь равен корню диска", () => {
    expect(sameDisk("/mnt/data", "/mnt/data/file", disks)).toBe(true);
  });

  it("несмонтированный диск пропускается (path пустой)", () => {
    const withUnmounted: MountPoint[] = [
      ...disks,
      { name: "SD", path: "", mounted: false, device: null },
    ];
    expect(sameDisk("/home/a", "/home/b", withUnmounted)).toBe(true);
  });
});
