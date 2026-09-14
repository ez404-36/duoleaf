import { describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileEntry } from "@/types/sftp";
import type { DirSizeDoneEvent, DirSizeProgressEvent } from "@/types/dirSize";
import type { DirSizeHandle, DirSizeHandlers } from "@/services/dirSize";
import { renderWithProviders } from "@/test/renderWithProviders";
import { FsError } from "@/types/fsError";
import type { PropertiesDialogDeps } from "./PropertiesDialog";
import { PropertiesDialog } from "./PropertiesDialog";

function entry(overrides?: Partial<FileEntry>): FileEntry {
  return {
    name: "file.txt",
    kind: "file",
    size: 100,
    uid: 1000,
    gid: 1000,
    permissions: 0o644,
    atime: 100,
    mtime: 200,
    birthtime: 50,
    ...overrides,
  };
}

/** Строит deps, захватывающие handlers для ручной эмуляции стрима размера. */
function makeDirSizeDeps(overrides?: Partial<PropertiesDialogDeps>): {
  deps: PropertiesDialogDeps;
  emitProgress: (progress: DirSizeProgressEvent) => void;
  emitDone: (done: Partial<DirSizeDoneEvent>) => void;
  cancel: ReturnType<typeof vi.fn>;
} {
  let handlers: DirSizeHandlers | null = null;
  const cancel = vi.fn(() => Promise.resolve());
  const handle: DirSizeHandle = { cancel };
  const startDirSize: PropertiesDialogDeps["startDirSize"] = (_source, _path, h) => {
    handlers = h;
    return Promise.resolve(handle);
  };
  const deps: PropertiesDialogDeps = {
    startDirSize: vi.fn(startDirSize),
    ...overrides,
  };
  return {
    deps,
    emitProgress: (progress) =>
      act(() => {
        handlers?.onProgress(progress);
      }),
    emitDone: (done) =>
      act(() => {
        handlers?.onDone({
          id: "x",
          bytes: 0,
          entries: 0,
          cancelled: false,
          errors: [],
          ...done,
        });
      }),
    cancel,
  };
}

