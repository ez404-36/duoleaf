import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { DEFAULT_KEYMAP } from "@/lib/keymap";
import { PANEL_ACTIONS } from "@/lib/panelShortcuts";
import type { PanelAction } from "@/lib/panelShortcuts";
import { DEFAULT_FBAR_ACTIONS } from "@/lib/functionKeyBar";
import { FunctionKeyBar } from "./FunctionKeyBar";
import type { FunctionKeyActions } from "./FunctionKeyBar";

function makeActions(over?: Partial<FunctionKeyActions>): FunctionKeyActions {
  const base = {} as Record<PanelAction, () => void>;
  for (const action of PANEL_ACTIONS) {
    base[action] = vi.fn();
  }
  return { ...base, ...over };
}

describe("FunctionKeyBar", () => {
  it("рендерит ровно 6 кнопок F3/F4/F5/F6/F7/F8 (F4 — редактор) с дефолтным набором действий", () => {
    renderWithProviders(
      <FunctionKeyBar actions={makeActions()} activeActions={DEFAULT_FBAR_ACTIONS} hasTarget canModify />,
    );
    expect(screen.getByTestId("fkey-view")).toBeInTheDocument();
    // F4 (редактор) добавлен — см. фичу «встроенный текстовый редактор F4».
    expect(screen.getByTestId("fkey-edit")).toBeInTheDocument();
    expect(screen.getByTestId("fkey-copy")).toBeInTheDocument();
    expect(screen.getByTestId("fkey-move")).toBeInTheDocument();
    expect(screen.getByTestId("fkey-mkdir")).toBeInTheDocument();
    expect(screen.getByTestId("fkey-delete")).toBeInTheDocument();
    expect(screen.getByTestId("function-key-bar").querySelectorAll("button")).toHaveLength(6);
  });

  it("клик по каждой кнопке зовёт соответствующее действие", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    renderWithProviders(
      <FunctionKeyBar actions={actions} activeActions={DEFAULT_FBAR_ACTIONS} hasTarget canModify />,
    );
    await user.click(screen.getByTestId("fkey-view"));
    await user.click(screen.getByTestId("fkey-edit"));
    await user.click(screen.getByTestId("fkey-copy"));
    await user.click(screen.getByTestId("fkey-move"));
    await user.click(screen.getByTestId("fkey-mkdir"));
    await user.click(screen.getByTestId("fkey-delete"));
    expect(actions.view).toHaveBeenCalledTimes(1);
    expect(actions.edit).toHaveBeenCalledTimes(1);
    expect(actions.copy).toHaveBeenCalledTimes(1);
    expect(actions.move).toHaveBeenCalledTimes(1);
    expect(actions.mkdir).toHaveBeenCalledTimes(1);
    expect(actions.delete).toHaveBeenCalledTimes(1);
  });

  it("без цели view/copy/move/delete отключены, mkdir доступна", () => {
    renderWithProviders(
      <FunctionKeyBar
        actions={makeActions()}
        activeActions={DEFAULT_FBAR_ACTIONS}
        hasTarget={false}
        canModify
      />,
    );
    expect(screen.getByTestId("fkey-view")).toBeDisabled();
    expect(screen.getByTestId("fkey-copy")).toBeDisabled();
    expect(screen.getByTestId("fkey-move")).toBeDisabled();
    expect(screen.getByTestId("fkey-delete")).toBeDisabled();
    expect(screen.getByTestId("fkey-mkdir")).toBeEnabled();
  });

  it("mkdir работает даже без цели", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    renderWithProviders(
      <FunctionKeyBar
        actions={actions}
        activeActions={DEFAULT_FBAR_ACTIONS}
        hasTarget={false}
        canModify
      />,
    );
    await user.click(screen.getByTestId("fkey-mkdir"));
    expect(actions.mkdir).toHaveBeenCalledTimes(1);
  });

  it("с целью действия, требующие цель, включены", () => {
    renderWithProviders(
      <FunctionKeyBar actions={makeActions()} activeActions={DEFAULT_FBAR_ACTIONS} hasTarget canModify />,
    );
    expect(screen.getByTestId("fkey-view")).toBeEnabled();
    expect(screen.getByTestId("fkey-copy")).toBeEnabled();
    expect(screen.getByTestId("fkey-move")).toBeEnabled();
    expect(screen.getByTestId("fkey-delete")).toBeEnabled();
  });

  it("неподдерживаемая цель отключает «Просмотр» и «Редактировать», остальные доступны", () => {
    renderWithProviders(
      <FunctionKeyBar
        actions={makeActions()}
        activeActions={DEFAULT_FBAR_ACTIONS}
        hasTarget
        canViewTarget={false}
        canEditTarget={false}
        canModify
      />,
    );
    expect(screen.getByTestId("fkey-view")).toBeDisabled();
    expect(screen.getByTestId("fkey-edit")).toBeDisabled();
    expect(screen.getByTestId("fkey-copy")).toBeEnabled();
  });

  it("клик по disabled-кнопке (без цели) не зовёт действие", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    renderWithProviders(
      <FunctionKeyBar
        actions={actions}
        activeActions={DEFAULT_FBAR_ACTIONS}
        hasTarget={false}
        canModify
      />,
    );
    await user.click(screen.getByTestId("fkey-copy"));
    expect(actions.copy).not.toHaveBeenCalled();
  });

  it("метка кнопки — badge клавиши + локализованная подпись (RU)", () => {
    renderWithProviders(
      <FunctionKeyBar actions={makeActions()} activeActions={DEFAULT_FBAR_ACTIONS} hasTarget canModify />,
      { locale: "ru" },
    );
    expect(screen.getByTestId("fkey-copy")).toHaveAccessibleName("F5 — Копировать");
    expect(screen.getByTestId("fkey-mkdir")).toHaveAccessibleName("F7 — Создать папку");
    // Badge клавиши виден как текст.
    expect(screen.getByTestId("fkey-copy")).toHaveTextContent("F5");
    expect(screen.getByTestId("fkey-copy")).toHaveTextContent("Копировать");
  });

  it("подпись локализуется в EN, badge берётся из дефолтной раскладки", () => {
    renderWithProviders(
      <FunctionKeyBar actions={makeActions()} activeActions={DEFAULT_FBAR_ACTIONS} hasTarget canModify />,
      { locale: "en" },
    );
    expect(screen.getByTestId("fkey-copy")).toHaveAccessibleName("F5 — Copy");
    expect(screen.getByTestId("fkey-delete")).toHaveAccessibleName("F8 — Delete");
    expect(screen.getByTestId("fkey-view")).toHaveTextContent("F3");
  });

  it("badge отражает переназначенную комбинацию из keymap", () => {
    // copy переназначен на Ctrl+K — строка должна показывать новую клавишу,
    // а не захардкоженный F5 (суть бага «F-bar не обновляется»).
    const keymap = {
      ...DEFAULT_KEYMAP,
      copy: [{ key: "k", alt: false, shift: false, ctrl: true }],
    };
    renderWithProviders(
      <FunctionKeyBar actions={makeActions()} activeActions={DEFAULT_FBAR_ACTIONS} hasTarget canModify />,
      { locale: "ru", keymap },
    );
    expect(screen.getByTestId("fkey-copy")).toHaveTextContent("Ctrl+K");
    expect(screen.getByTestId("fkey-copy")).toHaveAccessibleName("Ctrl+K — Копировать");
    expect(screen.getByTestId("fkey-copy")).not.toHaveTextContent("F5");
    // Прочие действия не затронуты.
    expect(screen.getByTestId("fkey-move")).toHaveTextContent("F6");
  });

  it("для действия с несколькими комбинациями badge — первая назначенная", () => {
    // delete по умолчанию имеет F8 и Shift+Delete — badge показывает первую (F8).
    renderWithProviders(
      <FunctionKeyBar actions={makeActions()} activeActions={DEFAULT_FBAR_ACTIONS} hasTarget canModify />,
      { locale: "ru" },
    );
    expect(screen.getByTestId("fkey-delete")).toHaveTextContent("F8");
    expect(screen.getByTestId("fkey-delete")).not.toHaveTextContent("Shift+Delete");
  });

  it("отвязанное действие (нет комбинаций) показывает прочерк, кнопка кликабельна", async () => {
    const user = userEvent.setup();
    const actions = makeActions();
    // mkdir отвязан — badge = «—», но кнопка остаётся активной (клик работает).
    const keymap = { ...DEFAULT_KEYMAP, mkdir: [] };
    renderWithProviders(
      <FunctionKeyBar actions={actions} activeActions={DEFAULT_FBAR_ACTIONS} hasTarget canModify />,
      { locale: "ru", keymap },
    );
    expect(screen.getByTestId("fkey-mkdir")).toHaveTextContent("—");
    expect(screen.getByTestId("fkey-mkdir")).toBeEnabled();
    await user.click(screen.getByTestId("fkey-mkdir"));
    expect(actions.mkdir).toHaveBeenCalledTimes(1);
  });

  describe("настраиваемый набор действий", () => {
    it("рендерит кнопки строго по activeActions, в заданном порядке", () => {
      renderWithProviders(
        <FunctionKeyBar
          actions={makeActions()}
          activeActions={["refresh", "search", "selectAll"]}
          hasTarget
          canModify
        />,
        { locale: "ru" },
      );
      const buttons = screen
        .getByTestId("function-key-bar")
        .querySelectorAll("button");
      expect(buttons).toHaveLength(3);
      expect(screen.getByTestId("fkey-refresh")).toBeInTheDocument();
      expect(screen.getByTestId("fkey-search")).toBeInTheDocument();
      expect(screen.getByTestId("fkey-selectAll")).toBeInTheDocument();
      expect(screen.queryByTestId("fkey-view")).not.toBeInTheDocument();
    });

    it("одна активная кнопка — рендерится без ошибки", () => {
      renderWithProviders(
        <FunctionKeyBar actions={makeActions()} activeActions={["refresh"]} hasTarget canModify />,
      );
      expect(screen.getByTestId("function-key-bar").querySelectorAll("button")).toHaveLength(1);
    });

    it("действие без требования цели (refresh) кликабельно без hasTarget", async () => {
      const user = userEvent.setup();
      const actions = makeActions();
      renderWithProviders(
        <FunctionKeyBar
          actions={actions}
          activeActions={["refresh"]}
          hasTarget={false}
          canModify
        />,
      );
      await user.click(screen.getByTestId("fkey-refresh"));
      expect(actions.refresh).toHaveBeenCalledTimes(1);
    });

    it("действие, требующее цель (rename), отключено без hasTarget даже вне дефолтного набора", () => {
      renderWithProviders(
        <FunctionKeyBar
          actions={makeActions()}
          activeActions={["rename"]}
          hasTarget={false}
          canModify
        />,
      );
      expect(screen.getByTestId("fkey-rename")).toBeDisabled();
    });
  });

  describe("гейтинг по правам на запись (canModify)", () => {
    it("canModify=false дизейблит delete/trash/rename, но не view/copy/mkdir", () => {
      renderWithProviders(
        <FunctionKeyBar
          actions={makeActions()}
          activeActions={["view", "copy", "mkdir", "delete", "trash", "rename"]}
          hasTarget
          canModify={false}
        />,
      );
      expect(screen.getByTestId("fkey-delete")).toBeDisabled();
      expect(screen.getByTestId("fkey-trash")).toBeDisabled();
      expect(screen.getByTestId("fkey-rename")).toBeDisabled();
      expect(screen.getByTestId("fkey-view")).toBeEnabled();
      expect(screen.getByTestId("fkey-copy")).toBeEnabled();
      expect(screen.getByTestId("fkey-mkdir")).toBeEnabled();
    });

    it("canModify=false не трогает move/multiRename (вне скоупа гейтинга)", () => {
      // Move и Multi-Rename по решению пользователя не гейтятся: move — техдолг,
      // MRT обрабатывает ошибки конкретных переименований сам.
      renderWithProviders(
        <FunctionKeyBar
          actions={makeActions()}
          activeActions={["move", "multiRename"]}
          hasTarget
          canModify={false}
        />,
      );
      expect(screen.getByTestId("fkey-move")).toBeEnabled();
      expect(screen.getByTestId("fkey-multiRename")).toBeEnabled();
    });

    it("клик по задизейбленной правами кнопке не зовёт действие", async () => {
      const user = userEvent.setup();
      const actions = makeActions();
      renderWithProviders(
        <FunctionKeyBar
          actions={actions}
          activeActions={["delete", "trash", "rename"]}
          hasTarget
          canModify={false}
        />,
      );
      await user.click(screen.getByTestId("fkey-delete"));
      await user.click(screen.getByTestId("fkey-trash"));
      await user.click(screen.getByTestId("fkey-rename"));
      expect(actions.delete).not.toHaveBeenCalled();
      expect(actions.trash).not.toHaveBeenCalled();
      expect(actions.rename).not.toHaveBeenCalled();
    });

    it("canModify=true с целью оставляет delete/trash/rename активными", () => {
      renderWithProviders(
        <FunctionKeyBar
          actions={makeActions()}
          activeActions={["delete", "trash", "rename"]}
          hasTarget
          canModify
        />,
      );
      expect(screen.getByTestId("fkey-delete")).toBeEnabled();
      expect(screen.getByTestId("fkey-trash")).toBeEnabled();
      expect(screen.getByTestId("fkey-rename")).toBeEnabled();
    });

    it("отсутствие цели и отсутствие прав дизейблят независимо", () => {
      renderWithProviders(
        <FunctionKeyBar
          actions={makeActions()}
          activeActions={["delete", "mkdir"]}
          hasTarget={false}
          canModify={false}
        />,
      );
      expect(screen.getByTestId("fkey-delete")).toBeDisabled();
      // mkdir не требует ни цели, ни write-гейтинга по этому правилу.
      expect(screen.getByTestId("fkey-mkdir")).toBeEnabled();
    });
  });

  describe("переполнение и скролл", () => {
    it("максимальный набор (12 действий) рендерит все кнопки без ошибки", () => {
      const twelve: PanelAction[] = PANEL_ACTIONS.slice(0, 12);
      renderWithProviders(
        <FunctionKeyBar actions={makeActions()} activeActions={twelve} hasTarget canModify />,
      );
      expect(screen.getByTestId("function-key-bar").querySelectorAll("button")).toHaveLength(12);
    });

    it("вертикальный wheel (deltaY) листает бар горизонтально при переполнении", () => {
      renderWithProviders(
        <FunctionKeyBar
          actions={makeActions()}
          activeActions={PANEL_ACTIONS.slice(0, 12)}
          hasTarget
          canModify
        />,
      );
      const bar = screen.getByTestId("function-key-bar");
      Object.defineProperty(bar, "scrollWidth", { value: 2000, configurable: true });
      Object.defineProperty(bar, "clientWidth", { value: 600, configurable: true });
      bar.scrollLeft = 0;
      fireEvent.wheel(bar, { deltaY: 50 });
      expect(bar.scrollLeft).toBe(50);
    });

    it("не трогает scrollLeft, когда переполнения нет", () => {
      renderWithProviders(
        <FunctionKeyBar actions={makeActions()} activeActions={DEFAULT_FBAR_ACTIONS} hasTarget canModify />,
      );
      const bar = screen.getByTestId("function-key-bar");
      Object.defineProperty(bar, "scrollWidth", { value: 300, configurable: true });
      Object.defineProperty(bar, "clientWidth", { value: 300, configurable: true });
      bar.scrollLeft = 0;
      fireEvent.wheel(bar, { deltaY: 50 });
      expect(bar.scrollLeft).toBe(0);
    });
  });
});
