import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FileEntry } from "@/types/sftp";
import { renderWithProviders } from "@/test/renderWithProviders";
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

describe("PropertiesDialog", () => {
  it("рендерит путь и rwx-матрицу", () => {
    renderWithProviders(
      <PropertiesDialog entry={entry()} path="/home/file.txt" onApply={vi.fn()} onClose={vi.fn()} />,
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
      <PropertiesDialog entry={entry()} path="/f" onApply={vi.fn()} onClose={vi.fn()} />,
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
        path="/f"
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
        path="/f"
        onApply={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByTestId("birthtime-display")).toHaveTextContent("—");
  });

  it("октальный ввод синхронизирует матрицу", () => {
    renderWithProviders(<PropertiesDialog entry={entry()} path="/f" onApply={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByTestId("octal-input")).toHaveValue("644");
  });

  it("переключение чекбокса обновляет октальное поле", async () => {
    const user = userEvent.setup();
    renderWithProviders(<PropertiesDialog entry={entry()} path="/f" onApply={vi.fn()} onClose={vi.fn()} />);
    await user.click(screen.getByTestId("perm-group-write"));
    expect(screen.getByTestId("octal-input")).toHaveValue("664");
  });

  it("октальный ввод обновляет чекбоксы", async () => {
    const user = userEvent.setup();
    renderWithProviders(<PropertiesDialog entry={entry()} path="/f" onApply={vi.fn()} onClose={vi.fn()} />);
    const octal = screen.getByTestId("octal-input");
    await user.clear(octal);
    await user.type(octal, "755");
    expect(screen.getByTestId("perm-owner-execute")).toBeChecked();
    expect(screen.getByTestId("perm-group-execute")).toBeChecked();
  });

  it("некорректный октальный ввод помечается и блокирует применение", async () => {
    const user = userEvent.setup();
    renderWithProviders(<PropertiesDialog entry={entry()} path="/f" onApply={vi.fn()} onClose={vi.fn()} />);
    const octal = screen.getByTestId("octal-input");
    await user.clear(octal);
    await user.type(octal, "999");
    expect(octal).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByTestId("apply-button")).toBeDisabled();
  });

  it("кнопка Применить отключена без изменений", () => {
    renderWithProviders(<PropertiesDialog entry={entry()} path="/f" onApply={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByTestId("apply-button")).toBeDisabled();
  });

  it("применяет только изменённый mode", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn(() => Promise.resolve());
    renderWithProviders(<PropertiesDialog entry={entry()} path="/f" onApply={onApply} onClose={vi.fn()} />);
    await user.click(screen.getByTestId("perm-group-write")); // 644 → 664
    await user.click(screen.getByTestId("apply-button"));
    expect(onApply).toHaveBeenCalledWith({ mode: 0o664 });
  });

  it("применяет изменённый uid", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn(() => Promise.resolve());
    renderWithProviders(<PropertiesDialog entry={entry()} path="/f" onApply={onApply} onClose={vi.fn()} />);
    const uid = screen.getByTestId("uid-input");
    await user.clear(uid);
    await user.type(uid, "0");
    await user.click(screen.getByTestId("apply-button"));
    expect(onApply).toHaveBeenCalledWith({ uid: 0 });
  });

  it("применяет изменённый mtime", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn(() => Promise.resolve());
    renderWithProviders(<PropertiesDialog entry={entry()} path="/f" onApply={onApply} onClose={vi.fn()} />);
    const mtime = screen.getByTestId("mtime-input");
    await user.clear(mtime);
    await user.type(mtime, "999");
    await user.click(screen.getByTestId("apply-button"));
    expect(onApply).toHaveBeenCalledWith({ mtime: 999 });
  });

  it("некорректный uid помечается и блокирует", async () => {
    const user = userEvent.setup();
    renderWithProviders(<PropertiesDialog entry={entry()} path="/f" onApply={vi.fn()} onClose={vi.fn()} />);
    const uid = screen.getByTestId("uid-input");
    await user.clear(uid);
    await user.type(uid, "abc");
    expect(screen.getByTestId("apply-button")).toBeDisabled();
  });

  it("показывает ошибку применения (напр. chown denied)", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn(() => Promise.reject(new Error("Permission denied")));
    renderWithProviders(<PropertiesDialog entry={entry()} path="/f" onApply={onApply} onClose={vi.fn()} />);
    await user.click(screen.getByTestId("perm-group-write"));
    await user.click(screen.getByTestId("apply-button"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Permission denied");
  });

  it("Windows-деградация: mode скрыт при null-правах", () => {
    renderWithProviders(
      <PropertiesDialog
        entry={entry({ permissions: null })}
        path="/f"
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
        path="/f"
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
        path="/f"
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
      <PropertiesDialog entry={entry()} path="/f" onApply={vi.fn()} onClose={onClose} />,
    );
    await user.click(screen.getByText("Отмена"));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(<PropertiesDialog entry={entry()} path="/f" onApply={vi.fn()} onClose={onClose} />);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);

    await user.click(screen.getByTestId("properties-dialog").parentElement!);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("клик по диалогу не закрывает", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<PropertiesDialog entry={entry()} path="/f" onApply={vi.fn()} onClose={onClose} />);
    await user.click(screen.getByTestId("properties-dialog"));
    expect(onClose).not.toHaveBeenCalled();
  });
});
