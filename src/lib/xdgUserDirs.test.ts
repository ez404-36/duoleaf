import { describe, expect, it } from "vitest";
import { matchesFromListing, parseUserDirs, userDirsConfigPath } from "./xdgUserDirs";
import type { FileEntry } from "@/types/sftp";

function dir(name: string): FileEntry {
  return {
    name,
    kind: "directory",
    size: null,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: 0,
    birthtime: null,
  };
}

describe("xdgUserDirs", () => {
  describe("parseUserDirs", () => {
    it("интерполирует $HOME, тильду, снимает кавычки, пропускает чужие ключи", () => {
      const parsed = parseUserDirs(
        [
          "# комментарий",
          'XDG_DESKTOP_DIR="$HOME/Рабочий стол"',
          'XDG_DOCUMENTS_DIR="$HOME/Документы"',
          "XDG_DOWNLOAD_DIR=/opt/downloads",
          "XDG_MUSIC_DIR=~/Музыка",
          'XDG_PICTURES_DIR="$HOME/Изображения"',
          "XDG_VIDEOS_DIR=relative/path",
          "мусорная строка",
        ].join("\n"),
        "/home/u",
      );
      expect(parsed).toEqual({
        documents: "/home/u/Документы",
        downloads: "/opt/downloads",
        music: "/home/u/Музыка",
        pictures: "/home/u/Изображения",
      });
    });

    it("$HOME без слэша и равный home путь отбрасываются", () => {
      const parsed = parseUserDirs(
        'XDG_DOCUMENTS_DIR="$HOME"\nXDG_DOWNLOAD_DIR="$HOME"',
        "/home/u",
      );
      expect(parsed).toEqual({});
    });

    it("пустой конфиг — пустой результат (триггер fallback в сайдбаре)", () => {
      expect(parseUserDirs("", "/home/u")).toEqual({});
    });
  });

  describe("matchesFromListing", () => {
    it("сопоставляет локализованные имена и macOS Movies, файлы игнорирует", () => {
      const matches = matchesFromListing("/home/u", [
        dir("Документы"),
        dir("Загрузки"),
        { ...dir("Музыка"), kind: "file" },
        dir("Изображения"),
        dir("Movies"),
        dir("unknown-folder"),
      ]);
      expect(matches).toEqual([
        { role: "documents", name: "Документы", path: "/home/u/Документы" },
        { role: "downloads", name: "Загрузки", path: "/home/u/Загрузки" },
        { role: "pictures", name: "Изображения", path: "/home/u/Изображения" },
        { role: "videos", name: "Movies", path: "/home/u/Movies" },
      ]);
    });

    it("английские имена — тоже кандидаты", () => {
      const matches = matchesFromListing("/Users/u", [
        dir("Documents"),
        dir("Downloads"),
        dir("Music"),
        dir("Pictures"),
        dir("Videos"),
      ]);
      expect(matches).toEqual([
        { role: "documents", name: "Documents", path: "/Users/u/Documents" },
        { role: "downloads", name: "Downloads", path: "/Users/u/Downloads" },
        { role: "music", name: "Music", path: "/Users/u/Music" },
        { role: "pictures", name: "Pictures", path: "/Users/u/Pictures" },
        { role: "videos", name: "Videos", path: "/Users/u/Videos" },
      ]);
    });

    it("сосуществующие локализованная и английская папки — оба совпадения", () => {
      const matches = matchesFromListing("/home/u", [dir("Загрузки"), dir("Downloads")]);
      expect(matches).toEqual([
        { role: "downloads", name: "Загрузки", path: "/home/u/Загрузки" },
        { role: "downloads", name: "Downloads", path: "/home/u/Downloads" },
      ]);
    });

    it("пустой листинг — пустой результат", () => {
      expect(matchesFromListing("/home/u", [])).toEqual([]);
    });
  });

  describe("userDirsConfigPath", () => {
    it("строит путь .config/user-dirs.dirs внутри home", () => {
      expect(userDirsConfigPath("/home/u")).toBe("/home/u/.config/user-dirs.dirs");
    });
  });
});
