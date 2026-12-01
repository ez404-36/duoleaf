import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DualPanelDeps } from "./DualPanelManager";
import { AppShell } from "./AppShell";
import type { FileEntry } from "@/types/sftp";
import { renderWithProviders } from "@/test/renderWithProviders";
import { checkForUpdate, resetUpdateStore } from "@/update/updateStore";
import { check, Update } from "@tauri-apps/plugin-updater";
import type { DuoleafLinkStatus } from "@/types/duoleafLink";

const checkMock = vi.mocked(check);

afterEach(() => {
  localStorage.clear();
});

const duoleafStatus: DuoleafLinkStatus = {
  running: false,
  port: null,
  host: "pc",
  root: null,
  tvPairingCode: null,
  idleSecs: 0,
  tlsFingerprint: null,
  endpoints: [],
};

const runningDuoleafStatus: DuoleafLinkStatus = {
  ...duoleafStatus,
  running: true,
  port: 46000,
  root: "/home",
};

vi.mock("@/services/duoleafLink", () => ({
  DEFAULT_DUOLEAF_LINK_PORT: 46000,
  fetchDuoleafLinkStatus: vi.fn(() => Promise.resolve(duoleafStatus)),
  listenDuoleafLinkEvents: vi.fn(() => Promise.resolve(vi.fn())),
  startDuoleafLink: vi.fn(() => Promise.resolve(runningDuoleafStatus)),
  stopDuoleafLink: vi.fn(() => Promise.resolve()),
  setDuoleafLinkRoot: vi.fn(() => Promise.resolve(runningDuoleafStatus)),
}));

function makeDeps(): DualPanelDeps {
  const empty: FileEntry[] = [];
  const entry: FileEntry = {
    name: "x",
    kind: "file",
    size: null,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: null,
    birthtime: null,
  };
  return {
    loadDir: vi.fn(() => Promise.resolve(empty)),
    viewFile: vi.fn(() => Promise.reject(new Error("no"))),
    writeFile: vi.fn(() => Promise.resolve()),
    makeDir: vi.fn(() => Promise.resolve()),
    deletePath: vi.fn(() => Promise.resolve()),
    trashPath: vi.fn(() => Promise.resolve()),
    renamePath: vi.fn(() => Promise.resolve()),
    createSymlink: vi.fn(() => Promise.resolve()),
    copyEntries: vi.fn(() => Promise.resolve()),
    setAttrs: vi.fn(() => Promise.resolve()),
    readLink: vi.fn(() => Promise.resolve("/target")),
    statPath: vi.fn(() => Promise.resolve(entry)),
    promptName: vi.fn(() => Promise.resolve(null)),
    confirm: vi.fn(() => Promise.resolve(false)),
  };
}

