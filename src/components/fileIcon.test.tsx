import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { FileEntry, FileKind } from "@/types/sftp";
import { FileTypeIcon } from "./fileIcon";

/** Строит запись ФС с заданным именем/типом (прочие поля не влияют на иконку). */
function entry(name: string, kind: FileKind = "file"): FileEntry {
  return {
    name,
    kind,
    size: 0,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: null,
    birthtime: null,
  };
}

describe("FileTypeIcon", () => {
  describe("монохромный kind-фолбэк (нет цветной иконки)", () => {
    const kinds: readonly FileKind[] = ["directory", "file", "symlink", "other"];

    it.each(kinds)("рендерит kind-иконку для типа %s без расширения", (kind) => {
      // Имя без расширения и не спец-имя → цветной иконки нет → фолбэк по kind.
      render(<FileTypeIcon entry={entry("plainname", kind)} />);
      const el = screen.getByTestId(`file-icon-${kind}`);
      expect(el).toBeInTheDocument();
      expect(el.querySelector("svg")).not.toBeNull();
      expect(el).toHaveAttribute("aria-hidden", "true");
    });

    it("директория с «расширением» в имени всё равно kind-фолбэк", () => {
      // Директория никогда не получает цветную иконку (резолвер вернёт null).
      render(<FileTypeIcon entry={entry("src.ts", "directory")} />);
      expect(screen.getByTestId("file-icon-directory")).toBeInTheDocument();
      expect(screen.queryByTestId("file-icon-ext-typescript")).not.toBeInTheDocument();
    });

    it("неизвестное расширение → kind-фолбэк file", () => {
      render(<FileTypeIcon entry={entry("data.zzz", "file")} />);
      expect(screen.getByTestId("file-icon-file")).toBeInTheDocument();
    });
  });

  describe("цветная иконка по расширению/имени", () => {
    it("файл с известным расширением рендерит <img>-ассет", () => {
      render(<FileTypeIcon entry={entry("main.ts")} />);
      const el = screen.getByTestId("file-icon-ext-typescript");
      expect(el).toBeInTheDocument();
      const img = el.querySelector("img");
      expect(img).not.toBeNull();
      // Декоративность: alt пустой, обёртка aria-hidden.
      expect(img).toHaveAttribute("alt", "");
      expect(el).toHaveAttribute("aria-hidden", "true");
      // src — строка-URL ассета (в тесте это путь/строка, не пусто).
      expect(img?.getAttribute("src")).toBeTruthy();
    });

    it("спец-имя файла (package.json) → своя иконка (nodejs)", () => {
      render(<FileTypeIcon entry={entry("package.json")} />);
      expect(screen.getByTestId("file-icon-ext-nodejs")).toBeInTheDocument();
    });

    it("регистр расширения не важен (IMG.PNG → image)", () => {
      render(<FileTypeIcon entry={entry("IMG.PNG")} />);
      expect(screen.getByTestId("file-icon-ext-image")).toBeInTheDocument();
    });

    it("двойное расширение берёт последний сегмент (.tar.gz → zip)", () => {
      render(<FileTypeIcon entry={entry("backup.tar.gz")} />);
      expect(screen.getByTestId("file-icon-ext-zip")).toBeInTheDocument();
    });

    it("симлинк с известным расширением тоже получает цветную иконку", () => {
      // Резолвер смотрит на расширение независимо от kind (кроме directory).
      render(<FileTypeIcon entry={entry("link.js", "symlink")} />);
      expect(screen.getByTestId("file-icon-ext-javascript")).toBeInTheDocument();
    });
  });
});
