import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import type { PanelStats } from "@/lib/panelStats";
import { formatSize } from "@/lib/fileSort";
import { renderWithProviders } from "@/test/renderWithProviders";
import { StatusBar } from "./StatusBar";

const STATS: PanelStats = {
  selFiles: 2,
  totalFiles: 43,
  selDirs: 1,
  totalDirs: 81,
  selSize: 1024,
  totalSize: 9_768_960,
};

describe("StatusBar", () => {
  it("рендерит локализованную строку (RU) со всеми подстановками", () => {
    renderWithProviders(<StatusBar stats={STATS} />);
    const bar = screen.getByTestId("status-bar");
    const selSize = formatSize(STATS.selSize, false);
    const totalSize = formatSize(STATS.totalSize, false);
    expect(bar).toHaveTextContent(
      `${selSize} из ${totalSize}, файлов: 2 из 43, папок: 1 из 81`,
    );
  });

  it("рендерит локализованную строку (EN)", () => {
    renderWithProviders(<StatusBar stats={STATS} />, { locale: "en" });
    const bar = screen.getByTestId("status-bar");
    const selSize = formatSize(STATS.selSize, false);
    const totalSize = formatSize(STATS.totalSize, false);
    expect(bar).toHaveTextContent(
      `${selSize} of ${totalSize}, files: 2 of 43, folders: 1 of 81`,
    );
  });

  it("форматирует размер через formatSize (1024 → 1 Кб)", () => {
    const stats: PanelStats = {
      selFiles: 1,
      totalFiles: 1,
      selDirs: 0,
      totalDirs: 0,
      selSize: 1024,
      totalSize: 1024,
    };
    renderWithProviders(<StatusBar stats={stats} />);
    // formatSize(1024, false) даёт «1 Кб» — размер отображён этой нотацией.
    expect(screen.getByTestId("status-bar")).toHaveTextContent("1 Кб из 1 Кб");
  });

  it("нулевые размеры показываются как 0 Б", () => {
    const stats: PanelStats = {
      selFiles: 0,
      totalFiles: 5,
      selDirs: 0,
      totalDirs: 3,
      selSize: 0,
      totalSize: 0,
    };
    renderWithProviders(<StatusBar stats={stats} />);
    expect(screen.getByTestId("status-bar")).toHaveTextContent(
      "0 Б из 0 Б, файлов: 0 из 5, папок: 0 из 3",
    );
  });
});
