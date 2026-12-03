import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Tooltip } from "./Tooltip";

afterEach(() => {
  vi.useRealTimers();
});

describe("Tooltip", () => {
  it("не показывается изначально", () => {
    render(
      <Tooltip label="Новая папка">
        <button type="button">Кнопка</button>
      </Tooltip>,
    );
    expect(screen.queryByTestId("tooltip")).not.toBeInTheDocument();
  });

  it("показывается по наведению (с задержкой) и скрывается по уходу мыши", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip label="Новая папка">
        <button type="button">Кнопка</button>
      </Tooltip>,
    );
    await user.hover(screen.getByRole("button"));
    // Задержка показа — сразу после наведения тултипа ещё нет.
    expect(screen.queryByTestId("tooltip")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("tooltip")).toHaveTextContent("Новая папка"));

    await user.unhover(screen.getByRole("button"));
    expect(screen.queryByTestId("tooltip")).not.toBeInTheDocument();
  });

  it("показывается по фокусу клавиатурой и скрывается по blur", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip label="Копировать">
        <button type="button">Кнопка</button>
      </Tooltip>,
    );
    await user.tab();
    expect(screen.getByRole("button")).toHaveFocus();
    await waitFor(() => expect(screen.getByTestId("tooltip")).toHaveTextContent("Копировать"));
    await user.tab();
    expect(screen.queryByTestId("tooltip")).not.toBeInTheDocument();
  });

  it("Escape скрывает тултип без потери фокуса", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip label="Удалить">
        <button type="button">Кнопка</button>
      </Tooltip>,
    );
    await user.tab();
    await waitFor(() => expect(screen.getByTestId("tooltip")).toBeInTheDocument());
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("tooltip")).not.toBeInTheDocument();
    expect(screen.getByRole("button")).toHaveFocus();
  });

  it("рендерится в body поверх overflow-предка и скрывается при прокрутке", async () => {
    const originalGetBoundingClientRect = Object.getOwnPropertyDescriptor(
      Element.prototype,
      "getBoundingClientRect",
    );
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.getAttribute("data-testid") === "tooltip") {
        return {
          width: 100,
          height: 24,
          top: 0,
          left: 0,
          bottom: 24,
          right: 100,
        } as DOMRect;
      }
      return {
        width: 20,
        height: 20,
        top: 10,
        left: 0,
        bottom: 30,
        right: 20,
      } as DOMRect;
    };

    try {
      const user = userEvent.setup();
      render(
        <div style={{ overflow: "hidden" }}>
          <Tooltip label="Удалить">
            <button type="button">Кнопка</button>
          </Tooltip>
        </div>,
      );
      await user.tab();
      await waitFor(() => expect(screen.getByTestId("tooltip")).toBeInTheDocument());

      const wrapper = screen.getByRole("button").parentElement!;
      const tooltip = screen.getByTestId("tooltip");
      // Absolute-потомок overflow-контейнера был бы им обрезан даже при
      // достаточном месте во viewport.
      expect(tooltip.parentElement).toBe(document.body);
      expect(wrapper.contains(tooltip)).toBe(false);
      await waitFor(() => {
        expect(tooltip.style.getPropertyValue("--tooltip-left")).toBe("8px");
        expect(tooltip.style.getPropertyValue("--tooltip-top")).toBe("38px");
      });

      act(() => {
        document.dispatchEvent(new Event("scroll"));
      });
      await waitFor(() => expect(screen.queryByTestId("tooltip")).not.toBeInTheDocument());
    } finally {
      Object.defineProperty(Element.prototype, "getBoundingClientRect", originalGetBoundingClientRect!);
    }
  });

  it("не перезаписывает существующие обработчики триггера", async () => {
    const onFocus = vi.fn();
    const user = userEvent.setup();
    render(
      <Tooltip label="Свойства">
        <button type="button" onFocus={onFocus}>
          Кнопка
        </button>
      </Tooltip>,
    );
    await user.tab();
    expect(onFocus).toHaveBeenCalledTimes(1);
  });

  it("aria-describedby на обёртке указывает на тултип, когда он виден", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip label="Переименовать">
        <button type="button">Кнопка</button>
      </Tooltip>,
    );
    const wrapper = screen.getByRole("button").parentElement!;
    expect(wrapper).not.toHaveAttribute("aria-describedby");
    await user.tab();
    await waitFor(() => {
      const tooltip = screen.getByTestId("tooltip");
      expect(wrapper.getAttribute("aria-describedby")).toBe(tooltip.id);
    });
  });

  it("показывает шорткат строкой ниже описания", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip label="Открыть" shortcut="Ctrl+D">
        <button type="button">Кнопка</button>
      </Tooltip>,
    );
    await user.hover(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByTestId("tooltip")).toBeInTheDocument());
    const tooltip = screen.getByTestId("tooltip");
    expect(tooltip).toHaveTextContent("Открыть");
    expect(tooltip).toHaveTextContent("Ctrl+D");
  });

  it("multiline разрешает перенос длинного текста (иначе тултип в одну строку)", async () => {
    const user = userEvent.setup();
    const label = "Длинное пояснение к элементу интерфейса";
    const { rerender } = render(
      <Tooltip label={label}>
        <button type="button">Кнопка</button>
      </Tooltip>,
    );
    await user.hover(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByTestId("tooltip")).toBeInTheDocument());
    // По умолчанию подпись однострочная — классы переноса не применяются.
    const singleLineLabel = screen.getByText(label).className;
    const singleLineBox = screen.getByTestId("tooltip").className;

    rerender(
      <Tooltip label={label} multiline>
        <button type="button">Кнопка</button>
      </Tooltip>,
    );
    await waitFor(() => expect(screen.getByText(label).className).not.toBe(singleLineLabel));
    // Ширину задаёт сам тултип: подписи внутри absolute-блока недостаточно —
    // без класса на контейнере он схлопывается по самому длинному слову.
    expect(screen.getByTestId("tooltip").className).not.toBe(singleLineBox);
  });

  it("без shortcut не рендерит блок шортката", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip label="Описание">
        <button type="button">Кнопка</button>
      </Tooltip>,
    );
    await user.hover(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByTestId("tooltip")).toBeInTheDocument());
    expect(screen.queryByText("Ctrl+D")).not.toBeInTheDocument();
  });
});
