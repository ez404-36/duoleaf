import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PanelSource } from "@/types/panel";
import { FsError } from "@/types/fsError";
import { renderWithProviders } from "@/test/renderWithProviders";
import type { ArchiveDialogDeps, ArchiveMode } from "./ArchiveDialog";
import { ArchiveDialog } from "./ArchiveDialog";

const local: PanelSource = { kind: "local" };
const remote: PanelSource = { kind: "remote", alias: "web" };

const createMode: ArchiveMode = {
  kind: "create",
  sources: [
    { name: "a.txt", path: "/home/a.txt" },
    { name: "sub", path: "/home/sub" },
  ],
};

const extractMode: ArchiveMode = {
  kind: "extract",
  archivePath: "/home/bundle.zip",
  archiveName: "bundle.zip",
};

function makeDeps(overrides?: Partial<ArchiveDialogDeps>): ArchiveDialogDeps {
  return {
    create: vi.fn(() => Promise.resolve()),
    extract: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

describe("ArchiveDialog — создание", () => {
  it("подставляет имя единственного источника как имя архива по умолчанию", () => {
    renderWithProviders(
      <ArchiveDialog
        source={local}
        dir="/home"
        mode={{ kind: "create", sources: [{ name: "Моя папка", path: "/home/Моя папка" }] }}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={makeDeps()}
      />,
    );

    expect(screen.getByTestId<HTMLInputElement>("archive-name")).toHaveValue("Моя папка.zip");
  });

  it("подставляет имя текущей папки при групповой архивации", () => {
    renderWithProviders(
      <ArchiveDialog
        source={local}
        dir="/home/projects"
        mode={createMode}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={makeDeps()}
      />,
    );

    expect(screen.getByTestId<HTMLInputElement>("archive-name")).toHaveValue("projects.zip");
  });

  it("не дублирует расширение уже архивного источника", () => {
    renderWithProviders(
      <ArchiveDialog
        source={local}
        dir="/home"
        mode={{
          kind: "create",
          sources: [{ name: "bundle.tar.gz", path: "/home/bundle.tar.gz" }],
        }}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={makeDeps()}
      />,
    );

    expect(screen.getByTestId<HTMLInputElement>("archive-name")).toHaveValue("bundle.zip");
  });

  it("создаёт архив с введённым именем в текущей директории", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    const onDone = vi.fn();
    const onClose = vi.fn();
    renderWithProviders(
      <ArchiveDialog
        source={local}
        dir="/home"
        mode={createMode}
        onDone={onDone}
        onClose={onClose}
        deps={deps}
      />,
    );
    const input = screen.getByTestId("archive-name");
    await user.clear(input);
    await user.type(input, "backup.tar.gz");
    await user.click(screen.getByTestId("archive-run"));

    await waitFor(() => expect(deps.create).toHaveBeenCalled());
    expect(deps.create).toHaveBeenCalledWith(local, "/home/backup.tar.gz", createMode.sources);
    expect(onDone).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  // Клиентская предпроверка формата обязана давать ту же формулировку, что и
  // backend (`archiveUnknownFormat`), с подстановкой имени файла — иначе одна
  // причина отказа выглядела бы по-разному в зависимости от того, кто её
  // обнаружил раньше.
  it("отклоняет неподдерживаемый формат сообщением по коду с именем файла", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    renderWithProviders(
      <ArchiveDialog
        source={local}
        dir="/home"
        mode={createMode}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    const input = screen.getByTestId("archive-name");
    await user.clear(input);
    await user.type(input, "backup.rar");
    await user.click(screen.getByTestId("archive-run"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Нераспознанный формат архива");
    expect(alert).toHaveTextContent("backup.rar");
    expect(deps.create).not.toHaveBeenCalled();
  });

  it("переводит ту же ошибку формата на выбранную локаль", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <ArchiveDialog
        source={local}
        dir="/home"
        mode={createMode}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={makeDeps()}
      />,
      { locale: "en" },
    );
    const input = screen.getByTestId("archive-name");
    await user.clear(input);
    await user.type(input, "backup.rar");
    await user.click(screen.getByTestId("archive-run"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Unrecognised archive format");
    expect(alert).toHaveTextContent("backup.rar");
  });

  it("показывает число выбранных объектов", () => {
    renderWithProviders(
      <ArchiveDialog
        source={local}
        dir="/home"
        mode={createMode}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={makeDeps()}
      />,
    );
    expect(screen.getByTestId("archive-dialog")).toHaveTextContent("2 объекта");
  });
});

describe("ArchiveDialog — распаковка", () => {
  it("распаковывает архив в текущую директорию", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    const onDone = vi.fn();
    renderWithProviders(
      <ArchiveDialog
        source={local}
        dir="/home/out"
        mode={extractMode}
        onDone={onDone}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    expect(screen.getByTestId("archive-extract-name")).toHaveTextContent("bundle.zip → /home/out");
    await user.click(screen.getByTestId("archive-run"));
    await waitFor(() => expect(deps.extract).toHaveBeenCalled());
    expect(deps.extract).toHaveBeenCalledWith(local, "/home/bundle.zip", "/home/out");
    expect(onDone).toHaveBeenCalled();
  });

  // Код `other` (обёртка над `zip::result::ZipError`) переводимой категории не
  // имеет — показывается технический текст, иначе диагностика теряется.
  it("показывает технический текст ошибки распаковки для кода other", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      extract: vi.fn(() => Promise.reject(new FsError("other", "ошибка архива: битый архив"))),
    });
    renderWithProviders(
      <ArchiveDialog
        source={local}
        dir="/home/out"
        mode={extractMode}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    await user.click(screen.getByTestId("archive-run"));
    expect(await screen.findByRole("alert")).toHaveTextContent("битый архив");
  });

  // Zip-Slip: путь атаки приходит в `params` и обязан дойти до пользователя —
  // без него сообщение не подсказывает, какой архив опасен.
  it("переводит небезопасный путь в архиве по коду с подстановкой пути", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      extract: vi.fn(() =>
        Promise.reject(
          new FsError("archiveUnsafeEntry", "небезопасный путь в архиве: ../../etc/shadow", {
            path: "../../etc/shadow",
          }),
        ),
      ),
    });
    renderWithProviders(
      <ArchiveDialog
        source={local}
        dir="/home/out"
        mode={extractMode}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    await user.click(screen.getByTestId("archive-run"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("небезопасный путь");
    expect(alert).toHaveTextContent("../../etc/shadow");
  });

  // Регрессия моста совместимости: Tauri реджектит ЗНАЧЕНИЕМ, а не Error.
  // Без нормализации структура превратилась бы в "[object Object]".
  it("нормализует сырой payload реджекта, а не печатает [object Object]", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      extract: vi.fn(() =>
        // Реджект НЕ-Error значением — точное воспроизведение поведения Tauri;
        // подмена на `new Error(...)` обессмыслила бы регрессионную проверку.
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        Promise.reject({
          code: "permissionDenied",
          params: {},
          message: "ошибка ввода-вывода: Отказано в доступе (os error 13)",
        }),
      ),
    });
    renderWithProviders(
      <ArchiveDialog
        source={local}
        dir="/home/out"
        mode={extractMode}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    await user.click(screen.getByTestId("archive-run"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Нет доступа");
    expect(alert).not.toHaveTextContent("[object Object]");
    expect(alert).not.toHaveTextContent("os error 13");
  });
});

describe("ArchiveDialog — общее", () => {
  it("предупреждение показывается только для remote", () => {
    const { rerender } = renderWithProviders(
      <ArchiveDialog
        source={local}
        dir="/home"
        mode={createMode}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={makeDeps()}
      />,
    );
    expect(screen.queryByTestId("archive-remote-warning")).not.toBeInTheDocument();
    rerender(
      <ArchiveDialog
        source={remote}
        dir="/srv"
        mode={createMode}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={makeDeps()}
      />,
    );
    expect(screen.getByTestId("archive-remote-warning")).toBeInTheDocument();
  });

  it("Escape и кнопка отмены закрывают диалог", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(
      <ArchiveDialog
        source={local}
        dir="/home"
        mode={createMode}
        onDone={vi.fn()}
        onClose={onClose}
        deps={makeDeps()}
      />,
    );
    await user.click(screen.getByTestId("archive-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
