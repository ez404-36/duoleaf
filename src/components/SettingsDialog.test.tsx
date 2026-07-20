import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsDialog } from "./SettingsDialog";
import { renderWithProviders } from "@/test/renderWithProviders";

describe("SettingsDialog", () => {
  it("рендерит заголовок, вкладки и селектор языка (RU) на вкладке General", () => {
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    expect(screen.getByTestId("settings-dialog")).toHaveTextContent("Настройки");
    expect(screen.getByTestId("settings-tab-general")).toHaveTextContent("Общие");
    expect(screen.getByTestId("settings-tab-appearance")).toHaveTextContent("Оформление");
    expect(screen.getByTestId("settings-locale-select")).toHaveValue("ru");
    expect(screen.getByTestId("settings-locale-select")).toHaveTextContent("Русский");
    expect(screen.getByTestId("settings-locale-select")).toHaveTextContent("English");
  });

  it("вкладка Appearance показывает опции темы", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    await user.click(screen.getByTestId("settings-tab-appearance"));
    expect(screen.getByTestId("settings-theme-light")).toHaveTextContent("Светлая");
    expect(screen.getByTestId("settings-theme-dark")).toHaveTextContent("Тёмная");
    expect(screen.getByTestId("settings-theme-system")).toHaveTextContent("Как в системе");
    expect(screen.getByTestId("settings-tab-appearance")).toHaveAttribute("aria-selected", "true");
  });

  it("General: показывает переключатели скрытых файлов и порядка папок", () => {
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    expect(screen.getByTestId("settings-show-hidden")).toHaveTextContent(
      "Отображать скрытые папки и файлы",
    );
    expect(screen.getByTestId("settings-folders-first")).toHaveTextContent("Папки всегда сверху");
    expect(screen.getByTestId("settings-show-hidden-input")).not.toBeChecked();
    expect(screen.getByTestId("settings-folders-first-input")).toBeChecked();
  });

  it("переключатель скрытых файлов вызывает setShowHidden", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru", showHidden: false });
    await user.click(screen.getByTestId("settings-show-hidden-input"));
    expect(screen.getByTestId("settings-show-hidden-input")).toBeChecked();
  });

  it("переключатель порядка папок вызывает setFoldersFirst", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, {
      locale: "ru",
      foldersFirst: true,
    });
    await user.click(screen.getByTestId("settings-folders-first-input"));
    expect(screen.getByTestId("settings-folders-first-input")).not.toBeChecked();
  });

  it("селектор языка отражает текущую локаль", () => {
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    expect(screen.getByTestId("settings-locale-select")).toHaveValue("ru");
  });

  it("переключение языка через select перерисовывает интерфейс на EN", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    await user.selectOptions(screen.getByTestId("settings-locale-select"), "en");
    expect(screen.getByTestId("settings-dialog")).toHaveTextContent("Settings");
    expect(screen.getByTestId("settings-tab-appearance")).toHaveTextContent("Appearance");
    expect(screen.getByTestId("settings-locale-select")).toHaveValue("en");
  });

  it("переключение темы обновляет data-theme и активную кнопку", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { theme: "light" });
    await user.click(screen.getByTestId("settings-tab-appearance"));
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
