import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileEntry } from "@/types/sftp";
import type { DuoleafLinkEvent, DuoleafLinkStatus } from "@/types/duoleafLink";
import { FsError } from "@/types/fsError";
import { renderWithProviders } from "@/test/renderWithProviders";
import type { DuoleafLinkDialogDeps } from "./DuoleafLinkDialog";
import { DuoleafLinkDialog } from "./DuoleafLinkDialog";

afterEach(() => {
  localStorage.clear();
});

const stopped: DuoleafLinkStatus = {
  running: false,
  port: null,
  host: "pc",
  root: null,
  tvPairingCode: null,
  idleSecs: 0,
  tlsFingerprint: null,
  endpoints: [],
};

const running: DuoleafLinkStatus = {
  running: true,
  port: 53123,
  host: "pc",
  root: "/home/user/docs",
  tvPairingCode: "ABCD-EFGH",
  idleSecs: 2,
  tlsFingerprint: "a".repeat(64),
  endpoints: [
    {
      ip: "192.168.1.42",
      port: 53123,
      url: "http://192.168.1.42:53123/#tk=AbCdEf",
      qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"><path/></svg>',
    },
    {
      ip: "10.0.0.5",
      port: 53123,
      url: "http://10.0.0.5:53123/#tk=AbCdEf",
      qrSvg: '<svg xmlns="http://www.w3.org/2000/svg"><path/></svg>',
    },
  ],
};

function makeDeps(overrides?: Partial<DuoleafLinkDialogDeps>): DuoleafLinkDialogDeps {
  return {
    start: vi.fn(() => Promise.resolve(running)),
    stop: vi.fn(() => Promise.resolve()),
    status: vi.fn(() => Promise.resolve(stopped)),
    setRoot: vi.fn((root: string) => Promise.resolve({ ...running, root })),
    listDir: vi.fn(() => Promise.resolve([] as FileEntry[])),
    copyUrl: vi.fn(() => Promise.resolve()),
    listenEvents: vi.fn(() => Promise.resolve(vi.fn())),
    ...overrides,
  };
}

/** Перехватывает обработчик событий канала: возвращает функцию-эмиттер. */
function captureEmit(deps: DuoleafLinkDialogDeps): (e: DuoleafLinkEvent) => void {
  let handler: ((e: DuoleafLinkEvent) => void) | undefined;
  vi.mocked(deps.listenEvents).mockImplementation((onEvent) => {
    handler = onEvent;
    return Promise.resolve(vi.fn());
  });
  return (e) => handler?.(e);
}

/** Рендер с перехватом обработчика событий канала. */
function renderDialog(deps: DuoleafLinkDialogDeps): { emit: (e: DuoleafLinkEvent) => void } {
  const emit = captureEmit(deps);
  renderWithProviders(
    <DuoleafLinkDialog
      initialTarget="/home/user"
      onTargetApplied={vi.fn()}
      onEntriesChanged={vi.fn()}
      onClose={vi.fn()}
      deps={deps}
    />,
  );
  return { emit };
}

