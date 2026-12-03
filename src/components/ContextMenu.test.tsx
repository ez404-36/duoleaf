import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ContextMenuItem } from "./ContextMenu";
import { ContextMenu } from "./ContextMenu";
import styles from "./ContextMenu.module.css";

function items(overrides?: Partial<ContextMenuItem>[]): ContextMenuItem[] {
  const base: ContextMenuItem[] = [
    { key: "rename", label: "Переименовать", onSelect: vi.fn() },
    { key: "trash", label: "В корзину", onSelect: vi.fn() },
    { key: "delete", label: "Удалить", onSelect: vi.fn(), danger: true },
    { key: "properties", label: "Свойства", onSelect: vi.fn() },
  ];
  if (overrides === undefined) {
    return base;
  }
  return base.map((item, i) => ({ ...item, ...overrides[i] }));
}

describe("ContextMenu", () => {
  it("рендерит все пункты в переданном порядке", () => {
    render(<ContextMenu x={10} y={20} items={items()} onClose={vi.fn()} />);
    const menu = screen.getByTestId("context-menu");
    const buttons = menu.querySelectorAll("button");
    expect(Array.from(buttons).map((b) => b.textContent)).toEqual([
      "Переименовать",
      "В корзину",
      "Удалить",
      "Свойства",
    ]);
  });

  it("рендерит разделитель смысловых групп без роли menuitem", () => {
    render(
      <ContextMenu
        x={0}
        y={0}
        items={[...items(), { key: "beforeInfo", separator: true }]}
        onClose={vi.fn()}
      />,
    );
    const separator = screen.getByTestId("context-menu-separator-beforeInfo");

    expect(separator).toHaveAttribute("role", "separator");
    expect(separator).not.toHaveAttribute("role", "menuitem");
    expect(screen.getAllByRole("menuitem")).toHaveLength(4);
  });

  it("рендерит переданную декоративную иконку пункта", () => {
    render(
      <ContextMenu
        x={0}
        y={0}
        items={[{ key: "rename", label: "Переименовать", icon: <span>✏️</span>, onSelect: vi.fn() }]}
        onClose={vi.fn()}
      />,
    );
    const icon = screen.getByTestId("context-menu-icon-rename");
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(icon).toHaveTextContent("✏️");
    expect(screen.getByTestId("context-menu-rename")).toHaveTextContent("Переименовать");
  });

  it("detail рендерится курсивным хвостом в скобках и не входит в имя пункта", () => {
    render(
      <ContextMenu
        x={0}
        y={0}
        items={[
          { key: "clipCopy", label: "Копировать", detail: "2 папки, 1 файл", onSelect: vi.fn() },
        ]}
        onClose={vi.fn()}
      />,
    );
    const item = screen.getByTestId("context-menu-clipCopy");
    const detail = item.querySelector(`.${styles.itemDetail}`);

    expect(detail).not.toBeNull();
    expect(detail).toHaveAttribute("aria-hidden", "true");
    expect(detail).toHaveTextContent("(2 папки, 1 файл)");
    // Доступное имя остаётся действием, а не метаданными о количестве.
    expect(screen.getByRole("menuitem", { name: "Копировать" })).toBe(item);
  });

  it("позиционируется по переданным координатам", () => {
    render(<ContextMenu x={42} y={99} items={items()} onClose={vi.fn()} />);
    const menu = screen.getByTestId("context-menu");
    expect(menu.style.left).toBe("42px");
    expect(menu.style.top).toBe("99px");
  });

  it("клик по пункту вызывает onSelect и закрывает меню (onClose)", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const list = items();
    render(<ContextMenu x={0} y={0} items={list} onClose={onClose} />);
    await user.click(screen.getByTestId("context-menu-trash"));
    expect(list[1]!.onSelect).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("опасный пункт получает акцентный класс", () => {
    render(<ContextMenu x={0} y={0} items={items()} onClose={vi.fn()} />);
    expect(screen.getByTestId("context-menu-delete").className).toMatch(/danger/);
    expect(screen.getByTestId("context-menu-rename").className).not.toMatch(/danger/);
  });

  it("Escape закрывает меню", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ContextMenu x={0} y={0} items={items()} onClose={onClose} />);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("клик вне меню закрывает его", () => {
    const onClose = vi.fn();
    render(
      <div>
        <div data-testid="outside">снаружи</div>
        <ContextMenu x={0} y={0} items={items()} onClose={onClose} />
      </div>,
    );
    fireEvent.pointerDown(screen.getByTestId("outside"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("клик внутри меню (не по пункту) не закрывает его", () => {
    const onClose = vi.fn();
    render(<ContextMenu x={0} y={0} items={items()} onClose={onClose} />);
    fireEvent.click(screen.getByTestId("context-menu"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("раскрывает подменю, не закрывая меню и не вызывая onSelect родителя", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const parentOnSelect = vi.fn();
    const childOnSelect = vi.fn();
    render(
      <ContextMenu
        x={0}
        y={0}
        onClose={onClose}
        items={[
          {
            key: "open",
            label: "Открыть",
            onSelect: parentOnSelect,
            children: [
              { key: "openNewTab", label: "Новая вкладка", onSelect: childOnSelect },
            ],
          },
          ...items(),
        ]}
      />,
    );

    expect(screen.queryByTestId("context-menu-openNewTab")).not.toBeInTheDocument();
    const parent = screen.getByTestId("context-menu-open");
    expect(parent).toHaveAttribute("aria-expanded", "false");
    await user.click(parent);

    expect(parentOnSelect).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(parent).toHaveAttribute("aria-expanded", "true");
    const submenu = screen.getByRole("menu", { name: "Открыть" });
    expect(submenu.parentElement).toBe(document.body);
    expect(submenu).toHaveAttribute("data-side", "right");
    // jsdom возвращает нулевые rects: рядом с нулевой кнопкой справа — 6px.
    expect(submenu.style.left).toBe("6px");
    expect(submenu.style.top).toBe("4px");
    await user.click(screen.getByTestId("context-menu-openNewTab"));
    expect(childOnSelect).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("повторный клик по родителю сворачивает подменю", async () => {
    const user = userEvent.setup();
    render(
      <ContextMenu
        x={0}
        y={0}
        onClose={vi.fn()}
        items={[
          {
            key: "open",
            label: "Открыть",
            children: [
              { key: "openNewTab", label: "Новая вкладка", onSelect: vi.fn() },
            ],
          },
        ]}
      />,
    );
    await user.click(screen.getByTestId("context-menu-open"));
    expect(screen.getByTestId("context-menu-openNewTab")).toBeInTheDocument();
    await user.click(screen.getByTestId("context-menu-open"));
    expect(screen.queryByTestId("context-menu-openNewTab")).not.toBeInTheDocument();
  });

  describe("коррекция позиции у границ viewport", () => {
    // Сохраняем ссылку только для восстановления после теста (переприсваивается,
    // не вызывается отвязанно) — правило unbound-method здесь ложноположительно.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const originalGetBoundingClientRect = HTMLElement.prototype.getBoundingClientRect;
    const originalInnerWidth = window.innerWidth;
    const originalInnerHeight = window.innerHeight;
    const zeroRect: DOMRect = {
      width: 0,
      height: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    };

    // jsdom не выполняет реальный layout, поэтому getBoundingClientRect по умолчанию
    // всегда возвращает нулевой прямоугольник — подменяем его только для тестового
    // элемента меню, остальным элементам возвращаем такой же нулевой rect (как и в
    // немокнутом jsdom), не вызывая оригинальный метод как «оторванный».
    function mockViewport(vw: number, vh: number, menuWidth: number, menuHeight: number): void {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: vw });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: vh });
      HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement): DOMRect {
        if (this.dataset.testid !== "context-menu") {
          return zeroRect;
        }
        return {
          width: menuWidth,
          height: menuHeight,
          top: 0,
          left: 0,
          right: menuWidth,
          bottom: menuHeight,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        };
      };
    }

    afterEach(() => {
      HTMLElement.prototype.getBoundingClientRect = originalGetBoundingClientRect;
      Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: originalInnerHeight });
    });

    it("не сдвигает меню, когда оно помещается в viewport", () => {
      mockViewport(1000, 800, 180, 120);
      render(<ContextMenu x={100} y={100} items={items()} onClose={vi.fn()} />);
      const menu = screen.getByTestId("context-menu");
      expect(menu.style.left).toBe("100px");
      expect(menu.style.top).toBe("100px");
    });

    it("сдвигает меню влево, если оно выходит за правый край viewport", () => {
      mockViewport(1000, 800, 180, 120);
      render(<ContextMenu x={900} y={100} items={items()} onClose={vi.fn()} />);
      const menu = screen.getByTestId("context-menu");
      // vw(1000) - padding(4) - width(180) = 816
      expect(menu.style.left).toBe("816px");
      expect(menu.style.top).toBe("100px");
    });

    it("сдвигает меню вверх, если оно выходит за нижний край viewport", () => {
      mockViewport(1000, 800, 180, 120);
      render(<ContextMenu x={100} y={750} items={items()} onClose={vi.fn()} />);
      const menu = screen.getByTestId("context-menu");
      // vh(800) - padding(4) - height(120) = 676
      expect(menu.style.left).toBe("100px");
      expect(menu.style.top).toBe("676px");
    });

    it("сдвигает меню одновременно по обеим осям у угла viewport", () => {
      mockViewport(1000, 800, 180, 120);
      render(<ContextMenu x={950} y={780} items={items()} onClose={vi.fn()} />);
      const menu = screen.getByTestId("context-menu");
      expect(menu.style.left).toBe("816px");
      expect(menu.style.top).toBe("676px");
    });

    it("не уводит меню за левый/верхний край, если само меню шире viewport", () => {
      mockViewport(200, 150, 300, 250);
      render(<ContextMenu x={50} y={50} items={items()} onClose={vi.fn()} />);
      const menu = screen.getByTestId("context-menu");
      expect(menu.style.left).toBe("4px");
      expect(menu.style.top).toBe("4px");
    });
  });

  describe("недоступные пункты (disabled)", () => {
    it("по умолчанию пункты активны и не помечены aria-disabled", () => {
      render(<ContextMenu x={0} y={0} items={items()} onClose={vi.fn()} />);
      expect(screen.getByTestId("context-menu-rename")).toBeEnabled();
      expect(screen.getByTestId("context-menu-rename")).toHaveAttribute("aria-disabled", "false");
    });

    it("disabled-пункт задизейблен и помечен aria-disabled", () => {
      const list = items([{ disabled: true }]);
      render(<ContextMenu x={0} y={0} items={list} onClose={vi.fn()} />);
      expect(screen.getByTestId("context-menu-rename")).toBeDisabled();
      expect(screen.getByTestId("context-menu-rename")).toHaveAttribute("aria-disabled", "true");
      // Соседние пункты не затронуты.
      expect(screen.getByTestId("context-menu-trash")).toBeEnabled();
    });

    it("клик по disabled-пункту не вызывает onSelect и не закрывает меню", async () => {
      const user = userEvent.setup();
      const onClose = vi.fn();
      const list = items([{ disabled: true }]);
      render(<ContextMenu x={0} y={0} items={list} onClose={onClose} />);
      await user.click(screen.getByTestId("context-menu-rename"));
      expect(list[0]!.onSelect).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });

    it("disabled: false ведёт себя как активный пункт", async () => {
      const user = userEvent.setup();
      const onClose = vi.fn();
      const list = items([{ disabled: false }]);
      render(<ContextMenu x={0} y={0} items={list} onClose={onClose} />);
      await user.click(screen.getByTestId("context-menu-rename"));
      expect(list[0]!.onSelect).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("disabled сочетается с danger (оба признака сохраняются)", () => {
      const list = items([{}, {}, { disabled: true }]);
      render(<ContextMenu x={0} y={0} items={list} onClose={vi.fn()} />);
      const item = screen.getByTestId("context-menu-delete");
      expect(item).toBeDisabled();
      expect(item.className).toMatch(/danger/);
    });
  });
});
