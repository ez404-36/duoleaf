import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useColumnResize } from "./useColumnResize";

/** Мини-фейк React-события указателя для старта перетаскивания. */
function pointerEvent(clientX: number): ReactPointerEvent {
  return {
    clientX,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as ReactPointerEvent;
}

/** Диспатчит нативное pointer-событие на документ. */
function dispatch(type: "pointermove" | "pointerup", clientX: number): void {
  document.dispatchEvent(new MouseEvent(type, { clientX }));
}

describe("useColumnResize", () => {
  it("вычисляет новую ширину как base + смещение курсора", () => {
    const onResize = vi.fn();
    const { result } = renderHook(() => useColumnResize(onResize));
    result.current.onResizeStart("size", 100, pointerEvent(200));
    dispatch("pointermove", 240); // смещение +40
    expect(onResize).toHaveBeenLastCalledWith("size", 140);
    dispatch("pointerup", 240);
  });

  it("sign=-1 инвертирует направление смещения (разделитель после name)", () => {
    const onResize = vi.fn();
    const { result } = renderHook(() => useColumnResize(onResize));
    result.current.onResizeStart("size", 100, pointerEvent(100), -1);
    dispatch("pointermove", 140); // смещение +40, но sign=-1 → -40
    expect(onResize).toHaveBeenLastCalledWith("size", 60);
    dispatch("pointerup", 140);
  });

  it("после pointerup перестаёт реагировать на move", () => {
    const onResize = vi.fn();
    const { result } = renderHook(() => useColumnResize(onResize));
    result.current.onResizeStart("mtime", 150, pointerEvent(0));
    dispatch("pointermove", 10);
    dispatch("pointerup", 10);
    onResize.mockClear();
    dispatch("pointermove", 999);
    expect(onResize).not.toHaveBeenCalled();
  });

  it("сбрасывает inline-стили body по завершении", () => {
    const onResize = vi.fn();
    const { result } = renderHook(() => useColumnResize(onResize));
    result.current.onResizeStart("size", 100, pointerEvent(0));
    expect(document.body.style.cursor).toBe("col-resize");
    dispatch("pointerup", 0);
    expect(document.body.style.cursor).toBe("");
  });

  it("повторный старт корректно завершает предыдущую сессию", () => {
    const onResize = vi.fn();
    const { result } = renderHook(() => useColumnResize(onResize));
    result.current.onResizeStart("size", 100, pointerEvent(0));
    // Новый старт без явного pointerup для первого — второй drag активен.
    result.current.onResizeStart("mtime", 150, pointerEvent(10));
    dispatch("pointermove", 30); // +20 от второго старта
    expect(onResize).toHaveBeenLastCalledWith("mtime", 170);
    dispatch("pointerup", 30);
    // Второй pointerup — drag уже null (страховочная ветка end).
    dispatch("pointerup", 30);
    expect(document.body.style.cursor).toBe("");
  });
});