describe("AppShell", () => {
  beforeEach(() => {
    resetUpdateStore();
    checkMock.mockReset();
    checkMock.mockResolvedValue(null);
  });

  it("рендерит каркас приложения", () => {
    renderWithProviders(<AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />);
    expect(screen.getByTestId("app-shell")).toBeInTheDocument();
    expect(screen.getByText("Duoleaf")).toBeInTheDocument();
  });

  it("показывает логотип слева от названия в шапке", () => {
    renderWithProviders(<AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />);
    const logo = screen.getByTestId("app-logo");
    expect(logo).toBeInTheDocument();
    expect(logo.compareDocumentPosition(screen.getByText("Duoleaf"))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("монтирует двухпанельный менеджер после инициализации пути", async () => {
    renderWithProviders(<AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />);
    expect(await screen.findByTestId("dual-panel")).toBeInTheDocument();
  });

  it("рендерит обе панели", async () => {
    renderWithProviders(<AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />);
    await screen.findByTestId("dual-panel");
    const panels = screen.getAllByTestId("file-panel-local");
    expect(panels).toHaveLength(2);
  });

  it("использует / если домашняя директория недоступна", async () => {
    const deps = makeDeps();
    renderWithProviders(<AppShell deps={deps} getInitialPath={() => Promise.resolve(null)} />);
    await screen.findByTestId("dual-panel");
    // Обе панели загрузились с корня.
    await waitFor(() => expect(deps.loadDir).toHaveBeenCalledWith(expect.anything(), "/"));
  });

  it("показывает индикатор инициализации до готовности пути", () => {
    let resolve: (v: string | null) => void = () => {};
    const pending = new Promise<string | null>((r) => {
      resolve = r;
    });
    renderWithProviders(<AppShell deps={makeDeps()} getInitialPath={() => pending} />);
    expect(screen.getByText("Инициализация…")).toBeInTheDocument();
    resolve("/home");
  });

  it("кнопка настроек открывает диалог настроек", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />,
    );
    await screen.findByTestId("dual-panel");
    await user.click(screen.getByTestId("open-settings"));
    expect(screen.getByTestId("settings-dialog")).toBeInTheDocument();
  });

  it("кнопка настроек — icon-кнопка с шестерёнкой и доступным именем", () => {
    renderWithProviders(
      <AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />,
    );
    const button = screen.getByTestId("open-settings");
    expect(button).toHaveAccessibleName("Настройки");
    expect(button.querySelector("svg")).toBeInTheDocument();
    expect(button).not.toHaveTextContent("Настройки");
  });

  it("звезда избранного стоит справа от названия и открывает избранное", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />,
    );
    const brand = screen.getByText("Duoleaf");
    const star = screen.getByTestId("favorites-button");
    expect(brand.compareDocumentPosition(star)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(star).toBeInTheDocument();
    await screen.findByTestId("dual-panel");
    await user.click(star);
    expect(await screen.findByTestId("favorites-dialog")).toBeInTheDocument();
  });

  it("иконка истории стоит справа от звезды и открывает историю", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />,
    );
    const star = screen.getByTestId("favorites-button");
    const history = screen.getByTestId("history-button");
    expect(star.compareDocumentPosition(history)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(history.querySelector("svg")).toBeInTheDocument();
    await screen.findByTestId("dual-panel");
    await user.click(history);
    expect(await screen.findByTestId("history-dialog")).toBeInTheDocument();
    expect(screen.queryByTestId("favorites-dialog")).not.toBeInTheDocument();
  });

  it("кнопка «Устройство» открывает диалог Duoleaf Link", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />,
    );
    await screen.findByTestId("dual-panel");
    await user.click(screen.getByTestId("open-duoleaf-link"));
    expect(screen.getByTestId("duoleaf-link-dialog")).toBeInTheDocument();
    // Закрытие возвращает состояние (кнопка снова доступна, диалога нет).
    await user.click(screen.getByTestId("duoleaf-link-close"));
    expect(screen.queryByTestId("duoleaf-link-dialog")).not.toBeInTheDocument();
  });

  it("toggle в шапке запускает канал для текущей локальной папки", async () => {
    const user = userEvent.setup();
    const { startDuoleafLink } = await import("@/services/duoleafLink");
    renderWithProviders(
      <AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />,
    );
    await screen.findByTestId("dual-panel");
    await user.click(screen.getByTestId("duoleaf-link-toggle-input"));
    await waitFor(() => {
      expect(startDuoleafLink).toHaveBeenCalledWith("/home", 46000);
    });
    await waitFor(() => {
      expect(screen.getByTestId("duoleaf-link-toggle-input")).toBeChecked();
    });
  });

  it("toggle в шапке останавливает запущенный канал", async () => {
    const user = userEvent.setup();
    const services = await import("@/services/duoleafLink");
    vi.mocked(services.fetchDuoleafLinkStatus).mockResolvedValueOnce(runningDuoleafStatus);
    renderWithProviders(
      <AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />,
    );
    const toggle = await screen.findByTestId("duoleaf-link-toggle-input");
    await waitFor(() => expect(toggle).toBeChecked());
    await user.click(toggle);
    await waitFor(() => expect(services.stopDuoleafLink).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(toggle).not.toBeChecked());
  });

  it("autostart запускает сохраненный root и порт", async () => {
    localStorage.setItem(
      "duoleaf.link.settings",
      JSON.stringify({ port: 5555, autostart: true, root: "/tmp/auto" }),
    );
    const { startDuoleafLink } = await import("@/services/duoleafLink");
    renderWithProviders(
      <AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />,
    );
    await waitFor(() => {
      expect(startDuoleafLink).toHaveBeenCalledWith("/tmp/auto", 5555);
    });
    await waitFor(() => {
      expect(screen.getByTestId("duoleaf-link-toggle-input")).toBeChecked();
    });
  });

  it("локализуется на EN при английской локали (кнопка настроек)", () => {
    renderWithProviders(
      <AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />,
      { locale: "en" },
    );
    // Статус-бар «Готово/Ready» из футера убран (Задача B) — статус-бар теперь
    // живёт в DualPanelManager и показывает сводку активной панели. Локализацию
    // оболочки проверяем по кнопке настроек.
    expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
  });

  it("показывает статус-бар (сводку активной панели) внизу", async () => {
    renderWithProviders(
      <AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />,
      { locale: "en" },
    );
    await screen.findByTestId("dual-panel");
    // Пустая директория → всё нулевое.
    expect(screen.getByTestId("status-bar")).toHaveTextContent(
      "files: 0 of 0, folders: 0 of 0",
    );
  });
});


describe("AppShell update integration", () => {
  beforeEach(() => {
    resetUpdateStore();
    checkMock.mockReset();
    checkMock.mockResolvedValue(null);
  });

  it("показывает кнопку обновления и открывает диалог установки", async () => {
    const user = userEvent.setup();
    const update = new Update({
      rid: 1,
      currentVersion: "0.1.0",
      version: "0.2.0",
      body: "",
      rawJson: {},
    });
    update.downloadAndInstall = vi.fn(() => Promise.resolve());
    checkMock.mockResolvedValueOnce(update);
    await checkForUpdate();
    renderWithProviders(
      <AppShell deps={makeDeps()} getInitialPath={() => Promise.resolve("/home")} />,
    );
    expect(screen.getByTestId("open-update")).toHaveAccessibleName("Доступно обновление");
    await user.click(screen.getByTestId("open-update"));
    expect(screen.getByTestId("update-dialog")).toBeInTheDocument();
  });
});
