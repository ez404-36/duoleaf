import { describe, expect, it, vi } from "vitest";
import type { FormEvent } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Button } from "./Button";

describe("Button", () => {
  it("рендерит нативную кнопку с type=button по умолчанию", () => {
    render(<Button>Открыть</Button>);
    expect(screen.getByRole("button", { name: "Открыть" })).toHaveAttribute(
      "type",
      "button",
    );
  });

  it("передаёт onClick и работает с клавиатуры", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Создать</Button>);
    await user.tab();
    await user.keyboard("{Enter}");
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("disabled подавляет взаимодействие", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button disabled onClick={onClick}>Удалить</Button>);
    await user.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("не подменяет явно заданный type при отправке формы", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(event: FormEvent<HTMLFormElement>) => void>(
      (event) => event.preventDefault(),
    );
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit">Сохранить</Button>
      </form>,
    );
    await user.click(screen.getByRole("button"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
