import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsProvider } from "./SettingsProvider";
import { useSettings } from "./useSettings";

/** Пробник, отображающий значения контекста и управляющий ими. */
function Probe(): React.JSX.Element {
  const {
    locale,
    theme,
    resolvedTheme,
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
      <span data-testid="resolved">{resolvedTheme}</span>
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
    expect(screen.getByTestId("resolved")).toHaveTextContent("light");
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