describe("DuoleafLinkDialog — жизненный цикл", () => {
  it("при открытии запрашивает статус и показывает остановленный канал", async () => {
    const deps = makeDeps();
    renderDialog(deps);
    await waitFor(() => expect(deps.status).toHaveBeenCalled());
    expect(screen.getByTestId("duoleaf-link-status")).toHaveTextContent("Канал остановлен");
    expect(screen.queryByTestId("duoleaf-link-qr")).not.toBeInTheDocument();
  });

  it("запущенный ранее канал сразу показывает QR и корень", async () => {
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)) });
    renderDialog(deps);
    const statusLine = await screen.findByTestId("duoleaf-link-status");
    expect(statusLine).toHaveTextContent("Канал запущен");
    expect(screen.getByTestId("duoleaf-link-qr")).toBeInTheDocument();
    // QR-SVG встроен в карточку.
    expect(screen.getByTestId("duoleaf-link-qr-image").querySelector("svg")).not.toBeNull();
    // Инпут цели синхронизирован с корнем сервера.
    expect(screen.getByTestId("duoleaf-link-target")).toHaveValue("/home/user/docs");
  });

  it("TV Mode показывает адрес /tv и код сопряжения без токена", async () => {
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)) });
    renderDialog(deps);

    expect(await screen.findByTestId("duoleaf-link-tv")).toBeInTheDocument();
    expect(screen.getByTestId("duoleaf-link-tv-url")).toHaveTextContent(
      "http://192.168.1.42:53123/tv",
    );
    expect(screen.getByTestId("duoleaf-link-tv-code")).toHaveTextContent("ABCD-EFGH");
  });

  it("старт запускает канал с целью и сообщает onTargetApplied", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    const onTargetApplied = vi.fn();
    vi.mocked(deps.listenEvents).mockImplementation(() => Promise.resolve(vi.fn()));
    renderWithProviders(
      <DuoleafLinkDialog
        initialTarget="/home/user/inbox"
        onTargetApplied={onTargetApplied}
        onEntriesChanged={vi.fn()}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    await screen.findByTestId("duoleaf-link-start");
    await user.click(screen.getByTestId("duoleaf-link-start"));
    // Дефолтный порт веб-интерфейса (services/duoleafLink, 46000) уходит в start.
    await waitFor(() => expect(deps.start).toHaveBeenCalledWith("/home/user/inbox", 46000));
    await waitFor(() => expect(onTargetApplied).toHaveBeenCalledWith("/home/user/docs"));
    expect(await screen.findByTestId("duoleaf-link-qr")).toBeInTheDocument();
  });

  it("поле порта по умолчанию содержит 46000", async () => {
    const deps = makeDeps();
    renderDialog(deps);
    expect(await screen.findByTestId("duoleaf-link-port")).toHaveValue("46000");
  });

  it("явный порт из поля уходит в start", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    renderDialog(deps);
    await screen.findByTestId("duoleaf-link-start");
    const portInput = screen.getByTestId("duoleaf-link-port");
    await user.clear(portInput);
    await user.type(portInput, "5555");
    await user.click(screen.getByTestId("duoleaf-link-start"));
    await waitFor(() => expect(deps.start).toHaveBeenCalledWith("/home/user", 5555));
  });

  it("очищенный порт = авто (undefined передаётся в start)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    renderDialog(deps);
    await screen.findByTestId("duoleaf-link-start");
    await user.clear(screen.getByTestId("duoleaf-link-port"));
    await user.click(screen.getByTestId("duoleaf-link-start"));
    await waitFor(() => expect(deps.start).toHaveBeenCalledWith("/home/user", undefined));
  });

  it("некорректный порт блокирует старт и показывает предупреждение", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    renderDialog(deps);
    await screen.findByTestId("duoleaf-link-start");
    const portInput = screen.getByTestId("duoleaf-link-port");
    await user.clear(portInput);
    await user.type(portInput, "70000");
    expect(screen.getByTestId("duoleaf-link-start")).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("1024 до 65535");
    expect(deps.start).not.toHaveBeenCalled();
  });

  it("запущенный канал показывает фактический порт в (заблокированном) поле", async () => {
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)) });
    renderDialog(deps);
    await screen.findByTestId("duoleaf-link-qr");
    const portInput = screen.getByTestId("duoleaf-link-port");
    expect(portInput).toHaveValue("53123");
    expect(portInput).toBeDisabled();
  });

  it("ошибка старта переводится по коду duoleafLinkNoNetwork", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      start: vi.fn(() =>
        Promise.reject(new FsError("duoleafLinkNoNetwork", "нет LAN-адреса")),
      ),
    });
    renderDialog(deps);
    await screen.findByTestId("duoleaf-link-start");
    await user.click(screen.getByTestId("duoleaf-link-start"));
    expect(await screen.findByRole("alert")).toHaveTextContent("сетевой адрес");
  });

  it("стоп останавливает канал", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      status: vi.fn(() => Promise.resolve(running)),
      stop: vi.fn(() => Promise.resolve()),
    });
    // Второй вызов status — после стопа.
    vi.mocked(deps.status)
      .mockResolvedValueOnce(running)
      .mockResolvedValue(stopped);
    renderDialog(deps);
    await screen.findByTestId("duoleaf-link-stop");
    await user.click(screen.getByTestId("duoleaf-link-stop"));
    await waitFor(() => expect(deps.stop).toHaveBeenCalled());
    expect(await screen.findByText("Канал остановлен")).toBeInTheDocument();
  });

  it("смена цели на лету вызывает set_root и персистит её", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)) });
    const onTargetApplied = vi.fn();
    renderWithProviders(
      <DuoleafLinkDialog
        initialTarget="/home/user"
        onTargetApplied={onTargetApplied}
        onEntriesChanged={vi.fn()}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    const input = await screen.findByTestId("duoleaf-link-target");
    await user.clear(input);
    await user.type(input, "/tmp/phone");
    await user.click(screen.getByTestId("duoleaf-link-apply"));
    await waitFor(() => expect(deps.setRoot).toHaveBeenCalledWith("/tmp/phone"));
    await waitFor(() => expect(onTargetApplied).toHaveBeenCalledWith("/tmp/phone"));
  });
});

