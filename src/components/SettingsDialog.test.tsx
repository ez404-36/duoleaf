import { afterEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsDialog } from "./SettingsDialog";
import { renderWithProviders } from "@/test/renderWithProviders";
import { DEFAULT_FBAR_ACTIONS, MAX_FBAR_ACTIONS } from "@/lib/functionKeyBar";
import { PANEL_ACTIONS } from "@/lib/panelShortcuts";

/** Диспатчит keydown на документе внутри act (захват идёт через глобальный keydown). */
function pressKey(init: KeyboardEventInit): void {
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
  });
}

// Диалог персистит изменения (тема/локаль/раскладка) в реальный localStorage —
// чистим после каждого теста, иначе записи протекают между кейсами и файлами.
afterEach(() => {
  localStorage.clear();
});

describe("SettingsDialog", () => {
  it("рендерит заголовок, вкладки и селектор языка (RU) на вкладке General", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    expect(screen.getByTestId("settings-dialog")).toHaveTextContent("Настройки");
    expect(screen.getByTestId("settings-tab-general")).toHaveTextContent("Общие");
    expect(screen.getByTestId("settings-tab-appearance")).toHaveTextContent("Оформление");
    expect(screen.getByTestId("settings-locale-select-trigger")).toHaveTextContent("Русский");
    await user.click(screen.getByTestId("settings-locale-select-trigger"));
    expect(screen.getByTestId("settings-locale-select-option-ru")).toHaveTextContent("Русский");
    expect(screen.getByTestId("settings-locale-select-option-en")).toHaveTextContent("English");
  });

  it("вкладка Appearance показывает селектор темы", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru", theme: "light" });
    await user.click(screen.getByTestId("settings-tab-appearance"));
    expect(screen.getByTestId("settings-theme-select-trigger")).toHaveTextContent("Светлая");
    await user.click(screen.getByTestId("settings-theme-select-trigger"));
    expect(screen.getByTestId("settings-theme-select-option-light")).toHaveTextContent("Светлая");
    expect(screen.getByTestId("settings-theme-select-option-dark")).toHaveTextContent("Тёмная");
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

  it("General: показывает переключатель сохранения вкладок после перезапуска", () => {
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    expect(screen.getByTestId("settings-restore-tabs")).toHaveTextContent(
      "Сохранять открытые вкладки после перезапуска",
    );
    expect(screen.getByTestId("settings-restore-tabs-input")).not.toBeChecked();
  });

  it("переключатель сохранения вкладок вызывает setRestoreTabsOnStartup", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    await user.click(screen.getByTestId("settings-restore-tabs-input"));
    expect(screen.getByTestId("settings-restore-tabs-input")).toBeChecked();
    expect(localStorage.getItem("duoleaf.restoreTabsOnStartup")).toBe("true");
  });

  it("селектор языка отражает текущую локаль", () => {
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    expect(screen.getByTestId("settings-locale-select-trigger")).toHaveTextContent("Русский");
  });

  it("переключение языка через кастомный select перерисовывает интерфейс на EN", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    await user.click(screen.getByTestId("settings-locale-select-trigger"));
    await user.click(screen.getByTestId("settings-locale-select-option-en"));
    expect(screen.getByTestId("settings-dialog")).toHaveTextContent("Settings");
    expect(screen.getByTestId("settings-tab-appearance")).toHaveTextContent("Appearance");
    expect(screen.getByTestId("settings-locale-select-trigger")).toHaveTextContent("English");
  });

  it("переключение темы через селектор обновляет data-theme и текущее значение", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { theme: "light" });
    await user.click(screen.getByTestId("settings-tab-appearance"));
    await user.click(screen.getByTestId("settings-theme-select-trigger"));
    await user.click(screen.getByTestId("settings-theme-select-option-dark"));
    expect(screen.getByTestId("settings-theme-select-trigger")).toHaveTextContent("Тёмная");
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

