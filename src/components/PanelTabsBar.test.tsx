import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PanelTab } from "@/hooks/usePanelTabs";
import { renderWithProviders } from "@/test/renderWithProviders";
import { PanelTabsBar } from "./PanelTabsBar";

const sort = { key: "name", dir: "asc" } as const;

function tab(id: string, path: string): PanelTab {
  return {
    id,
    snapshot: {
      source: { kind: "local" },
      path,
      entries: [],
      sort,
      selected: new Set(),
      cursor: null,
      filter: "",
      backStack: [],
      forwardStack: [],
      anchor: null,
    },
  };
}

const twoTabs: readonly PanelTab[] = [tab("0", "/home"), tab("1", "/home/sub")];

describe("PanelTabsBar", () => {
  it("рендерит чип на каждую вкладку с меткой-basename", () => {
    renderWithProviders(
      <PanelTabsBar
        tabs={twoTabs}
        activeTabId="0"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNew={vi.fn()}
        idSuffix="left"
      />,
    );
    expect(screen.getByTestId("panel-tab-left-0")).toHaveTextContent("home");
    expect(screen.getByTestId("panel-tab-left-1")).toHaveTextContent("sub");
  });

  it("активный чип помечен aria-selected", () => {
    renderWithProviders(
      <PanelTabsBar
        tabs={twoTabs}
        activeTabId="1"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNew={vi.fn()}
        idSuffix="left"
      />,
    );
    expect(screen.getByTestId("panel-tab-left-1")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("panel-tab-left-0")).toHaveAttribute("aria-selected", "false");
  });

  it("полный путь — в нативном title", () => {
    renderWithProviders(
      <PanelTabsBar
        tabs={twoTabs}
        activeTabId="0"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNew={vi.fn()}
        idSuffix="left"
      />,
    );
    expect(screen.getByTestId("panel-tab-left-1")).toHaveAttribute("title", "/home/sub");
  });

  it("клик по чипу зовёт onSelect(id)", async () => {
    const onSelect = vi.fn();
    renderWithProviders(
      <PanelTabsBar
        tabs={twoTabs}
        activeTabId="0"
        onSelect={onSelect}
        onClose={vi.fn()}
        onNew={vi.fn()}
        idSuffix="left"
      />,
    );
    await userEvent.click(screen.getByTestId("panel-tab-left-1"));
    expect(onSelect).toHaveBeenCalledWith("1");
  });

  it("«+» зовёт onNew", async () => {
    const onNew = vi.fn();
    renderWithProviders(
      <PanelTabsBar
        tabs={twoTabs}
        activeTabId="0"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNew={onNew}
        idSuffix="left"
      />,
    );
    await userEvent.click(screen.getByTestId("panel-tab-new-left"));
    expect(onNew).toHaveBeenCalledTimes(1);
  });

  it("«×» зовёт onClose(id) и НЕ триггерит onSelect (stopPropagation)", async () => {
    const onClose = vi.fn();
    const onSelect = vi.fn();
    renderWithProviders(
      <PanelTabsBar
        tabs={twoTabs}
        activeTabId="0"
        onSelect={onSelect}
        onClose={onClose}
        onNew={vi.fn()}
        idSuffix="left"
      />,
    );
    await userEvent.click(screen.getByTestId("panel-tab-close-left-1"));
    expect(onClose).toHaveBeenCalledWith("1");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("при единственной вкладке «×» отсутствует (последнюю не закрыть)", () => {
    renderWithProviders(
      <PanelTabsBar
        tabs={[tab("0", "/home")]}
        activeTabId="0"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNew={vi.fn()}
        idSuffix="left"
      />,
    );
    expect(screen.queryByTestId("panel-tab-close-left-0")).not.toBeInTheDocument();
  });

  it("локализует aria-label кнопок (ru/en)", () => {
    const { unmount } = renderWithProviders(
      <PanelTabsBar
        tabs={twoTabs}
        activeTabId="0"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNew={vi.fn()}
        idSuffix="left"
      />,
      { locale: "ru" },
    );
    expect(screen.getByTestId("panel-tab-new-left")).toHaveAttribute("aria-label", "Новая вкладка");
    expect(screen.getByTestId("panel-tab-close-left-1")).toHaveAttribute(
      "aria-label",
      "Закрыть вкладку",
    );
    unmount();

    renderWithProviders(
      <PanelTabsBar
        tabs={twoTabs}
        activeTabId="0"
        onSelect={vi.fn()}
        onClose={vi.fn()}
        onNew={vi.fn()}
        idSuffix="left"
      />,
      { locale: "en" },
    );
    expect(screen.getByTestId("panel-tab-new-left")).toHaveAttribute("aria-label", "New tab");
  });
});
