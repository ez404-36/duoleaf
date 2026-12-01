import type { MountPoint } from "@/services/fs";

/**
 * Находятся ли оба пути на одном диске (точке монтирования).
 *
 * Диск пути — самая длинная точка монтирования из `disks`, являющаяся
 * префиксом пути; пути вне известных корней считаются на корне `/`.
 * Пути, попадающие на один корень, — один диск.
 */
export function sameDisk(aPath: string, bPath: string, disks: readonly MountPoint[]): boolean {
  const diskOf = (path: string): string => {
    let best = "/";
    for (const disk of disks) {
      if (!disk.mounted || disk.path === "") {
        continue;
      }
      const root = disk.path === "/" ? "/" : disk.path.replace(/\/+$/, "") + "/";
      const inside = path === disk.path.replace(/\/+$/, "") || path.startsWith(root);
      if (inside && root.length > best.length) {
        best = root;
      }
    }
    return best;
  };
  return diskOf(aPath) === diskOf(bPath);
}