describe("PropertiesDialog", () => {
  it("рендерит путь и rwx-матрицу", () => {
    renderWithProviders(
      <PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/home/file.txt" onApply={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.getByTestId("properties-dialog")).toBeInTheDocument();
    expect(screen.getByText("/home/file.txt")).toBeInTheDocument();
    // 0o644: owner rw, group r, other r
    expect(screen.getByTestId("perm-owner-read")).toBeChecked();
    expect(screen.getByTestId("perm-owner-write")).toBeChecked();
    expect(screen.getByTestId("perm-owner-execute")).not.toBeChecked();
    expect(screen.getByTestId("perm-group-write")).not.toBeChecked();
  });

  it("права показаны человекочитаемыми названиями, не r/w/x", () => {
    renderWithProviders(
      <PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.getByTestId("perm-owner-read")).toHaveAccessibleName("Владелец Чтение");
    expect(screen.getByTestId("perm-owner-write")).toHaveAccessibleName("Владелец Запись");
    expect(screen.getByTestId("perm-owner-execute")).toHaveAccessibleName("Владелец Выполнение");
  });

  it("показывает дату создания и изменения в формате '27 января 2026 15:01:34'", () => {
    // 2024-06-15T12:30:45Z
    renderWithProviders(
      <PropertiesDialog
        entry={entry({ birthtime: 1_718_454_645, mtime: 1_718_454_645 })}
        source={{ kind: "local" }} path="/f"
        onApply={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    const birthtime = screen.getByTestId("birthtime-display");
    const mtimeDisplay = screen.getByTestId("mtime-display");
    expect(birthtime).toHaveTextContent(/^\d{1,2} [а-яё]+ \d{4} \d{2}:\d{2}:\d{2}$/i);
    expect(birthtime).toHaveTextContent("2024");
    expect(mtimeDisplay).toHaveTextContent(/^\d{1,2} [а-яё]+ \d{4} \d{2}:\d{2}:\d{2}$/i);
  });

  it("birthtime=null показывает прочерк (Windows/SFTP-деградация)", () => {
    renderWithProviders(
      <PropertiesDialog
        entry={entry({ birthtime: null })}
        source={{ kind: "local" }} path="/f"
        onApply={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByTestId("birthtime-display")).toHaveTextContent("—");
  });

  it("октальный ввод синхронизирует матрицу", () => {
    renderWithProviders(<PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByTestId("octal-input")).toHaveValue("644");
  });

  it("переключение чекбокса обновляет октальное поле", async () => {
    const user = userEvent.setup();
    renderWithProviders(<PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={vi.fn()} onClose={vi.fn()} />);
    await user.click(screen.getByTestId("perm-group-write"));
    expect(screen.getByTestId("octal-input")).toHaveValue("664");
  });

  it("октальный ввод обновляет чекбоксы", async () => {
    const user = userEvent.setup();
    renderWithProviders(<PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={vi.fn()} onClose={vi.fn()} />);
    const octal = screen.getByTestId("octal-input");
    await user.clear(octal);
    await user.type(octal, "755");
    expect(screen.getByTestId("perm-owner-execute")).toBeChecked();
    expect(screen.getByTestId("perm-group-execute")).toBeChecked();
  });

  it("некорректный октальный ввод помечается и блокирует применение", async () => {
    const user = userEvent.setup();
    renderWithProviders(<PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={vi.fn()} onClose={vi.fn()} />);
    const octal = screen.getByTestId("octal-input");
    await user.clear(octal);
    await user.type(octal, "999");
    expect(octal).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("apply-button")).toBeDisabled();
  });

  it("кнопка Применить отключена без изменений", () => {
    renderWithProviders(<PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByTestId("apply-button")).toBeDisabled();
  });

  it("применяет только изменённый mode", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn(() => Promise.resolve());
    renderWithProviders(<PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={onApply} onClose={vi.fn()} />);
    await user.click(screen.getByTestId("perm-group-write")); // 644 → 664
    await user.click(screen.getByTestId("apply-button"));
    expect(onApply).toHaveBeenCalledWith({ mode: 0o664 });
  });

  it("применяет изменённый uid", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn(() => Promise.resolve());
    renderWithProviders(<PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={onApply} onClose={vi.fn()} />);
    const uid = screen.getByTestId("uid-input");
    await user.clear(uid);
    await user.type(uid, "0");
    await user.click(screen.getByTestId("apply-button"));
    expect(onApply).toHaveBeenCalledWith({ uid: 0 });
  });

  it("применяет изменённый mtime", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn(() => Promise.resolve());
    renderWithProviders(<PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={onApply} onClose={vi.fn()} />);
    const mtime = screen.getByTestId("mtime-input");
    await user.clear(mtime);
    await user.type(mtime, "999");
    await user.click(screen.getByTestId("apply-button"));
    expect(onApply).toHaveBeenCalledWith({ mtime: 999 });
  });

  it("некорректный uid помечается и блокирует", async () => {
    const user = userEvent.setup();
    renderWithProviders(<PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={vi.fn()} onClose={vi.fn()} />);
    const uid = screen.getByTestId("uid-input");
    await user.clear(uid);
    await user.type(uid, "abc");
    expect(screen.getByTestId("apply-button")).toBeDisabled();
  });

  it("показывает ошибку применения (напр. chown denied)", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn(() => Promise.reject(new Error("Permission denied")));
    renderWithProviders(<PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={onApply} onClose={vi.fn()} />);
    await user.click(screen.getByTestId("perm-group-write"));
    await user.click(screen.getByTestId("apply-button"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Permission denied");
  });

  // Ожидаемая ошибка (chown на remote) обязана показываться переведённой, а не
  // дампом `os error 13` в локали ОС — это её единственный путь до UI.
  it("переводит структурную ошибку применения атрибутов по коду", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn(() =>
      Promise.reject(
        new FsError("permissionDenied", "ошибка ввода-вывода: Отказано в доступе (os error 13)"),
      ),
    );
    renderWithProviders(
      <PropertiesDialog
        entry={entry()}
        source={{ kind: "local" }}
        path="/f"
        onApply={onApply}
        onClose={vi.fn()}
      />,
    );
    await user.click(screen.getByTestId("perm-group-write"));
    await user.click(screen.getByTestId("apply-button"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Нет доступа");
    expect(alert).not.toHaveTextContent("os error 13");
  });

  it("Windows-деградация: mode скрыт при null-правах", () => {
    renderWithProviders(
      <PropertiesDialog
        entry={entry({ permissions: null })}
        source={{ kind: "local" }} path="/f"
        onApply={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByTestId("mode-degraded")).toBeInTheDocument();
    expect(screen.queryByTestId("octal-input")).not.toBeInTheDocument();
  });

  it("Windows-деградация: uid/gid скрыты при null", () => {
    renderWithProviders(
      <PropertiesDialog
        entry={entry({ uid: null, gid: null })}
        source={{ kind: "local" }} path="/f"
        onApply={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByTestId("owner-degraded")).toBeInTheDocument();
    expect(screen.queryByTestId("uid-input")).not.toBeInTheDocument();
  });

  it("показывает цель симлинка", () => {
    renderWithProviders(
      <PropertiesDialog
        entry={entry({ kind: "symlink" })}
        source={{ kind: "local" }} path="/f"
        symlinkTarget="/target/path"
        onApply={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByTestId("symlink-target")).toHaveTextContent("/target/path");
  });

  it("закрывается по Отмена / Escape / клику на оверлей", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const { rerender } = renderWithProviders(
      <PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={vi.fn()} onClose={onClose} />,
    );
    await user.click(screen.getByText("Отмена"));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(<PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={vi.fn()} onClose={onClose} />);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);

    await user.click(screen.getByTestId("properties-dialog").parentElement!);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("клик по диалогу не закрывает", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={vi.fn()} onClose={onClose} />);
    await user.click(screen.getByTestId("properties-dialog"));
    expect(onClose).not.toHaveBeenCalled();
  });

  describe("подсчёт размера папки", () => {
    it("для файла не запускает подсчёт и не показывает секцию", () => {
      const { deps } = makeDirSizeDeps();
      renderWithProviders(
        <PropertiesDialog entry={entry()} source={{ kind: "local" }} path="/f" onApply={vi.fn()} onClose={vi.fn()} deps={deps} />,
      );
      expect(deps.startDirSize).not.toHaveBeenCalled();
      expect(screen.queryByText("Размер")).not.toBeInTheDocument();
    });

    it("для директории запускает подсчёт и показывает лоадер", async () => {
      const { deps } = makeDirSizeDeps();
      renderWithProviders(
        <PropertiesDialog
          entry={entry({ kind: "directory", size: null })}
          source={{ kind: "local" }}
          path="/dir"
          onApply={vi.fn()}
          onClose={vi.fn()}
          deps={deps}
        />,
      );
      await waitFor(() =>
        expect(deps.startDirSize).toHaveBeenCalledWith(
          { kind: "local" },
          "/dir",
          expect.anything(),
        ),
      );
      expect(screen.getByTestId("dir-size-spinner")).toBeInTheDocument();
      expect(screen.getByTestId("dir-size-counting")).toBeInTheDocument();
    });

    it("обновляет промежуточный прогресс во время подсчёта", async () => {
      const h = makeDirSizeDeps();
      renderWithProviders(
        <PropertiesDialog
          entry={entry({ kind: "directory", size: null })}
          source={{ kind: "local" }}
          path="/dir"
          onApply={vi.fn()}
          onClose={vi.fn()}
          deps={h.deps}
        />,
      );
      await waitFor(() => expect(h.deps.startDirSize).toHaveBeenCalled());
      h.emitProgress({ id: "x", bytes: 2048, entries: 7 });
      expect(await screen.findByTestId("dir-size-counting")).toHaveTextContent("7");
    });

    it("показывает итоговый размер по завершении подсчёта (убирает лоадер)", async () => {
      const h = makeDirSizeDeps();
      renderWithProviders(
        <PropertiesDialog
          entry={entry({ kind: "directory", size: null })}
          source={{ kind: "local" }}
          path="/dir"
          onApply={vi.fn()}
          onClose={vi.fn()}
          deps={h.deps}
        />,
      );
      await waitFor(() => expect(h.deps.startDirSize).toHaveBeenCalled());
      h.emitDone({ bytes: 3072, entries: 12 });
      expect(await screen.findByTestId("dir-size-done")).toBeInTheDocument();
      expect(screen.queryByTestId("dir-size-spinner")).not.toBeInTheDocument();
    });

    it("показывает число ошибок обхода поддиректорий, не считая их крахом", async () => {
      const h = makeDirSizeDeps();
      renderWithProviders(
        <PropertiesDialog
          entry={entry({ kind: "directory", size: null })}
          source={{ kind: "local" }}
          path="/dir"
          onApply={vi.fn()}
          onClose={vi.fn()}
          deps={h.deps}
        />,
      );
      await waitFor(() => expect(h.deps.startDirSize).toHaveBeenCalled());
      h.emitDone({
        bytes: 100,
        entries: 1,
        errors: [{ path: "/dir/locked", reason: "Permission denied" }],
      });
      const errors = await screen.findByTestId("dir-size-errors");
      expect(errors).toHaveTextContent("1");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("показывает предупреждение, если запуск подсчёта упал", async () => {
      const deps: PropertiesDialogDeps = {
        startDirSize: vi.fn(() => Promise.reject(new Error("нет сессии"))),
      };
      renderWithProviders(
        <PropertiesDialog
          entry={entry({ kind: "directory", size: null })}
          source={{ kind: "local" }}
          path="/dir"
          onApply={vi.fn()}
          onClose={vi.fn()}
          deps={deps}
        />,
      );
      expect(await screen.findByTestId("dir-size-error")).toHaveTextContent("нет сессии");
    });

    // Отказ обхода по правам обязан переводиться по коду, а не печататься
    // дампом ОС в её локали (`(os error 13)`).
    it("переводит структурную ошибку подсчёта по коду", async () => {
      const deps: PropertiesDialogDeps = {
        startDirSize: vi.fn(() =>
          Promise.reject(
            new FsError(
              "permissionDenied",
              "ошибка ввода-вывода: Отказано в доступе (os error 13)",
            ),
          ),
        ),
      };
      renderWithProviders(
        <PropertiesDialog
          entry={entry({ kind: "directory", size: null })}
          source={{ kind: "local" }}
          path="/dir"
          onApply={vi.fn()}
          onClose={vi.fn()}
          deps={deps}
        />,
      );
      const error = await screen.findByTestId("dir-size-error");
      expect(error).toHaveTextContent("Нет доступа");
      expect(error).not.toHaveTextContent("os error 13");
    });

    it("переводит ту же ошибку подсчёта на выбранную локаль", async () => {
      const deps: PropertiesDialogDeps = {
        startDirSize: vi.fn(() => Promise.reject(new FsError("permissionDenied", "os error 13"))),
      };
      renderWithProviders(
        <PropertiesDialog
          entry={entry({ kind: "directory", size: null })}
          source={{ kind: "local" }}
          path="/dir"
          onApply={vi.fn()}
          onClose={vi.fn()}
          deps={deps}
        />,
        { locale: "en" },
      );
      expect(await screen.findByTestId("dir-size-error")).toHaveTextContent("Access denied");
    });

    it("отменяет подсчёт при закрытии диалога (размонтировании)", async () => {
      const h = makeDirSizeDeps();
      const { unmount } = renderWithProviders(
        <PropertiesDialog
          entry={entry({ kind: "directory", size: null })}
          source={{ kind: "local" }}
          path="/dir"
          onApply={vi.fn()}
          onClose={vi.fn()}
          deps={h.deps}
        />,
      );
      await waitFor(() => expect(h.deps.startDirSize).toHaveBeenCalled());
      unmount();
      expect(h.cancel).toHaveBeenCalled();
    });
  });
});

describe("PropertiesDialog: MTP", () => {
  it("скрывает POSIX-права и владельца, но показывает время", () => {
    const startDirSize = vi.fn(() => Promise.reject(new Error("not directory")));
    renderWithProviders(
      <PropertiesDialog
        entry={entry({ kind: "directory", permissions: null, uid: null, gid: null })}
        source={{ kind: "mtp", deviceId: "phone", storageId: 1 }}
        path="/DCIM"
        onApply={vi.fn()}
        onClose={vi.fn()}
        deps={{ startDirSize }}
      />,
    );
    expect(screen.queryByTestId("octal-input")).not.toBeInTheDocument();
    expect(screen.queryByTestId("uid-input")).not.toBeInTheDocument();
    expect(screen.queryByTestId("gid-input")).not.toBeInTheDocument();
    expect(screen.getByTestId("mtime-input")).toBeInTheDocument();
  });
});
