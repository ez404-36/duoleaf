import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ContextMenuItem } from "./ContextMenu";
import { ContextMenu } from "./ContextMenu";

function items(overrides?: Partial<ContextMenuItem>[]): ContextMenuItem[] {
  const base: ContextMenuItem[] = [
    { key: "rename", label: "Переименовать", onSelect: vi.fn() },
    { key: "trash", label: "В корзину", onSelect: vi.fn() },
    { key: "delete", label: "Удалить безвозвратно", onSelect: vi.fn(), danger: true },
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
      "Удалить безвозвратно",
      "Свойства",
    ]);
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
});
