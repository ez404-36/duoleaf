import { describe, expect, it } from "vitest";
import {
  formatModeOctal,
  formatModeRwx,
  matrixToMode,
  modeToMatrix,
  parseModeOctal,
  toggleBit,
} from "./mode";

describe("modeToMatrix / matrixToMode", () => {
  it("round-trip для известных значений", () => {
    for (const mode of [0o000, 0o644, 0o755, 0o777, 0o750, 0o600]) {
      expect(matrixToMode(modeToMatrix(mode))).toBe(mode);
    }
  });

  it("раскладывает 0o644 корректно", () => {
    const m = modeToMatrix(0o644);
    expect(m.owner).toEqual({ read: true, write: true, execute: false });
    expect(m.group).toEqual({ read: true, write: false, execute: false });
    expect(m.other).toEqual({ read: true, write: false, execute: false });
  });
});

describe("toggleBit", () => {
  it("переключает бит и не мутирует исходную матрицу", () => {
    const m = modeToMatrix(0o644);
    const next = toggleBit(m, "group", "write");
    expect(next.group.write).toBe(true);
    expect(m.group.write).toBe(false); // исходная не изменилась
    expect(matrixToMode(next)).toBe(0o664);
  });

  it("двойное переключение возвращает исходное", () => {
    const m = modeToMatrix(0o755);
    const once = toggleBit(m, "other", "write");
    const twice = toggleBit(once, "other", "write");
    expect(matrixToMode(twice)).toBe(0o755);
  });
});

describe("formatModeRwx", () => {
  it("известные значения", () => {
    expect(formatModeRwx(0o755)).toBe("rwxr-xr-x");
    expect(formatModeRwx(0o644)).toBe("rw-r--r--");
    expect(formatModeRwx(0o000)).toBe("---------");
    expect(formatModeRwx(0o777)).toBe("rwxrwxrwx");
  });
});

describe("formatModeOctal", () => {
  it("паддинг до 3 цифр", () => {
    expect(formatModeOctal(0o755)).toBe("755");
    expect(formatModeOctal(0o644)).toBe("644");
    expect(formatModeOctal(0o000)).toBe("000");
    expect(formatModeOctal(0o007)).toBe("007");
  });

  it("маскирует высокие биты", () => {
    expect(formatModeOctal(0o100_755)).toBe("755");
  });
});

describe("parseModeOctal", () => {
  it("парсит корректные значения", () => {
    expect(parseModeOctal("755")).toBe(0o755);
    expect(parseModeOctal("0644")).toBe(0o644);
    expect(parseModeOctal(" 600 ")).toBe(0o600);
  });

  it("null для некорректных", () => {
    expect(parseModeOctal("")).toBeNull();
    expect(parseModeOctal("8")).toBeNull(); // 8 не восьмеричная
    expect(parseModeOctal("abc")).toBeNull();
    expect(parseModeOctal("7777")).toBeNull(); // > 0o777
  });
});