describe("DuoleafLinkDialog — события", () => {
  it("uploadDone обновляет строку, зовёт onEntriesChanged с корнем и тост", async () => {
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)) });
    const onEntriesChanged = vi.fn();
    const emit = captureEmit(deps);
    renderWithProviders(
      <DuoleafLinkDialog
        initialTarget="/home/user"
        onTargetApplied={vi.fn()}
        onEntriesChanged={onEntriesChanged}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    // События летят после применения корня из статуса запущенного канала.
    await screen.findByTestId("duoleaf-link-qr");
    emit({ kind: "uploadStarted", id: "a1", name: "photo.jpg", size: 1024 });
    emit({ kind: "uploadProgress", id: "a1", bytes: 512 });
    emit({ kind: "uploadDone", id: "a1", name: "photo.jpg", finalName: "photo (1).jpg", bytes: 1024 });
    await waitFor(() => expect(onEntriesChanged).toHaveBeenCalledWith("/home/user/docs"));
    const list = await screen.findByTestId("duoleaf-link-transfers");
    expect(list).toHaveTextContent("photo (1).jpg");
    expect(list).toHaveTextContent("готово");
  });

  it("uploadFailed помечает строку ошибкой", async () => {
    const deps = makeDeps();
    const { emit } = renderDialog(deps);
    emit({ kind: "uploadStarted", id: "b1", name: "big.bin", size: 10 });
    emit({ kind: "uploadFailed", id: "b1", name: "big.bin", message: "обрыв" });
    const list = await screen.findByTestId("duoleaf-link-transfers");
    expect(list).toHaveTextContent("ошибка");
  });

  it("targetMissing показывает предупреждение", async () => {
    const deps = makeDeps();
    const { emit } = renderDialog(deps);
    emit({ kind: "targetMissing" });
    expect(await screen.findByTestId("duoleaf-link-target-missing")).toBeInTheDocument();
  });

  it("stopped сбрасывает канал в UI", async () => {
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)) });
    const { emit } = renderDialog(deps);
    await screen.findByTestId("duoleaf-link-stop");
    emit({ kind: "stopped", reason: "idle" });
    await waitFor(() =>
      expect(screen.getByTestId("duoleaf-link-status")).toHaveTextContent("Канал остановлен"),
    );
  });

  it("downloadDone отображается как отдача", async () => {
    const deps = makeDeps();
    const { emit } = renderDialog(deps);
    emit({ kind: "downloadStarted", id: "c1", name: "doc.pdf", size: 5 });
    emit({ kind: "downloadDone", id: "c1", name: "doc.pdf", bytes: 5 });
    const list = await screen.findByTestId("duoleaf-link-transfers");
    expect(list).toHaveTextContent("Отдача");
    expect(list).toHaveTextContent("doc.pdf");
  });
});

