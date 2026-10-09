import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TextField } from "./TextField";

describe("TextField", () => {
  it("связывает подпись с полем и принимает ввод", async () => {
    const user = userEvent.setup();
    render(<TextField label="Имя файла" testId="name-field" />);
    const input = screen.getByLabelText("Имя файла");
    await user.type(input, "report.txt");
    expect(input).toHaveValue("report.txt");
  });

  it("описание связано через aria-describedby", () => {
    render(
      <TextField
        label="Маска"
        description="Поддерживаются * и ?"
        testId="mask-field"
      />,
    );
    const input = screen.getByLabelText("Маска");
    const hint = screen.getByText("Поддерживаются * и ?");
    expect(input).toHaveAttribute("aria-describedby", hint.id);
    expect(input).toHaveAttribute("aria-invalid", "false");
  });

  it("ошибка заменяет описание и помечает поле aria-invalid", () => {
    render(
      <TextField
        label="Имя"
        description="Без слэшей"
        error="Имя не может быть пустым"
        testId="name-field"
      />,
    );
    const input = screen.getByLabelText("Имя");
    const error = screen.getByText("Имя не может быть пустым");
    expect(input).toHaveAttribute("aria-describedby", error.id);
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText("Без слэшей")).not.toBeInTheDocument();
  });

  it("передаёт стандартные свойства input", () => {
    render(
      <TextField
        label="Пароль"
        type="password"
        autoComplete="current-password"
        defaultValue="secret"
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByLabelText("Пароль")).toHaveAttribute("type", "password");
    expect(screen.getByLabelText("Пароль")).toHaveAttribute(
      "autocomplete",
      "current-password",
    );
  });
});
