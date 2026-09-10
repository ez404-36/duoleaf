import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileEntry } from "@/types/sftp";
import type { PhoneLinkEvent, PhoneLinkStatus } from "@/types/phoneLink";
import { FsError } from "@/types/fsError";
import { renderWithProviders } from "@/test/renderWithProviders";
import type { PhoneLinkDialogDeps } from "./PhoneLinkDialog";
import { PhoneLinkDialog } from "./PhoneLinkDialog";

const stopped: PhoneLinkStatus = {
  running: false,
  port: null,
  host: "pc",
  root: null,
  idleSecs: 0,
  tlsFingerprint: null,
  endpoints: [],
};

const running: PhoneLinkStatus = {
  running: true,
  port: 53123,
  host: "pc",
  root: "/home/user/docs",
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

function makeDeps(overrides?: Partial<PhoneLinkDialogDeps>): PhoneLinkDialogDeps {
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
function captureEmit(deps: PhoneLinkDialogDeps): (e: PhoneLinkEvent) => void {
  let handler: ((e: PhoneLinkEvent) => void) | undefined;
  vi.mocked(deps.listenEvents).mockImplementation((onEvent) => {
    handler = onEvent;
    return Promise.resolve(vi.fn());
  });
  return (e) => handler?.(e);
}

/** Рендер с перехватом обработчика событий канала. */
function renderDialog(deps: PhoneLinkDialogDeps): { emit: (e: PhoneLinkEvent) => void } {
  const emit = captureEmit(deps);
  renderWithProviders(
    <PhoneLinkDialog
      initialTarget="/home/user"
      onTargetApplied={vi.fn()}
      onEntriesChanged={vi.fn()}
      onClose={vi.fn()}
      deps={deps}
    />,
  );
  return { emit };
}

describe("PhoneLinkDialog — жизненный цикл", () => {
  it("при открытии запрашивает статус и показывает остановленный канал", async () => {
    const deps = makeDeps();
    renderDialog(deps);
    await waitFor(() => expect(deps.status).toHaveBeenCalled());
    expect(screen.getByTestId("phone-link-status")).toHaveTextContent("Канал остановлен");
    expect(screen.queryByTestId("phone-link-qr")).not.toBeInTheDocument();
  });

  it("запущенный ранее канал сразу показывает QR и корень", async () => {
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)) });
    renderDialog(deps);
    const statusLine = await screen.findByTestId("phone-link-status");
    expect(statusLine).toHaveTextContent("Канал запущен");
    expect(screen.getByTestId("phone-link-qr")).toBeInTheDocument();
    // QR-SVG встроен в карточку.
    expect(screen.getByTestId("phone-link-qr-image").querySelector("svg")).not.toBeNull();
    // Инпут цели синхронизирован с корнем сервера.
    expect(screen.getByTestId("phone-link-target")).toHaveValue("/home/user/docs");
  });

  it("старт запускает канал с целью и сообщает onTargetApplied", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    const onTargetApplied = vi.fn();
    vi.mocked(deps.listenEvents).mockImplementation(() => Promise.resolve(vi.fn()));
    renderWithProviders(
      <PhoneLinkDialog
        initialTarget="/home/user/inbox"
        onTargetApplied={onTargetApplied}
        onEntriesChanged={vi.fn()}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    await screen.findByTestId("phone-link-start");
    await user.click(screen.getByTestId("phone-link-start"));
    await waitFor(() => expect(deps.start).toHaveBeenCalledWith("/home/user/inbox"));
    await waitFor(() => expect(onTargetApplied).toHaveBeenCalledWith("/home/user/docs"));
    expect(await screen.findByTestId("phone-link-qr")).toBeInTheDocument();
  });

  it("ошибка старта переводится по коду phoneLinkNoNetwork", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      start: vi.fn(() =>
        Promise.reject(new FsError("phoneLinkNoNetwork", "нет LAN-адреса")),
      ),
    });
    renderDialog(deps);
    await screen.findByTestId("phone-link-start");
    await user.click(screen.getByTestId("phone-link-start"));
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
    await screen.findByTestId("phone-link-stop");
    await user.click(screen.getByTestId("phone-link-stop"));
    await waitFor(() => expect(deps.stop).toHaveBeenCalled());
    expect(await screen.findByText("Канал остановлен")).toBeInTheDocument();
  });

  it("смена цели на лету вызывает set_root и персистит её", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)) });
    const onTargetApplied = vi.fn();
    renderWithProviders(
      <PhoneLinkDialog
        initialTarget="/home/user"
        onTargetApplied={onTargetApplied}
        onEntriesChanged={vi.fn()}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    const input = await screen.findByTestId("phone-link-target");
    await user.clear(input);
    await user.type(input, "/tmp/phone");
    await user.click(screen.getByTestId("phone-link-apply"));
    await waitFor(() => expect(deps.setRoot).toHaveBeenCalledWith("/tmp/phone"));
    await waitFor(() => expect(onTargetApplied).toHaveBeenCalledWith("/tmp/phone"));
  });
});

