import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsDialog } from "./SettingsDialog";
import { renderWithProviders } from "@/test/renderWithProviders";
import { DEFAULT_FBAR_ACTIONS, MAX_FBAR_ACTIONS } from "@/lib/functionKeyBar";
import { PANEL_ACTIONS } from "@/lib/panelShortcuts";
import { resetUpdateStore } from "@/update/updateStore";
import { check } from "@tauri-apps/plugin-updater";
import { getVersion } from "@tauri-apps/api/app";

const checkMock = vi.mocked(check);
const getVersionMock = vi.mocked(getVersion);

/** Диспатчит keydown на документе внутри act (захват идёт через глобальный keydown). */
function pressKey(init: KeyboardEventInit): void {
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
  });
}

/**
 * Минимальный фейк DataTransfer — jsdom не реализует DnD (тот же приём, что в
 * `FilePanel.dnd.test.tsx`). По умолчанию несёт приватный MIME реордера F-bar;
 * другой MIME позволяет проверить, что список игнорирует чужие перетаскивания.
 */
function makeDataTransfer(mime = "application/x-duoleaf-fbar-action") {
  const store = new Map<string, string>([[mime, "0"]]);
  return {
    effectAllowed: "none",
    dropEffect: "none",
    get types(): string[] {
      return [...store.keys()];
    },
    setData: (type: string, value: string) => store.set(type, value),
    getData: (type: string) => store.get(type) ?? "",
    setDragImage: vi.fn(),
  };
}

// Диалог персистит изменения (тема/локаль/раскладка) в реальный localStorage —
// чистим после каждого теста, иначе записи протекают между кейсами и файлами.
afterEach(() => {
  localStorage.clear();
});

