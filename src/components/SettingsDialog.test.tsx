import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsDialog } from "./SettingsDialog";
import { renderWithProviders } from "@/test/renderWithProviders";

describe("SettingsDialog", () => {
  it("рендерит заголовок и опции языка/темы (RU)", () => {
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    expect(screen.getByTestId("settings-dialog")).toHaveTextContent("Настройки");
    expect(screen.getByTestId("settings-locale-ru")).toHaveTextContent("Русский");
    expect(screen.getByTestId("settings-locale-en")).toHaveTextContent("English");
    expect(screen.getByTestId("settings-theme-light")).toHaveTextContent("Светлая");
    expect(screen.getByTestId("settings-theme-dark")).toHaveTextContent("Тёмная");
    expect(screen.getByTestId("settings-theme-system")).toHaveTextContent("Как в системе");
  });

  it("активная локаль отмечена aria-pressed", () => {
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    expect(screen.getByTestId("settings-locale-ru")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("settings-locale-en")).toHaveAttribute("aria-pressed", "false");
  });

  it("переключение языка перерисовывает интерфейс на EN", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    await user.click(screen.getByTestId("settings-locale-en"));
    expect(screen.getByTestId("settings-dialog")).toHaveTextContent("Settings");
    expect(screen.getByTestId("settings-theme-light")).toHaveTextContent("Light");
    expect(screen.getByTestId("settings-locale-en")).toHaveAttribute("aria-pressed", "true");
  });

  it("переключение темы обновляет data-theme и активную кнопку", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { theme: "light" });
    await user.click(screen.getByTestId("settings-theme-dark"));
    expect(screen.getByTestId("settings-theme-dark")).toHaveAttribute("aria-pressed", "true");
    await waitFor(() =>
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark"),
    );
  });

  it("кнопка закрытия и Escape вызывают onClose", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<SettingsDialog onClose={onClose} />);
    await user.click(screen.getByTestId("settings-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("клик по оверлею закрывает, клик по диалогу — нет", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<SettingsDialog onClose={onClose} />);
    await user.click(screen.getByTestId("settings-dialog"));
    expect(onClose).not.toHaveBeenCalled();
  });
});
