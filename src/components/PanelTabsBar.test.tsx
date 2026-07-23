import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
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

  it("при единственной вкладке «×» скрыт и недоступен (последнюю не закрыть), но остаётся в DOM для стабильной высоты чипа", () => {
    const onClose = vi.fn();
    renderWithProviders(
      <PanelTabsBar
        tabs={[tab("0", "/home")]}
        activeTabId="0"
        onSelect={vi.fn()}
        onClose={onClose}
        onNew={vi.fn()}
        idSuffix="left"
      />,
    );
    // В DOM (не unmount) — чтобы `.tab` не «худел» без «×» и высота строки
    // вкладок не расходилась между панелями с одной/несколькими вкладками.
    const close = screen.getByTestId("panel-tab-close-left-0");
    expect(close).toBeInTheDocument();
    expect(close).toBeDisabled();
    expect(close).toHaveAttribute("aria-hidden", "true");
    expect(close).toHaveAttribute("tabindex", "-1");
    // disabled — клик нативно не срабатывает.
    fireEvent.click(close);
    expect(onClose).not.toHaveBeenCalled();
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

  describe("прокрутка колесом при переполнении", () => {
    it("вертикальный wheel (deltaY) листает контейнер горизонтально, когда есть переполнение", () => {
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
      const bar = screen.getByTestId("panel-tabs-left");
      // jsdom не считает реальный layout — эмулируем переполнение напрямую.
      Object.defineProperty(bar, "scrollWidth", { value: 400, configurable: true });
      Object.defineProperty(bar, "clientWidth", { value: 200, configurable: true });
      bar.scrollLeft = 0;
      fireEvent.wheel(bar, { deltaY: 50 });
      expect(bar.scrollLeft).toBe(50);
    });

    it("не трогает scrollLeft, когда переполнения нет (весь ряд помещается)", () => {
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
      const bar = screen.getByTestId("panel-tabs-left");
      Object.defineProperty(bar, "scrollWidth", { value: 200, configurable: true });
      Object.defineProperty(bar, "clientWidth", { value: 200, configurable: true });
      bar.scrollLeft = 0;
      fireEvent.wheel(bar, { deltaY: 50 });
      expect(bar.scrollLeft).toBe(0);
    });

    it("не трогает scrollLeft при чисто горизонтальном жесте (deltaY === 0)", () => {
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
      const bar = screen.getByTestId("panel-tabs-left");
      Object.defineProperty(bar, "scrollWidth", { value: 400, configurable: true });
      Object.defineProperty(bar, "clientWidth", { value: 200, configurable: true });
      bar.scrollLeft = 0;
      fireEvent.wheel(bar, { deltaY: 0, deltaX: 30 });
      expect(bar.scrollLeft).toBe(0);
    });
  });
});
