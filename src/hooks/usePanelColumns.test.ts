import { beforeEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { PanelSource } from "@/types/panel";
import { DEFAULT_COLUMN_CONFIG } from "@/lib/columns";
import { loadColumnConfig } from "@/settings/panelColumns";
import { usePanelColumns } from "./usePanelColumns";

const LOCAL: PanelSource = { kind: "local" };

describe("usePanelColumns", () => {
  beforeEach(() => localStorage.clear());

  it("стартует с дефолтной конфигурации", () => {
    const { result } = renderHook(() => usePanelColumns(LOCAL));
    expect(result.current.config).toEqual(DEFAULT_COLUMN_CONFIG);
  });

  it("toggle инвертирует видимость и персистит", () => {
    const { result } = renderHook(() => usePanelColumns(LOCAL));
    act(() => result.current.toggle("perms"));
    expect(result.current.config.visibility.perms).toBe(false);
    expect(loadColumnConfig(localStorage, LOCAL).visibility.perms).toBe(false);
  });

  it("resize задаёт ограниченную ширину и персистит", () => {
    const { result } = renderHook(() => usePanelColumns(LOCAL));
    act(() => result.current.resize("size", 5));
    expect(result.current.config.widths.size).toBe(48);
    expect(loadColumnConfig(localStorage, LOCAL).widths.size).toBe(48);
  });

  it("восстанавливает сохранённую конфигурацию при монтировании", () => {
    localStorage.setItem(
      "duoleaf.columns.local",
      JSON.stringify({
        widths: { size: 120, perms: 90, mtime: 160 },
        visibility: { size: false, perms: true, mtime: true },
      }),
    );
    const { result } = renderHook(() => usePanelColumns(LOCAL));
    expect(result.current.config.visibility.size).toBe(false);
    expect(result.current.config.widths.size).toBe(120);
  });
});