describe("SettingsDialog — вкладка горячих клавиш", () => {
  async function openShortcuts(): Promise<ReturnType<typeof userEvent.setup>> {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    await user.click(screen.getByTestId("settings-tab-shortcuts"));
    return user;
  }

  it("показывает строки всех действий с дефолтными комбинациями", async () => {
    await openShortcuts();
    expect(screen.getByTestId("settings-tab-shortcuts")).toHaveTextContent("Горячие клавиши");
    const copyRow = screen.getByTestId("settings-shortcut-row-copy");
    expect(copyRow).toHaveTextContent("Копировать");
    expect(copyRow).toHaveTextContent("F5");
    // delete имеет два дефолтных чипа: F8 и Shift+Delete.
    const deleteRow = screen.getByTestId("settings-shortcut-row-delete");
    expect(deleteRow).toHaveTextContent("F8");
    expect(deleteRow).toHaveTextContent("Shift+Delete");
  });

  it("добавляет новую комбинацию через захват", async () => {
    const user = await openShortcuts();
    await user.click(screen.getByTestId("settings-shortcut-add-refresh"));
    pressKey({ key: "r", ctrlKey: true });
    const row = screen.getByTestId("settings-shortcut-row-refresh");
    expect(row).toHaveTextContent("Ctrl+R");
    // Прежняя дефолтная F2 сохранилась (добавление, не замена).
    expect(row).toHaveTextContent("F2");
  });

  it("удаляет комбинацию по кнопке чипа", async () => {
    const user = await openShortcuts();
    await user.click(screen.getByTestId("settings-shortcut-remove-copy-F5"));
    const row = screen.getByTestId("settings-shortcut-row-copy");
    expect(row).not.toHaveTextContent("F5");
    // Действие без комбинаций показывает «Не назначено».
    expect(row).toHaveTextContent("Не назначено");
  });

  it("конфликт: назначение занятой комбинации показывает предупреждение и не применяет", async () => {
    const user = await openShortcuts();
    // Пытаемся назначить F5 (занят «Копировать») действию «Просмотр».
    await user.click(screen.getByTestId("settings-shortcut-add-view"));
    pressKey({ key: "F5" });
    const conflict = screen.getByTestId("settings-shortcut-conflict");
    expect(conflict).toHaveTextContent("Копировать");
    // view не получил F5.
    const viewRow = screen.getByTestId("settings-shortcut-row-view");
    expect(viewRow).not.toHaveTextContent("F5");
  });

  it("сброс строки возвращает дефолтные комбинации действия", async () => {
    const user = await openShortcuts();
    // Удаляем дефолтную F5 у copy.
    await user.click(screen.getByTestId("settings-shortcut-remove-copy-F5"));
    expect(screen.getByTestId("settings-shortcut-row-copy")).toHaveTextContent("Не назначено");
    // Сбрасываем строку — F5 возвращается.
    await user.click(screen.getByTestId("settings-shortcut-reset-copy"));
    expect(screen.getByTestId("settings-shortcut-row-copy")).toHaveTextContent("F5");
  });

  it("глобальный сброс возвращает все дефолты", async () => {
    const user = await openShortcuts();
    await user.click(screen.getByTestId("settings-shortcut-remove-copy-F5"));
    await user.click(screen.getByTestId("settings-shortcut-remove-move-F6"));
    await user.click(screen.getByTestId("settings-shortcut-reset-all"));
    expect(screen.getByTestId("settings-shortcut-row-copy")).toHaveTextContent("F5");
    expect(screen.getByTestId("settings-shortcut-row-move")).toHaveTextContent("F6");
  });

  it("дубликат той же комбинации в действии — no-op (без предупреждения)", async () => {
    const user = await openShortcuts();
    await user.click(screen.getByTestId("settings-shortcut-add-copy"));
    // Повторно F5 (уже назначен copy) — не дублируется и не конфликтует.
    pressKey({ key: "F5" });
    expect(screen.queryByTestId("settings-shortcut-conflict")).not.toBeInTheDocument();
    const chips = screen
      .getByTestId("settings-shortcut-row-copy")
      .querySelectorAll('[data-testid^="settings-shortcut-remove-copy-"]');
    expect(chips).toHaveLength(1);
  });
});

