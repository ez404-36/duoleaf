import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsProvider } from "./SettingsProvider";
import { useSettings } from "./useSettings";
import { DEFAULT_KEYMAP, formatCombo } from "@/lib/keymap";
import { DEFAULT_FBAR_ACTIONS, MAX_FBAR_ACTIONS } from "@/lib/functionKeyBar";
import { PANEL_ACTIONS } from "@/lib/panelShortcuts";
import type { PanelAction } from "@/lib/panelShortcuts";

// Мутаторы провайдера персистят в реальный jsdom-localStorage — чистим после
// каждого теста, чтобы записи не протекали в другие файлы (порядок-зависимая
// флакость: тест, читающий дефолты, видел бы чужую сохранённую раскладку).
afterEach(() => {
  localStorage.clear();
});

/** Пробник, отображающий значения контекста и управляющий ими. */
function Probe(): React.JSX.Element {
  const {
    locale,
    theme,
    viewMode,
    showHidden,
    foldersFirst,
    t,
    setLocale,
    setTheme,
    setViewMode,
    setShowHidden,
    setFoldersFirst,
  } = useSettings();
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <span data-testid="theme">{theme}</span>
      <span data-testid="view-mode">{viewMode}</span>
      <span data-testid="show-hidden">{String(showHidden)}</span>
      <span data-testid="folders-first">{String(foldersFirst)}</span>
      <span data-testid="translated">{t("app.status.ready")}</span>
      <button type="button" data-testid="to-en" onClick={() => setLocale("en")}>
        en
      </button>
      <button type="button" data-testid="to-dark" onClick={() => setTheme("dark")}>
        dark
      </button>
      <button type="button" data-testid="to-tree" onClick={() => setViewMode("tree")}>
        tree
      </button>
      <button
        type="button"
        data-testid="toggle-show-hidden"
        onClick={() => setShowHidden(!showHidden)}
      >
        toggle-show-hidden
      </button>
      <button
        type="button"
        data-testid="toggle-folders-first"
        onClick={() => setFoldersFirst(!foldersFirst)}
      >
        toggle-folders-first
      </button>
    </div>
  );
}

describe("SettingsProvider", () => {
  it("предоставляет начальные значения и перевод", () => {
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light">
        <Probe />
      </SettingsProvider>,
    );
    expect(screen.getByTestId("locale")).toHaveTextContent("ru");
    expect(screen.getByTestId("theme")).toHaveTextContent("light");
    expect(screen.getByTestId("translated")).toHaveTextContent("Готово");
  });

  it("смена локали меняет перевод", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light">
        <Probe />
      </SettingsProvider>,
    );
    await user.click(screen.getByTestId("to-en"));
    expect(screen.getByTestId("locale")).toHaveTextContent("en");
    expect(screen.getByTestId("translated")).toHaveTextContent("Ready");
  });

  it("применяет data-theme к корню документа", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light">
        <Probe />
      </SettingsProvider>,
    );
    await waitFor(() =>
      expect(document.documentElement.getAttribute("data-theme")).toBe("light"),
    );
    await user.click(screen.getByTestId("to-dark"));
    await waitFor(() =>
      expect(document.documentElement.getAttribute("data-theme")).toBe("dark"),
    );
  });

  it("устанавливает lang на корне документа", async () => {
    render(
      <SettingsProvider initialLocale="en" initialTheme="light">
        <Probe />
      </SettingsProvider>,
    );
    await waitFor(() => expect(document.documentElement.getAttribute("lang")).toBe("en"));
  });

  it("предоставляет режим отображения по умолчанию и позволяет его менять", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light">
        <Probe />
      </SettingsProvider>,
    );
    expect(screen.getByTestId("view-mode")).toHaveTextContent("list");
    await user.click(screen.getByTestId("to-tree"));
    expect(screen.getByTestId("view-mode")).toHaveTextContent("tree");
  });

  it("уважает initialViewMode", () => {
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light" initialViewMode="tilesLarge">
        <Probe />
      </SettingsProvider>,
    );
    expect(screen.getByTestId("view-mode")).toHaveTextContent("tilesLarge");
  });

  it("предоставляет дефолты showHidden/foldersFirst и позволяет их менять", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light">
        <Probe />
      </SettingsProvider>,
    );
    expect(screen.getByTestId("show-hidden")).toHaveTextContent("false");
    expect(screen.getByTestId("folders-first")).toHaveTextContent("true");
    await user.click(screen.getByTestId("toggle-show-hidden"));
    expect(screen.getByTestId("show-hidden")).toHaveTextContent("true");
    await user.click(screen.getByTestId("toggle-folders-first"));
    expect(screen.getByTestId("folders-first")).toHaveTextContent("false");
  });

  it("уважает initialShowHidden/initialFoldersFirst", () => {
    render(
      <SettingsProvider
        initialLocale="ru"
        initialTheme="light"
        initialShowHidden={true}
        initialFoldersFirst={false}
      >
        <Probe />
      </SettingsProvider>,
    );
    expect(screen.getByTestId("show-hidden")).toHaveTextContent("true");
    expect(screen.getByTestId("folders-first")).toHaveTextContent("false");
  });

  it("useSettings вне провайдера бросает", () => {
    // Подавляем ожидаемый вывод ошибки React о падении рендера.
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow("SettingsProvider");
    spy.mockRestore();
  });
});