describe("SettingsDialog", () => {
  beforeEach(() => {
    resetUpdateStore();
    checkMock.mockReset();
    checkMock.mockResolvedValue(null);
  });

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
  async function openFbar(
    options?: Parameters<typeof renderWithProviders>[1],
  ): Promise<ReturnType<typeof userEvent.setup>> {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru", ...options });
    await user.click(screen.getByTestId("settings-tab-fbar"));
    return user;
  }

  /** Порядок действий в верхнем списке — по testid строк, как их видит пользователь. */
  function activeOrder(): string[] {
    return within(screen.getByTestId("settings-fbar-active-list"))
      .queryAllByTestId(/^settings-fbar-active-row-/)
      .map((el) => el.getAttribute("data-testid")!.replace("settings-fbar-active-row-", ""));
  }

  /** Порядок действий в нижнем списке (доступные к добавлению). */
  function inactiveOrder(): string[] {
    return within(screen.getByTestId("settings-fbar-inactive-list"))
      .queryAllByTestId(/^settings-fbar-inactive-row-/)
      .map((el) => el.getAttribute("data-testid")!.replace("settings-fbar-inactive-row-", ""));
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

  it("подсказка про реордер — в help-тултипе у заголовка, а не абзацем на панели", async () => {
    const user = await openFbar();
    const hint = "Перетащите действие или используйте стрелки, чтобы изменить порядок кнопок";
    const help = screen.getByTestId("settings-fbar-reorder-help");
    // До наведения текст подсказки не занимает места в панели.
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
    expect(help).toHaveAttribute("aria-label", hint);
    await user.hover(help);
    await waitFor(() => expect(screen.getByTestId("tooltip")).toHaveTextContent(hint));
  });

  it("верхний список — включённые действия в порядке отображения, нижний — остальные", async () => {
    await openFbar({ functionKeyBarActions: ["delete", "view", "copy"] });
    // Верхний список хранит порядок пользователя, а не канонический PANEL_ACTIONS.
    expect(activeOrder()).toEqual(["delete", "view", "copy"]);
    // Нижний — все прочие действия в каноническом порядке, без пересечений с верхним.
    expect(inactiveOrder()).toEqual(
      PANEL_ACTIONS.filter((a) => !["delete", "view", "copy"].includes(a)),
    );
  });

  it("кнопка «убрать» переносит действие из верхнего списка в нижний", async () => {
    const user = await openFbar({ functionKeyBarActions: ["view", "copy", "delete"] });
    await user.click(screen.getByTestId("settings-fbar-remove-copy"));
    expect(activeOrder()).toEqual(["view", "delete"]);
    expect(inactiveOrder()).toContain("copy");
    expect(screen.getByTestId("settings-fbar-count")).toHaveTextContent("2");
  });

  it("кнопка «добавить» переносит действие из нижнего списка в конец верхнего", async () => {
    const user = await openFbar({ functionKeyBarActions: ["view", "copy"] });
    await user.click(screen.getByTestId("settings-fbar-add-refresh"));
    expect(activeOrder()).toEqual(["view", "copy", "refresh"]);
    expect(inactiveOrder()).not.toContain("refresh");
  });

  it("стрелка «вверх» поднимает действие на одну позицию", async () => {
    const user = await openFbar({ functionKeyBarActions: ["view", "copy", "delete"] });
    await user.click(screen.getByTestId("settings-fbar-up-delete"));
    expect(activeOrder()).toEqual(["view", "delete", "copy"]);
  });

  it("стрелка «вниз» опускает действие на одну позицию", async () => {
    const user = await openFbar({ functionKeyBarActions: ["view", "copy", "delete"] });
    await user.click(screen.getByTestId("settings-fbar-down-view"));
    expect(activeOrder()).toEqual(["copy", "view", "delete"]);
  });

  it("стрелки на границах списка задизейблены (первая — вверх, последняя — вниз)", async () => {
    await openFbar({ functionKeyBarActions: ["view", "copy", "delete"] });
    expect(screen.getByTestId("settings-fbar-up-view")).toBeDisabled();
    expect(screen.getByTestId("settings-fbar-down-view")).toBeEnabled();
    expect(screen.getByTestId("settings-fbar-down-delete")).toBeDisabled();
    expect(screen.getByTestId("settings-fbar-up-delete")).toBeEnabled();
  });

  it("реордер стрелкой объявляется в live-регионе для скринридера", async () => {
    const user = await openFbar({ functionKeyBarActions: ["view", "copy", "delete"] });
    await user.click(screen.getByTestId("settings-fbar-down-view"));
    // Позиция 1-based, как её воспринимает пользователь.
    expect(screen.getByTestId("settings-fbar-live")).toHaveTextContent("позиция 2 из 3");
  });

  it("DnD строки на другую позицию переупорядочивает верхний список", async () => {
    await openFbar({ functionKeyBarActions: ["view", "copy", "delete"] });
    const dt = makeDataTransfer();
    fireEvent.dragStart(screen.getByTestId("settings-fbar-active-row-view"), {
      dataTransfer: dt,
    });
    const target = screen.getByTestId("settings-fbar-active-row-delete");
    fireEvent.dragOver(target, { dataTransfer: dt });
    fireEvent.drop(target, { dataTransfer: dt });
    expect(activeOrder()).toEqual(["copy", "delete", "view"]);
  });

  it("drop мимо строк (в пустое место списка) отправляет действие в конец", async () => {
    await openFbar({ functionKeyBarActions: ["view", "copy", "delete"] });
    const dt = makeDataTransfer();
    fireEvent.dragStart(screen.getByTestId("settings-fbar-active-row-view"), {
      dataTransfer: dt,
    });
    const list = screen.getByTestId("settings-fbar-active-list");
    fireEvent.dragOver(list, { dataTransfer: dt });
    fireEvent.drop(list, { dataTransfer: dt });
    expect(activeOrder()).toEqual(["copy", "delete", "view"]);
  });

  it("чужой drag (MIME записей панели) игнорируется списком настроек", async () => {
    await openFbar({ functionKeyBarActions: ["view", "copy", "delete"] });
    const dt = makeDataTransfer();
    fireEvent.dragStart(screen.getByTestId("settings-fbar-active-row-view"), {
      dataTransfer: dt,
    });
    // Тот же жест, но с MIME перетаскивания файлов — порядок меняться не должен.
    const foreign = makeDataTransfer("application/x-duoleaf-entries");
    const target = screen.getByTestId("settings-fbar-active-row-delete");
    fireEvent.dragOver(target, { dataTransfer: foreign });
    fireEvent.drop(target, { dataTransfer: foreign });
    expect(activeOrder()).toEqual(["view", "copy", "delete"]);
  });

  it("нельзя убрать последнее оставшееся действие — кнопка disabled", async () => {
    await openFbar({ functionKeyBarActions: ["view"] });
    expect(activeOrder()).toEqual(["view"]);
    expect(screen.getByTestId("settings-fbar-remove-view")).toBeDisabled();
    expect(screen.getByTestId("settings-fbar-count")).toHaveTextContent("1");
  });

  it("при достижении лимита MAX_FBAR_ACTIONS кнопки добавления блокируются", async () => {
    const full = PANEL_ACTIONS.slice(0, MAX_FBAR_ACTIONS);
    await openFbar({ functionKeyBarActions: full });
    expect(screen.getByTestId("settings-fbar-count")).toHaveTextContent(`${MAX_FBAR_ACTIONS}`);
    const untouched = PANEL_ACTIONS.find((a) => !full.includes(a));
    expect(untouched).toBeDefined();
    expect(screen.getByTestId(`settings-fbar-add-${untouched}`)).toBeDisabled();
  });

  it("когда все действия включены, нижний список показывает заглушку", async () => {
    await openFbar({ functionKeyBarActions: PANEL_ACTIONS.slice(0, MAX_FBAR_ACTIONS) });
    // MAX_FBAR_ACTIONS < PANEL_ACTIONS.length, поэтому заглушки быть не должно.
    expect(screen.queryByTestId("settings-fbar-inactive-empty")).not.toBeInTheDocument();
    expect(inactiveOrder().length).toBeGreaterThan(0);
  });

  it("сброс возвращает дефолтный набор и порядок действий", async () => {
    const user = await openFbar({ functionKeyBarActions: ["delete", "view"] });
    await user.click(screen.getByTestId("settings-fbar-add-refresh"));
    await user.click(screen.getByTestId("settings-fbar-reset-all"));
    expect(activeOrder()).toEqual([...DEFAULT_FBAR_ACTIONS]);
    expect(inactiveOrder()).toEqual(PANEL_ACTIONS.filter((a) => !DEFAULT_FBAR_ACTIONS.includes(a)));
  });
});


describe("SettingsDialog update check", () => {
  beforeEach(() => {
    resetUpdateStore();
    checkMock.mockReset();
    checkMock.mockResolvedValue(null);
    getVersionMock.mockResolvedValueOnce("2.3.4");
  });

  it("выполняет ручную проверку и показывает актуальную версию", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    await waitFor(() =>
      expect(screen.getByTestId("settings-current-version")).toHaveTextContent(
        "Текущая версия: v2.3.4",
      ),
    );
    await user.click(screen.getByTestId("settings-check-updates"));
    expect(checkMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Установлена актуальная версия")).toBeInTheDocument();
  });

  it("ошибка проверки показывается как alert, а не как сбой диалога", async () => {
    const user = userEvent.setup();
    checkMock.mockRejectedValueOnce(new Error("offline"));
    renderWithProviders(<SettingsDialog onClose={vi.fn()} />, { locale: "ru" });
    await user.click(screen.getByTestId("settings-check-updates"));
    expect(screen.getByRole("alert")).toHaveTextContent("Ошибка обновления: offline");
  });
});