describe("DuoleafLinkDialog — карточка QR", () => {
  it("селектор эндпоинтов переключает QR и URL", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)) });
    renderDialog(deps);
    const trigger = await screen.findByTestId("duoleaf-link-endpoint");
    expect(trigger).toHaveTextContent("192.168.1.42:53123");
    expect(screen.getByText("http://192.168.1.42:53123/#tk=AbCdEf")).toBeInTheDocument();
    // Кастомный дропдаун (канон HostSelector): открыть меню → выбрать пункт.
    await user.click(trigger);
    const menu = await screen.findByTestId("duoleaf-link-endpoint-menu");
    expect(menu).toHaveTextContent("10.0.0.5:53123");
    await user.click(screen.getByTestId("duoleaf-link-endpoint-item-1"));
    expect(screen.getByText("http://10.0.0.5:53123/#tk=AbCdEf")).toBeInTheDocument();
    expect(screen.getByTestId("duoleaf-link-endpoint")).toHaveTextContent("10.0.0.5:53123");
    // Меню закрылось после выбора.
    expect(screen.queryByTestId("duoleaf-link-endpoint-menu")).not.toBeInTheDocument();
  });

  it("кнопка копирования зовет copyUrl с URL выбранного эндпоинта", async () => {
    const user = userEvent.setup();
    const copyUrl = vi.fn(() => Promise.resolve());
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)), copyUrl });
    renderDialog(deps);
    await screen.findByTestId("duoleaf-link-copy");
    await user.click(screen.getByTestId("duoleaf-link-copy"));
    expect(copyUrl).toHaveBeenCalledWith("http://192.168.1.42:53123/#tk=AbCdEf");
  });
});

describe("DuoleafLinkDialog — закрытие", () => {
  it("Escape и крестик в заголовке закрывают диалог", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const deps = makeDeps();
    renderWithProviders(
      <DuoleafLinkDialog
        initialTarget="/home/user"
        onTargetApplied={vi.fn()}
        onEntriesChanged={vi.fn()}
        onClose={onClose}
        deps={deps}
      />,
    );
    await screen.findByTestId("duoleaf-link-start");
    await user.click(screen.getByTestId("duoleaf-link-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("DuoleafLinkDialog — автодополнение пути", () => {
  const dirEntry = (name: string): FileEntry => ({
    name,
    kind: "directory",
    size: null,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: 1,
    birthtime: null,
  });

  it("клик по подсказке дополняет путь именем папки с разделителем", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      listDir: vi.fn((dir: string) =>
        Promise.resolve(dir === "/home/user" ? [dirEntry("Documents"), dirEntry("Downloads")] : []),
      ),
    });
    renderDialog(deps);
    const input = await screen.findByTestId("duoleaf-link-target");
    // Инпут предзаполнен initialTarget — очищаем перед набором частичного пути.
    await user.clear(input);
    await user.click(input);
    await user.type(input, "/home/user/Doc");
    // Подсказки появились после дебаунса листинга.
    const options = await screen.findByTestId("duoleaf-link-suggestions");
    expect(options).toHaveTextContent("Documents");
    // Регрессия: click не доходит (blur размонтирует список) и голое имя
    // затирало путь. Выбор через mousedown дополняет путь с разделителем.
    await user.click(screen.getByRole("button", { name: "Documents" }));
    expect(input).toHaveValue("/home/user/Documents/");
    // Следующий раунд: листинг детей выбранной папки.
    await waitFor(() =>
      expect(deps.listDir).toHaveBeenCalledWith("/home/user/Documents"),
    );
  });
});