/** Пробник настройки «Сохранять открытые вкладки после перезапуска». */
function RestoreTabsProbe(): React.JSX.Element {
  const { restoreTabsOnStartup, setRestoreTabsOnStartup } = useSettings();
  return (
    <div>
      <span data-testid="restore-tabs">{String(restoreTabsOnStartup)}</span>
      <button
        type="button"
        data-testid="toggle-restore-tabs"
        onClick={() => setRestoreTabsOnStartup(!restoreTabsOnStartup)}
      >
        toggle
      </button>
    </div>
  );
}

describe("SettingsProvider — сохранение вкладок после перезапуска", () => {
  it("дефолт — выключено", () => {
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light">
        <RestoreTabsProbe />
      </SettingsProvider>,
    );
    expect(screen.getByTestId("restore-tabs")).toHaveTextContent("false");
  });

  it("уважает initialRestoreTabsOnStartup", () => {
    render(
      <SettingsProvider
        initialLocale="ru"
        initialTheme="light"
        initialRestoreTabsOnStartup={true}
      >
        <RestoreTabsProbe />
      </SettingsProvider>,
    );
    expect(screen.getByTestId("restore-tabs")).toHaveTextContent("true");
  });

  it("setRestoreTabsOnStartup переключает и персистит значение", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light">
        <RestoreTabsProbe />
      </SettingsProvider>,
    );
    await user.click(screen.getByTestId("toggle-restore-tabs"));
    expect(screen.getByTestId("restore-tabs")).toHaveTextContent("true");
    expect(localStorage.getItem("duoleaf.restoreTabsOnStartup")).toBe("true");
  });

  it("выключение стирает сохранённые сессии вкладок ОБЕИХ панелей", async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      "duoleaf.session.left",
      JSON.stringify({
        tabs: [{ source: { kind: "local" }, path: "/home", pinned: false }],
        activeIndex: 0,
      }),
    );
    localStorage.setItem(
      "duoleaf.session.right",
      JSON.stringify({
        tabs: [{ source: { kind: "local" }, path: "/tmp", pinned: false }],
        activeIndex: 0,
      }),
    );
    render(
      <SettingsProvider
        initialLocale="ru"
        initialTheme="light"
        initialRestoreTabsOnStartup={true}
      >
        <RestoreTabsProbe />
      </SettingsProvider>,
    );
    await user.click(screen.getByTestId("toggle-restore-tabs"));
    expect(screen.getByTestId("restore-tabs")).toHaveTextContent("false");
    expect(localStorage.getItem("duoleaf.session.left")).toBeNull();
    expect(localStorage.getItem("duoleaf.session.right")).toBeNull();
  });

  it("включение НЕ стирает сохранённые сессии (они появляются только при последующем сохранении)", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light">
        <RestoreTabsProbe />
      </SettingsProvider>,
    );
    await user.click(screen.getByTestId("toggle-restore-tabs"));
    expect(screen.getByTestId("restore-tabs")).toHaveTextContent("true");
    // Включение само по себе не должно бросать/трогать localStorage сессий —
    // только флаг настройки.
    expect(localStorage.getItem("duoleaf.session.left")).toBeNull();
  });
});

/** Пробник раскладки: отображает комбинации copy и управляет ими. */
function KeymapProbe(): React.JSX.Element {
  const { keymap, setActionCombos, resetActionKeymap, resetKeymap } = useSettings();
  return (
    <div>
      <span data-testid="copy-combos">{keymap.copy.map(formatCombo).join(",")}</span>
      <span data-testid="view-combos">{keymap.view.map(formatCombo).join(",")}</span>
      <button
        type="button"
        data-testid="set-copy"
        onClick={() => setActionCombos("copy", [{ key: "c", alt: true, shift: false, ctrl: false }])}
      >
        set
      </button>
      <button type="button" data-testid="reset-copy" onClick={() => resetActionKeymap("copy")}>
        reset-copy
      </button>
      <button type="button" data-testid="reset-all" onClick={() => resetKeymap()}>
        reset-all
      </button>
    </div>
  );
}

