/**
 * Чистые утилиты преобразования mode-битов ↔ rwx-матрица.
 * Синхронизируют числовой ввод и матрицу флажков в диалоге прав.
 */

/** Права одной триады: чтение/запись/исполнение. */
export interface RwxTriad {
  readonly read: boolean;
  readonly write: boolean;
  readonly execute: boolean;
}

/** Полная rwx-матрица: owner/group/other. */
export interface ModeMatrix {
  readonly owner: RwxTriad;
  readonly group: RwxTriad;
  readonly other: RwxTriad;
}

/** Триада ролей для итерации в UI. */
export type Role = "owner" | "group" | "other";
/** Тип права для итерации в UI. */
export type Perm = "read" | "write" | "execute";

export const ROLES: readonly Role[] = ["owner", "group", "other"];
export const PERMS: readonly Perm[] = ["read", "write", "execute"];

function triadFromBits(bits: number): RwxTriad {
  return {
    read: (bits & 0b100) !== 0,
    write: (bits & 0b010) !== 0,
    execute: (bits & 0b001) !== 0,
  };
}

function triadToBits(t: RwxTriad): number {
  return (t.read ? 0b100 : 0) | (t.write ? 0b010 : 0) | (t.execute ? 0b001 : 0);
}

/** Раскладывает mode (младшие 9 бит) в матрицу. */
export function modeToMatrix(mode: number): ModeMatrix {
  return {
    owner: triadFromBits((mode >> 6) & 0b111),
    group: triadFromBits((mode >> 3) & 0b111),
    other: triadFromBits(mode & 0b111),
  };
}

/** Собирает mode (9 бит) из матрицы. */
export function matrixToMode(m: ModeMatrix): number {
  return (triadToBits(m.owner) << 6) | (triadToBits(m.group) << 3) | triadToBits(m.other);
}

/** Переключает один бит матрицы, возвращая новую матрицу. */
export function toggleBit(m: ModeMatrix, role: Role, perm: Perm): ModeMatrix {
  const triad = m[role];
  const updated: RwxTriad = { ...triad, [perm]: !triad[perm] };
  return { ...m, [role]: updated };
}

/** Форматирует mode как строку `rwxr-xr-x`. */
export function formatModeRwx(mode: number): string {
  const bit = (v: boolean, ch: string): string => (v ? ch : "-");
  const t = (bits: number): string =>
    bit((bits & 0b100) !== 0, "r") + bit((bits & 0b010) !== 0, "w") + bit((bits & 0b001) !== 0, "x");
  return t((mode >> 6) & 0b111) + t((mode >> 3) & 0b111) + t(mode & 0b111);
}

/** Форматирует mode как 3-значное восьмеричное число (напр. "755"). */
export function formatModeOctal(mode: number): string {
  return (mode & 0o777).toString(8).padStart(3, "0");
}

/**
 * Парсит восьмеричную строку mode (напр. "755" или "0644"). Возвращает `null`
 * при некорректном вводе (не восьмеричные цифры или вне диапазона 0..0o777).
 */
export function parseModeOctal(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "" || !/^[0-7]{1,4}$/.test(trimmed)) {
    return null;
  }
  const value = parseInt(trimmed, 8);
  if (value > 0o777) {
    return null;
  }
  return value;
}
