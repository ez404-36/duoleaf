import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PanelTab } from "@/hooks/usePanelTabs";
import { renderWithProviders } from "@/test/renderWithProviders";
import { PanelTabsBar } from "./PanelTabsBar";

const sort = { key: "name", dir: "asc" } as const;

function tab(id: string, path: string, pinned = false): PanelTab {
  return {
    id,
    pinned,
    hydrated: true,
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

/** Общие заглушки-пропсы, чтобы не повторять их в каждом рендере. */
function baseProps(): {
  onSelect: ReturnType<typeof vi.fn>;
  onClose: ReturnType<typeof vi.fn>;
  onNew: ReturnType<typeof vi.fn>;
  onTogglePin: ReturnType<typeof vi.fn>;
  onDuplicate: ReturnType<typeof vi.fn>;
} {
  return {
    onSelect: vi.fn(),
    onClose: vi.fn(),
    onNew: vi.fn(),
    onTogglePin: vi.fn(),
    onDuplicate: vi.fn(),
  };
}

describe("PanelTabsBar", () => {
  it("рендерит чип на каждую вкладку с меткой-basename", () => {
    renderWithProviders(
      <PanelTabsBar tabs={twoTabs} activeTabId="0" {...baseProps()} idSuffix="left" />,
    );
    expect(screen.getByTestId("panel-tab-left-0")).toHaveTextContent("home");
    expect(screen.getByTestId("panel-tab-left-1")).toHaveTextContent("sub");
  });

  it("активный чип помечен aria-selected", () => {
    renderWithProviders(
      <PanelTabsBar tabs={twoTabs} activeTabId="1" {...baseProps()} idSuffix="left" />,
    );
    expect(screen.getByTestId("panel-tab-left-1")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("panel-tab-left-0")).toHaveAttribute("aria-selected", "false");
  });

  it("полный путь — в нативном title", () => {
    renderWithProviders(
      <PanelTabsBar tabs={twoTabs} activeTabId="0" {...baseProps()} idSuffix="left" />,
    );
    expect(screen.getByTestId("panel-tab-left-1")).toHaveAttribute("title", "/home/sub");
  });

  it("клик по чипу зовёт onSelect(id)", async () => {
    const props = baseProps();
    renderWithProviders(
      <PanelTabsBar tabs={twoTabs} activeTabId="0" {...props} idSuffix="left" />,
    );
    await userEvent.click(screen.getByTestId("panel-tab-left-1"));
    expect(props.onSelect).toHaveBeenCalledWith("1");
  });

  it("«+» зовёт onNew", async () => {
    const props = baseProps();
    renderWithProviders(
      <PanelTabsBar tabs={twoTabs} activeTabId="0" {...props} idSuffix="left" />,
    );
    await userEvent.click(screen.getByTestId("panel-tab-new-left"));
    expect(props.onNew).toHaveBeenCalledTimes(1);
  });

  it("«+» рендерится ВНЕ скроллящегося контейнера вкладок (не уезжает вместе с чипами при переполнении)", () => {
    renderWithProviders(
      <PanelTabsBar tabs={twoTabs} activeTabId="0" {...baseProps()} idSuffix="left" />,
    );
    const scrollContainer = screen.getByTestId("panel-tabs-left");
    const newButton = screen.getByTestId("panel-tab-new-left");
    expect(scrollContainer.contains(newButton)).toBe(false);
  });

  it("«×» зовёт onClose(id) и НЕ триггерит onSelect (stopPropagation)", async () => {
    const props = baseProps();
    renderWithProviders(
      <PanelTabsBar tabs={twoTabs} activeTabId="0" {...props} idSuffix="left" />,
    );
    await userEvent.click(screen.getByTestId("panel-tab-close-left-1"));
    expect(props.onClose).toHaveBeenCalledWith("1");
    expect(props.onSelect).not.toHaveBeenCalled();
  });

  it("при единственной вкладке «×» скрыт и недоступен (последнюю не закрыть), но остаётся в DOM для стабильной высоты чипа", () => {
    const props = baseProps();
    renderWithProviders(
      <PanelTabsBar tabs={[tab("0", "/home")]} activeTabId="0" {...props} idSuffix="left" />,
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
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("локализует aria-label кнопок (ru/en)", () => {
    const { unmount } = renderWithProviders(
      <PanelTabsBar tabs={twoTabs} activeTabId="0" {...baseProps()} idSuffix="left" />,
      { locale: "ru" },
    );
    expect(screen.getByTestId("panel-tab-new-left")).toHaveAttribute("aria-label", "Новая вкладка");
    expect(screen.getByTestId("panel-tab-close-left-1")).toHaveAttribute(
      "aria-label",
      "Закрыть вкладку",
    );
    unmount();

    renderWithProviders(
      <PanelTabsBar tabs={twoTabs} activeTabId="0" {...baseProps()} idSuffix="left" />,
      { locale: "en" },
    );
    expect(screen.getByTestId("panel-tab-new-left")).toHaveAttribute("aria-label", "New tab");
  });

  describe("закреплённые вкладки (pinned)", () => {
    it("закреплённая вкладка показывает значок-булавку слева от метки", () => {
      const pinned: readonly PanelTab[] = [tab("0", "/home", true), tab("1", "/home/sub")];
      renderWithProviders(
        <PanelTabsBar tabs={pinned} activeTabId="0" {...baseProps()} idSuffix="left" />,
      );
      expect(screen.getByTestId("panel-tab-pin-left-0")).toBeInTheDocument();
      expect(screen.queryByTestId("panel-tab-pin-left-1")).not.toBeInTheDocument();
    });

    it("у закреплённой вкладки «×» скрыт и недоступен, даже если вкладок несколько", () => {
      const pinned: readonly PanelTab[] = [tab("0", "/home", true), tab("1", "/home/sub")];
      renderWithProviders(
        <PanelTabsBar tabs={pinned} activeTabId="0" {...baseProps()} idSuffix="left" />,
      );
      const close = screen.getByTestId("panel-tab-close-left-0");
      expect(close).toBeDisabled();
      expect(close).toHaveAttribute("aria-hidden", "true");
      // Соседняя незакреплённая вкладка сохраняет обычную кнопку «×».
      expect(screen.getByTestId("panel-tab-close-left-1")).toBeEnabled();
    });
  });

  describe("контекстное меню (ПКМ)", () => {
    it("ПКМ по чипу открывает меню с пунктами «Закрепить», «Дублировать», «Закрыть»", () => {
      renderWithProviders(
        <PanelTabsBar tabs={twoTabs} activeTabId="0" {...baseProps()} idSuffix="left" />,
      );
      fireEvent.contextMenu(screen.getByTestId("panel-tab-left-0"));
      expect(screen.getByTestId("context-menu-pin")).toHaveTextContent("Закрепить вкладку");
      expect(screen.getByTestId("context-menu-duplicate")).toHaveTextContent("Дублировать вкладку");
      expect(screen.getByTestId("context-menu-close")).toHaveTextContent("Закрыть вкладку");
    });

    it("для закреплённой вкладки пункт меню — «Открепить»", () => {
      const pinned: readonly PanelTab[] = [tab("0", "/home", true), tab("1", "/home/sub")];
      renderWithProviders(
        <PanelTabsBar tabs={pinned} activeTabId="0" {...baseProps()} idSuffix="left" />,
      );
      fireEvent.contextMenu(screen.getByTestId("panel-tab-left-0"));
      expect(screen.getByTestId("context-menu-pin")).toHaveTextContent("Открепить вкладку");
    });

    it("пункт «Закрепить»/«Открепить» зовёт onTogglePin(id) и закрывает меню", async () => {
      const props = baseProps();
      renderWithProviders(
        <PanelTabsBar tabs={twoTabs} activeTabId="0" {...props} idSuffix="left" />,
      );
      fireEvent.contextMenu(screen.getByTestId("panel-tab-left-1"));
      await userEvent.click(screen.getByTestId("context-menu-pin"));
      expect(props.onTogglePin).toHaveBeenCalledWith("1");
      expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
    });

    it("пункт «Дублировать» зовёт onDuplicate(id)", async () => {
      const props = baseProps();
      renderWithProviders(
        <PanelTabsBar tabs={twoTabs} activeTabId="0" {...props} idSuffix="left" />,
      );
      fireEvent.contextMenu(screen.getByTestId("panel-tab-left-1"));
      await userEvent.click(screen.getByTestId("context-menu-duplicate"));
      expect(props.onDuplicate).toHaveBeenCalledWith("1");
    });

    it("пункт «Закрыть» зовёт onClose(id)", async () => {
      const props = baseProps();
      renderWithProviders(
        <PanelTabsBar tabs={twoTabs} activeTabId="0" {...props} idSuffix="left" />,
      );
      fireEvent.contextMenu(screen.getByTestId("panel-tab-left-1"));
      await userEvent.click(screen.getByTestId("context-menu-close"));
      expect(props.onClose).toHaveBeenCalledWith("1");
    });

    it("пункт «Закрыть» недоступен при единственной вкладке (тот же инвариант, что «×»)", () => {
      renderWithProviders(
        <PanelTabsBar
          tabs={[tab("0", "/home")]}
          activeTabId="0"
          {...baseProps()}
          idSuffix="left"
        />,
      );
      fireEvent.contextMenu(screen.getByTestId("panel-tab-left-0"));
      expect(screen.getByTestId("context-menu-close")).toBeDisabled();
    });

    it("«Закрыть» доступен для ЗАКРЕПЛЁННОЙ вкладки через меню, даже когда «×» скрыт (явное закрытие разрешено)", async () => {
      const props = baseProps();
      const pinned: readonly PanelTab[] = [tab("0", "/home", true), tab("1", "/home/sub")];
      renderWithProviders(
        <PanelTabsBar tabs={pinned} activeTabId="0" {...props} idSuffix="left" />,
      );
      fireEvent.contextMenu(screen.getByTestId("panel-tab-left-0"));
      const closeItem = screen.getByTestId("context-menu-close");
      expect(closeItem).toBeEnabled();
      await userEvent.click(closeItem);
      expect(props.onClose).toHaveBeenCalledWith("0");
    });

    it("ПКМ по чипу НЕ триггерит onSelect", () => {
      const props = baseProps();
      renderWithProviders(
        <PanelTabsBar tabs={twoTabs} activeTabId="0" {...props} idSuffix="left" />,
      );
      fireEvent.contextMenu(screen.getByTestId("panel-tab-left-1"));
      expect(props.onSelect).not.toHaveBeenCalled();
    });
  });

  describe("прокрутка колесом при переполнении", () => {
    it("вертикальный wheel (deltaY) листает контейнер горизонтально, когда есть переполнение", () => {
      renderWithProviders(
        <PanelTabsBar tabs={twoTabs} activeTabId="0" {...baseProps()} idSuffix="left" />,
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
        <PanelTabsBar tabs={twoTabs} activeTabId="0" {...baseProps()} idSuffix="left" />,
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
        <PanelTabsBar tabs={twoTabs} activeTabId="0" {...baseProps()} idSuffix="left" />,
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