const DEFAULT_TOGGLE_TARGETS: readonly PanelAction[] = ["view", "refresh"];

/** Пробник F-bar: отображает видимость и список действий, управляет ими. */
function FbarProbe({
  toggleTargets = DEFAULT_TOGGLE_TARGETS,
}: {
  toggleTargets?: readonly PanelAction[];
}): React.JSX.Element {
  const {
    showFunctionKeyBar,
    setShowFunctionKeyBar,
    functionKeyBarActions,
    toggleFunctionKeyBarAction,
    reorderFunctionKeyBarActions,
    resetFunctionKeyBarActions,
  } = useSettings();
  return (
    <div>
      <span data-testid="fbar-show">{String(showFunctionKeyBar)}</span>
      <span data-testid="fbar-actions">{functionKeyBarActions.join(",")}</span>
      <button
        type="button"
        data-testid="fbar-reorder-first-last"
        onClick={() => reorderFunctionKeyBarActions(0, functionKeyBarActions.length - 1)}
      >
        reorder-first-last
      </button>
      <button
        type="button"
        data-testid="fbar-reorder-invalid"
        onClick={() => reorderFunctionKeyBarActions(0, 99)}
      >
        reorder-invalid
      </button>
      <button
        type="button"
        data-testid="fbar-toggle-show"
        onClick={() => setShowFunctionKeyBar(!showFunctionKeyBar)}
      >
        toggle-show
      </button>
      {toggleTargets.map((action) => (
        <button
          key={action}
          type="button"
          data-testid={`fbar-toggle-${action}`}
          onClick={() => toggleFunctionKeyBarAction(action)}
        >
          toggle-{action}
        </button>
      ))}
      <button type="button" data-testid="fbar-reset" onClick={() => resetFunctionKeyBarActions()}>
        reset
      </button>
    </div>
  );
}

describe("SettingsProvider — панель хоткеев (F-bar)", () => {
  it("дефолтная видимость и набор действий доступны в контексте", () => {
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light">
        <FbarProbe />
      </SettingsProvider>,
    );
    expect(screen.getByTestId("fbar-show")).toHaveTextContent("true");
    expect(screen.getByTestId("fbar-actions")).toHaveTextContent(
      DEFAULT_FBAR_ACTIONS.join(","),
    );
  });

  it("уважает initialShowFunctionKeyBar/initialFunctionKeyBarActions", () => {
    render(
      <SettingsProvider
        initialLocale="ru"
        initialTheme="light"
        initialShowFunctionKeyBar={false}
        initialFunctionKeyBarActions={["refresh", "search"]}
      >
        <FbarProbe />
      </SettingsProvider>,
    );
    expect(screen.getByTestId("fbar-show")).toHaveTextContent("false");
    expect(screen.getByTestId("fbar-actions")).toHaveTextContent("refresh,search");
  });

  it("setShowFunctionKeyBar переключает и персистит видимость", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light">
        <FbarProbe />
      </SettingsProvider>,
    );
    await user.click(screen.getByTestId("fbar-toggle-show"));
    expect(screen.getByTestId("fbar-show")).toHaveTextContent("false");
    expect(localStorage.getItem("duoleaf.showFunctionKeyBar")).toBe("false");
  });

  it("toggleFunctionKeyBarAction добавляет/убирает действие", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light">
        <FbarProbe />
      </SettingsProvider>,
    );
    await user.click(screen.getByTestId("fbar-toggle-refresh"));
    expect(screen.getByTestId("fbar-actions")).toHaveTextContent("refresh");
    await user.click(screen.getByTestId("fbar-toggle-refresh"));
    expect(screen.getByTestId("fbar-actions")).not.toHaveTextContent("refresh");
  });

  it("добавленное действие дописывается в конец, не меняя порядок остальных", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider
        initialLocale="ru"
        initialTheme="light"
        initialFunctionKeyBarActions={["delete", "copy"]}
      >
        <FbarProbe />
      </SettingsProvider>,
    );
    // "view" первое в PANEL_ACTIONS, но должно встать в конец пользовательского списка.
    await user.click(screen.getByTestId("fbar-toggle-view"));
    expect(screen.getByTestId("fbar-actions")).toHaveTextContent("delete,copy,view");
  });

  it("reorderFunctionKeyBarActions переставляет действие и персистит порядок", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider
        initialLocale="ru"
        initialTheme="light"
        initialFunctionKeyBarActions={["view", "copy", "delete"]}
      >
        <FbarProbe />
      </SettingsProvider>,
    );
    await user.click(screen.getByTestId("fbar-reorder-first-last"));
    expect(screen.getByTestId("fbar-actions")).toHaveTextContent("copy,delete,view");
    // Порядок должен пережить перезапуск — проверяем сам факт записи в хранилище.
    expect(JSON.parse(localStorage.getItem("duoleaf.functionKeyBarActions")!)).toEqual([
      "copy",
      "delete",
      "view",
    ]);
  });

  it("реордер с некорректным индексом — no-op", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider
        initialLocale="ru"
        initialTheme="light"
        initialFunctionKeyBarActions={["view", "copy", "delete"]}
      >
        <FbarProbe />
      </SettingsProvider>,
    );
    await user.click(screen.getByTestId("fbar-reorder-invalid"));
    expect(screen.getByTestId("fbar-actions")).toHaveTextContent("view,copy,delete");
  });

  it("не убирает последнее оставшееся действие", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider
        initialLocale="ru"
        initialTheme="light"
        initialFunctionKeyBarActions={["view"]}
      >
        <FbarProbe />
      </SettingsProvider>,
    );
    await user.click(screen.getByTestId("fbar-toggle-view"));
    expect(screen.getByTestId("fbar-actions")).toHaveTextContent("view");
  });

  it("не добавляет действие сверх MAX_FBAR_ACTIONS", async () => {
    const user = userEvent.setup();
    const full = PANEL_ACTIONS.slice(0, MAX_FBAR_ACTIONS);
    const extra = PANEL_ACTIONS.find((a) => !full.includes(a))!;
    render(
      <SettingsProvider
        initialLocale="ru"
        initialTheme="light"
        initialFunctionKeyBarActions={full}
      >
        <FbarProbe toggleTargets={[extra]} />
      </SettingsProvider>,
    );
    expect(screen.getByTestId("fbar-actions")).toHaveTextContent(full.join(","));
    expect(full).toHaveLength(MAX_FBAR_ACTIONS);
    // Попытка добавить действие сверх лимита — no-op, набор не меняется.
    await user.click(screen.getByTestId(`fbar-toggle-${extra}`));
    expect(screen.getByTestId("fbar-actions")).toHaveTextContent(full.join(","));
    expect(screen.getByTestId("fbar-actions")).not.toHaveTextContent(extra);
  });

  it("resetFunctionKeyBarActions возвращает дефолтный набор", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider
        initialLocale="ru"
        initialTheme="light"
        initialFunctionKeyBarActions={["refresh", "search"]}
      >
        <FbarProbe />
      </SettingsProvider>,
    );
    expect(screen.getByTestId("fbar-actions")).toHaveTextContent("refresh,search");
    await user.click(screen.getByTestId("fbar-reset"));
    expect(screen.getByTestId("fbar-actions")).toHaveTextContent(
      DEFAULT_FBAR_ACTIONS.join(","),
    );
  });
});