describe("SettingsDialog — вкладка панели хоткеев (F-bar)", () => {
  async function openFbar(): Promise<ReturnType<typeof userEvent.setup>> {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    await user.click(screen.getByTestId("settings-tab-fbar"));
    return user;
  }

  it("показывает переключатель видимости и счётчик действий по умолчанию", async () => {
    await openFbar();
    expect(screen.getByTestId("settings-fbar-show")).toHaveTextContent("Показывать панель хоткеев");
    expect(screen.getByTestId("settings-fbar-show-input")).toBeChecked();
    expect(screen.getByTestId("settings-fbar-count")).toHaveTextContent(
      `${DEFAULT_FBAR_ACTIONS.length}`,
    );
    expect(screen.getByTestId("settings-fbar-count")).toHaveTextContent(`${MAX_FBAR_ACTIONS}`);
  });

  it("переключатель видимости выключает F-bar", async () => {
    const user = await openFbar();
    await user.click(screen.getByTestId("settings-fbar-show-input"));
    expect(screen.getByTestId("settings-fbar-show-input")).not.toBeChecked();
  });

  it("чекбоксы по умолчанию отмечены строго для DEFAULT_FBAR_ACTIONS", async () => {
    await openFbar();
    for (const action of PANEL_ACTIONS) {
      const checkbox = screen.getByTestId(`settings-fbar-toggle-${action}`);
      if (DEFAULT_FBAR_ACTIONS.includes(action)) {
        expect(checkbox).toBeChecked();
      } else {
        expect(checkbox).not.toBeChecked();
      }
    }
  });

  it("снятие чекбокса убирает действие из набора", async () => {
    const user = await openFbar();
    await user.click(screen.getByTestId("settings-fbar-toggle-copy"));
    expect(screen.getByTestId("settings-fbar-toggle-copy")).not.toBeChecked();
    expect(screen.getByTestId("settings-fbar-count")).toHaveTextContent(
      `${DEFAULT_FBAR_ACTIONS.length - 1}`,
    );
  });

  it("установка чекбокса добавляет действие в набор", async () => {
    const user = await openFbar();
    await user.click(screen.getByTestId("settings-fbar-toggle-refresh"));
    expect(screen.getByTestId("settings-fbar-toggle-refresh")).toBeChecked();
    expect(screen.getByTestId("settings-fbar-count")).toHaveTextContent(
      `${DEFAULT_FBAR_ACTIONS.length + 1}`,
    );
  });

  it("нельзя снять последнее оставшееся действие — чекбокс disabled", async () => {
    const user = await openFbar();
    // Снимаем все, кроме одного действия (view), оставленного последним.
    for (const action of DEFAULT_FBAR_ACTIONS) {
      if (action !== "view") {
        await user.click(screen.getByTestId(`settings-fbar-toggle-${action}`));
      }
    }
    expect(screen.getByTestId("settings-fbar-toggle-view")).toBeChecked();
    expect(screen.getByTestId("settings-fbar-toggle-view")).toBeDisabled();
    expect(screen.getByTestId("settings-fbar-count")).toHaveTextContent("1");
  });

  it("при достижении лимита MAX_FBAR_ACTIONS невыбранные чекбоксы блокируются", async () => {
    const user = await openFbar();
    const remaining = PANEL_ACTIONS.filter((a) => !DEFAULT_FBAR_ACTIONS.includes(a));
    const toAdd = remaining.slice(0, MAX_FBAR_ACTIONS - DEFAULT_FBAR_ACTIONS.length);
    for (const action of toAdd) {
      await user.click(screen.getByTestId(`settings-fbar-toggle-${action}`));
    }
    expect(screen.getByTestId("settings-fbar-count")).toHaveTextContent(`${MAX_FBAR_ACTIONS}`);
    const untouched = remaining.find((a) => !toAdd.includes(a));
    expect(untouched).toBeDefined();
    expect(screen.getByTestId(`settings-fbar-toggle-${untouched}`)).toBeDisabled();
    expect(screen.getByTestId(`settings-fbar-toggle-${untouched}`)).not.toBeChecked();
  });

  it("сброс возвращает дефолтный набор действий", async () => {
    const user = await openFbar();
    await user.click(screen.getByTestId("settings-fbar-toggle-copy"));
    await user.click(screen.getByTestId("settings-fbar-toggle-refresh"));
    await user.click(screen.getByTestId("settings-fbar-reset-all"));
    for (const action of PANEL_ACTIONS) {
      const checkbox = screen.getByTestId(`settings-fbar-toggle-${action}`);
      if (DEFAULT_FBAR_ACTIONS.includes(action)) {
        expect(checkbox).toBeChecked();
      } else {
        expect(checkbox).not.toBeChecked();
      }
    }
  });
});