describe("PhoneLinkDialog — события", () => {
  it("uploadDone обновляет строку, зовёт onEntriesChanged с корнем и тост", async () => {
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)) });
    const onEntriesChanged = vi.fn();
    const emit = captureEmit(deps);
    renderWithProviders(
      <PhoneLinkDialog
        initialTarget="/home/user"
        onTargetApplied={vi.fn()}
        onEntriesChanged={onEntriesChanged}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    // События летят после применения корня из статуса запущенного канала.
    await screen.findByTestId("phone-link-qr");
    emit({ kind: "uploadStarted", id: "a1", name: "photo.jpg", size: 1024 });
    emit({ kind: "uploadProgress", id: "a1", bytes: 512 });
    emit({ kind: "uploadDone", id: "a1", name: "photo.jpg", finalName: "photo (1).jpg", bytes: 1024 });
    await waitFor(() => expect(onEntriesChanged).toHaveBeenCalledWith("/home/user/docs"));
    const list = await screen.findByTestId("phone-link-transfers");
    expect(list).toHaveTextContent("photo (1).jpg");
    expect(list).toHaveTextContent("готово");
  });

  it("uploadFailed помечает строку ошибкой", async () => {
    const deps = makeDeps();
    const { emit } = renderDialog(deps);
    emit({ kind: "uploadStarted", id: "b1", name: "big.bin", size: 10 });
    emit({ kind: "uploadFailed", id: "b1", name: "big.bin", message: "обрыв" });
    const list = await screen.findByTestId("phone-link-transfers");
    expect(list).toHaveTextContent("ошибка");
  });

  it("targetMissing показывает предупреждение", async () => {
    const deps = makeDeps();
    const { emit } = renderDialog(deps);
    emit({ kind: "targetMissing" });
    expect(await screen.findByTestId("phone-link-target-missing")).toBeInTheDocument();
  });

  it("stopped сбрасывает канал в UI", async () => {
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)) });
    const { emit } = renderDialog(deps);
    await screen.findByTestId("phone-link-stop");
    emit({ kind: "stopped", reason: "idle" });
    await waitFor(() =>
      expect(screen.getByTestId("phone-link-status")).toHaveTextContent("Канал остановлен"),
    );
  });

  it("downloadDone отображается как отдача", async () => {
    const deps = makeDeps();
    const { emit } = renderDialog(deps);
    emit({ kind: "downloadStarted", id: "c1", name: "doc.pdf", size: 5 });
    emit({ kind: "downloadDone", id: "c1", name: "doc.pdf", bytes: 5 });
    const list = await screen.findByTestId("phone-link-transfers");
    expect(list).toHaveTextContent("Отдача");
    expect(list).toHaveTextContent("doc.pdf");
  });
});

describe("PhoneLinkDialog — карточка QR", () => {
  it("селектор эндпоинтов переключает QR и URL", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)) });
    renderDialog(deps);
    const trigger = await screen.findByTestId("phone-link-endpoint");
    expect(trigger).toHaveTextContent("192.168.1.42:53123");
    expect(screen.getByText("http://192.168.1.42:53123/#tk=AbCdEf")).toBeInTheDocument();
    // Кастомный дропдаун (канон HostSelector): открыть меню → выбрать пункт.
    await user.click(trigger);
    const menu = await screen.findByTestId("phone-link-endpoint-menu");
    expect(menu).toHaveTextContent("10.0.0.5:53123");
    await user.click(screen.getByTestId("phone-link-endpoint-item-1"));
    expect(screen.getByText("http://10.0.0.5:53123/#tk=AbCdEf")).toBeInTheDocument();
    expect(screen.getByTestId("phone-link-endpoint")).toHaveTextContent("10.0.0.5:53123");
    // Меню закрылось после выбора.
    expect(screen.queryByTestId("phone-link-endpoint-menu")).not.toBeInTheDocument();
  });

  it("кнопка копирования зовет copyUrl с URL выбранного эндпоинта", async () => {
    const user = userEvent.setup();
    const copyUrl = vi.fn(() => Promise.resolve());
    const deps = makeDeps({ status: vi.fn(() => Promise.resolve(running)), copyUrl });
    renderDialog(deps);
    await screen.findByTestId("phone-link-copy");
    await user.click(screen.getByTestId("phone-link-copy"));
    expect(copyUrl).toHaveBeenCalledWith("http://192.168.1.42:53123/#tk=AbCdEf");
  });
});

describe("PhoneLinkDialog — закрытие", () => {
  it("Escape и кнопка отмены закрывают диалог", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const deps = makeDeps();
    renderWithProviders(
      <PhoneLinkDialog
        initialTarget="/home/user"
        onTargetApplied={vi.fn()}
        onEntriesChanged={vi.fn()}
        onClose={onClose}
        deps={deps}
      />,
    );
    await screen.findByTestId("phone-link-close");
    await user.click(screen.getByTestId("phone-link-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("PhoneLinkDialog — автодополнение пути", () => {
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
    const input = await screen.findByTestId("phone-link-target");
    // Инпут предзаполнен initialTarget — очищаем перед набором частичного пути.
    await user.clear(input);
    await user.click(input);
    await user.type(input, "/home/user/Doc");
    // Подсказки появились после дебаунса листинга.
    const options = await screen.findByTestId("phone-link-suggestions");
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