describe("SettingsProvider — раскладка горячих клавиш", () => {
  it("дефолтная раскладка доступна в контексте", () => {
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light">
        <KeymapProbe />
      </SettingsProvider>,
    );
    expect(screen.getByTestId("copy-combos")).toHaveTextContent("F5");
  });

  it("уважает initialKeymap", () => {
    const custom = {
      ...DEFAULT_KEYMAP,
      view: [{ key: "e", alt: false, shift: false, ctrl: true }],
    };
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light" initialKeymap={custom}>
        <KeymapProbe />
      </SettingsProvider>,
    );
    expect(screen.getByTestId("view-combos")).toHaveTextContent("Ctrl+E");
  });

  it("setActionCombos заменяет комбинации действия", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light">
        <KeymapProbe />
      </SettingsProvider>,
    );
    await user.click(screen.getByTestId("set-copy"));
    expect(screen.getByTestId("copy-combos")).toHaveTextContent("Alt+C");
    expect(screen.getByTestId("copy-combos")).not.toHaveTextContent("F5");
  });

  it("resetActionKeymap возвращает дефолт одной строки", async () => {
    const user = userEvent.setup();
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light">
        <KeymapProbe />
      </SettingsProvider>,
    );
    await user.click(screen.getByTestId("set-copy"));
    await user.click(screen.getByTestId("reset-copy"));
    expect(screen.getByTestId("copy-combos")).toHaveTextContent("F5");
  });

  it("resetKeymap возвращает всю раскладку к дефолту", async () => {
    const user = userEvent.setup();
    const custom = {
      ...DEFAULT_KEYMAP,
      copy: [{ key: "c", alt: true, shift: false, ctrl: false }],
    };
    render(
      <SettingsProvider initialLocale="ru" initialTheme="light" initialKeymap={custom}>
        <KeymapProbe />
      </SettingsProvider>,
    );
    expect(screen.getByTestId("copy-combos")).toHaveTextContent("Alt+C");
    await user.click(screen.getByTestId("reset-all"));
    expect(screen.getByTestId("copy-combos")).toHaveTextContent("F5");
  });
});