describe("DuoleafLinkDialog — история целей приёма", () => {
  function renderHistoryDialog(
    history: readonly string[] = [],
    onTargetApplied: (root: string) => void = vi.fn(),
  ): void {
    renderWithProviders(
      <DuoleafLinkDialog
        initialTarget="/home/current"
        initialTargetHistory={history}
        onTargetApplied={onTargetApplied}
        onEntriesChanged={vi.fn()}
        onClose={vi.fn()}
        deps={makeDeps()}
      />,
    );
  }

  it("иконка открывает селектор и выбранный путь попадает в инпут", async () => {
    const user = userEvent.setup();
    renderHistoryDialog(["/home/inbox", "/tmp/downloads"]);
    await screen.findByTestId("duoleaf-link-target-history");

    await user.click(screen.getByTestId("duoleaf-link-target-history"));
    const menu = screen.getByTestId("duoleaf-link-target-history-menu");
    expect(menu).toHaveTextContent("/home/inbox");
    expect(menu).toHaveTextContent("/tmp/downloads");

    await user.click(screen.getByTestId("duoleaf-link-target-history-item-1"));
    expect(screen.getByTestId("duoleaf-link-target")).toHaveValue("/tmp/downloads");
    expect(screen.queryByTestId("duoleaf-link-target-history-menu")).not.toBeInTheDocument();
  });

  it("без истории кнопка недоступна", async () => {
    renderHistoryDialog();
    const button = await screen.findByTestId("duoleaf-link-target-history");
    expect(button).toBeDisabled();
    expect(screen.queryByTestId("duoleaf-link-target-history-menu")).not.toBeInTheDocument();
  });

  it("успешное применение цели обновляет локальную историю", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)) });
    renderWithProviders(
      <DuoleafLinkDialog
        initialTarget="/home/user"
        initialTargetHistory={["/old"]}
        onTargetApplied={vi.fn()}
        onEntriesChanged={vi.fn()}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    const input = await screen.findByTestId("duoleaf-link-target");
    await user.clear(input);
    await user.type(input, "/tmp/new");
    await user.click(screen.getByTestId("duoleaf-link-apply"));
    await waitFor(() => expect(deps.setRoot).toHaveBeenCalledWith("/tmp/new"));

    await user.click(screen.getByTestId("duoleaf-link-target-history"));
    const menu = screen.getByTestId("duoleaf-link-target-history-menu");
    expect(menu).toHaveTextContent("/tmp/new");
    expect(menu).toHaveTextContent("/old");
  });
});

describe("DuoleafLinkDialog — порт", () => {
  it("не принимает нечисловые символы при вводе и вставке", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    renderDialog(deps);
    const input = await screen.findByTestId("duoleaf-link-port");

    await user.clear(input);
    await user.type(input, "12ab34");
    expect(input).toHaveValue("1234");

    await user.clear(input);
    await user.click(input);
    await user.paste("12/34-x");
    expect(input).toHaveValue("1234");
  });
});

describe("DuoleafLinkDialog — конфигурация и журнал", () => {
  it("toggle настроек персистят port и autostart", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    renderDialog(deps);
    const portInput = await screen.findByTestId("duoleaf-link-port");

    await user.clear(portInput);
    await user.type(portInput, "5555");
    await user.click(screen.getByTestId("duoleaf-link-autostart-input"));

    expect(JSON.parse(localStorage.getItem("duoleaf.link.settings")!)).toEqual({
      port: 5555,
      autostart: true,
      root: null,
    });
  });

  it("requestLogged отображается в activity-log без тела и токена", async () => {
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)) });
    const { emit } = renderDialog(deps);
    await screen.findByTestId("duoleaf-link-qr");
    emit({
      kind: "requestLogged",
      ts: 1764583200,
      method: "POST",
      path: "/api/upload?name=f.bin&tk=…",
      status: 200,
      remoteAddr: "192.168.1.10:51234",
      durationMs: 12,
    });

    const log = await screen.findByTestId("duoleaf-link-request-log");
    expect(log).toHaveTextContent("200 · 192.168.1.10:51234 · 12 ms");
  });
});
