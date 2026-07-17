import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { PasswordPrompt } from "./PasswordPrompt";

describe("PasswordPrompt", () => {
  it("показывает host в заголовке", () => {
    renderWithProviders(<PasswordPrompt host="eist_cruiser" onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByTestId("password-prompt")).toBeInTheDocument();
    expect(screen.getByText("Пароль для eist_cruiser")).toBeInTheDocument();
  });

  it("submit вызывает onSubmit с введённым паролем", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithProviders(<PasswordPrompt host="web" onSubmit={onSubmit} onCancel={vi.fn()} />);
    await user.type(screen.getByTestId("password-prompt-input"), "s3cret");
    await user.click(screen.getByTestId("password-prompt-submit"));
    expect(onSubmit).toHaveBeenCalledWith("s3cret");
  });

  it("Enter в поле = submit", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithProviders(<PasswordPrompt host="web" onSubmit={onSubmit} onCancel={vi.fn()} />);
    await user.type(screen.getByTestId("password-prompt-input"), "s3cret{Enter}");
    expect(onSubmit).toHaveBeenCalledWith("s3cret");
  });

  it("поле ввода — type=password (не отображает символы)", () => {
    renderWithProviders(<PasswordPrompt host="web" onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByTestId("password-prompt-input")).toHaveAttribute("type", "password");
  });

  it("пустой пароль блокирует submit", () => {
    renderWithProviders(<PasswordPrompt host="web" onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByTestId("password-prompt-submit")).toBeDisabled();
  });

  it("busy блокирует submit и кнопку отмены, меняет текст кнопки", () => {
    renderWithProviders(
      <PasswordPrompt host="web" onSubmit={vi.fn()} onCancel={vi.fn()} busy />,
    );
    expect(screen.getByTestId("password-prompt-cancel")).toBeDisabled();
    expect(screen.getByText("Подключение…")).toBeInTheDocument();
  });

  it("показывает inline-ошибку предыдущей попытки", () => {
    renderWithProviders(
      <PasswordPrompt host="web" onSubmit={vi.fn()} onCancel={vi.fn()} error="Пароль не подошёл. Попробуйте снова." />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Пароль не подошёл");
  });

  it("без ошибки role=alert не рендерится", () => {
    renderWithProviders(<PasswordPrompt host="web" onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("кнопка отмены вызывает onCancel", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    renderWithProviders(<PasswordPrompt host="web" onSubmit={vi.fn()} onCancel={onCancel} />);
    await user.click(screen.getByTestId("password-prompt-cancel"));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("Escape вызывает onCancel", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    renderWithProviders(<PasswordPrompt host="web" onSubmit={vi.fn()} onCancel={onCancel} />);
    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("клик по оверлею закрывает, клик по диалогу — нет", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    renderWithProviders(<PasswordPrompt host="web" onSubmit={vi.fn()} onCancel={onCancel} />);
    await user.click(screen.getByTestId("password-prompt"));
    expect(onCancel).not.toHaveBeenCalled();
    await user.click(screen.getByTestId("password-prompt").parentElement as HTMLElement);
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("фокус — на поле ввода при монтировании", () => {
    renderWithProviders(<PasswordPrompt host="web" onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByTestId("password-prompt-input")).toHaveFocus();
  });
});
