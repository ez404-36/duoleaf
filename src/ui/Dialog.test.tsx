import { describe, expect, it, vi } from "vitest";
import type { JSX } from "react";
import { useRef } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

function FocusDemo(): JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <Dialog
      ariaLabel="Создание объекта"
      onClose={vi.fn()}
      testId="dialog"
      initialFocusRef={inputRef}
    >
      <input ref={inputRef} aria-label="Имя" />
    </Dialog>
  );
}

describe("Dialog", () => {
  it("рендерит aria-label без заголовка", () => {
    render(
      <Dialog ariaLabel="Подтверждение" onClose={vi.fn()} testId="dialog">
        Удалить файл?
      </Dialog>,
    );
    expect(screen.getByRole("dialog", { name: "Подтверждение" })).toBeInTheDocument();
  });

  it("использует aria-labelledby при видимом заголовке", () => {
    render(
      <Dialog ariaLabel="Заголовок" title="Новая папка" onClose={vi.fn()} testId="dialog">
        <input aria-label="Имя" />
      </Dialog>,
    );
    const dialog = screen.getByRole("dialog", { name: "Новая папка" });
    const title = screen.getByRole("heading", { name: "Новая папка" });
    expect(dialog).toHaveAttribute("aria-labelledby", title.id);
  });

  it("Escape и клик по оверлею закрывают, клик по содержимому — нет", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Dialog ariaLabel="Диалог" onClose={onClose} testId="dialog">
        Содержимое
      </Dialog>,
    );
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId("dialog"));
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId("dialog").parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("фокусируется на initialFocusRef", () => {
    render(<FocusDemo />);
    expect(screen.getByLabelText("Имя")).toHaveFocus();
  });

  it("зацикливает Tab по фокусируемым элементам", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <Dialog
        ariaLabel="Диалог"
        onClose={onClose}
        testId="dialog"
        footer={
          <>
            <Button>Первая</Button>
            <Button>Вторая</Button>
          </>
        }
      >
        <input aria-label="Поле" />
      </Dialog>,
    );
    const first = screen.getByLabelText("Поле");
    const last = screen.getByRole("button", { name: "Вторая" });
    last.focus();
    await user.tab();
    expect(first).toHaveFocus();
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(last).toHaveFocus();
  });
});

describe("Dialog — ширина lg", () => {
  it("маппит width=lg на класс .lg (ряды из нескольких действий)", () => {
    render(
      <Dialog
        ariaLabel="test"
        title="test"
        testId="dialog-lg"
        width="lg"
        onClose={() => {}}
        footer={null}
      >
        <p>content</p>
      </Dialog>,
    );
    expect(screen.getByTestId("dialog-lg").className).toContain("_lg_");
  });
});
