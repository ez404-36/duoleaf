import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Bookmark } from "@/types/bookmarks";
import type { BookmarksBarDeps } from "./BookmarksBar";
import { renderWithProviders } from "@/test/renderWithProviders";
import { BookmarksBar } from "./BookmarksBar";

function local(id: string, name: string): Bookmark {
  return { id, name, kind: "local", path: `/${name}` };
}

function remote(id: string, name: string, alias: string): Bookmark {
  return { id, name, kind: "remote", path: `/${name}`, alias };
}

function makeDeps(overrides?: Partial<BookmarksBarDeps>): BookmarksBarDeps {
  return {
    list: vi.fn(() => Promise.resolve<Bookmark[]>([])),
    add: vi.fn(() => Promise.resolve("bm-new")),
    remove: vi.fn(() => Promise.resolve(true)),
    ...overrides,
  };
}

describe("BookmarksBar", () => {
  it("рендерит закладки из deps.list", async () => {
    const deps = makeDeps({
      list: vi.fn(() => Promise.resolve([local("1", "home"), remote("2", "srv", "web")])),
    });
    renderWithProviders(
      <BookmarksBar
        currentTarget={{ kind: "local", path: "/home" }}
        onOpen={vi.fn()}
        deps={deps}
      />,
    );
    expect(await screen.findByTestId("bookmark-1")).toHaveTextContent("home");
    const remoteChip = screen.getByTestId("bookmark-2");
    expect(remoteChip).toHaveTextContent("web:");
    expect(remoteChip).toHaveTextContent("srv");
  });

  it("клик по чипу вызывает onOpen с закладкой", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const deps = makeDeps({ list: vi.fn(() => Promise.resolve([local("1", "home")])) });
    renderWithProviders(
      <BookmarksBar
        currentTarget={{ kind: "local", path: "/x" }}
        onOpen={onOpen}
        deps={deps}
      />,
    );
    await screen.findByTestId("bookmark-1");
    await user.click(screen.getByRole("button", { name: "Открыть /home" }));
    expect(onOpen).toHaveBeenCalledWith(local("1", "home"));
  });

  it("кнопка добавления закладки добавляет текущий путь и перезагружает список", async () => {
    const user = userEvent.setup();
    const add = vi.fn(() => Promise.resolve("bm-new"));
    const list = vi
      .fn<() => Promise<Bookmark[]>>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([local("bm-new", "proj")]);
    renderWithProviders(
      <BookmarksBar
        currentTarget={{ kind: "local", path: "/home/proj" }}
        onOpen={vi.fn()}
        deps={makeDeps({ add, list })}
      />,
    );
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    await user.click(screen.getByTestId("bookmark-add"));
    expect(add).toHaveBeenCalledWith({ kind: "local", path: "/home/proj" });
    expect(await screen.findByTestId("bookmark-bm-new")).toBeInTheDocument();
  });

  it("кнопка добавления имеет доступную метку (не голая иконка без описания)", async () => {
    renderWithProviders(
      <BookmarksBar currentTarget={{ kind: "local", path: "/x" }} onOpen={vi.fn()} deps={makeDeps()} />,
    );
    expect(await screen.findByTestId("bookmark-add")).toHaveAccessibleName(
      "Добавить текущий путь в закладки",
    );
  });

  it("повторное добавление уже существующей закладки показывает info-toast, не создаёт дубликат", async () => {
    const user = userEvent.setup();
    // Backend идемпотентен: add для уже сохранённой цели возвращает id
    // существующей записи, а не создаёт новую (см. BookmarkStore::add).
    const add = vi.fn(() => Promise.resolve("1"));
    const list = vi.fn(() => Promise.resolve([local("1", "proj")]));
    renderWithProviders(
      <BookmarksBar
        currentTarget={{ kind: "local", path: "/home/proj" }}
        onOpen={vi.fn()}
        deps={makeDeps({ add, list })}
      />,
    );
    await screen.findByTestId("bookmark-1");
    await user.click(screen.getByTestId("bookmark-add"));
    expect(await screen.findByTestId("toast-info")).toHaveTextContent(
      "Путь уже есть в закладках: «proj»",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument(); // не error-баннер
    expect(screen.getAllByTestId("bookmark-1")).toHaveLength(1); // не задублировалось
    expect(list).toHaveBeenCalledTimes(1); // reload не вызывается — нет новых данных
  });

  it("«×» удаляет закладку и перезагружает список", async () => {
    const user = userEvent.setup();
    const remove = vi.fn(() => Promise.resolve(true));
    const list = vi
      .fn<() => Promise<Bookmark[]>>()
      .mockResolvedValueOnce([local("1", "home")])
      .mockResolvedValueOnce([]);
    renderWithProviders(
      <BookmarksBar
        currentTarget={{ kind: "local", path: "/x" }}
        onOpen={vi.fn()}
        deps={makeDeps({ remove, list })}
      />,
    );
    await screen.findByTestId("bookmark-1");
    await user.click(screen.getByTestId("bookmark-remove-1"));
    expect(remove).toHaveBeenCalledWith("1");
    await waitFor(() => {
      expect(screen.queryByTestId("bookmark-1")).not.toBeInTheDocument();
    });
  });

  it("показывает ошибку загрузки списка", async () => {
    const deps = makeDeps({ list: vi.fn(() => Promise.reject(new Error("сбой загрузки"))) });
    renderWithProviders(
      <BookmarksBar
        currentTarget={{ kind: "local", path: "/x" }}
        onOpen={vi.fn()}
        deps={deps}
      />,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("сбой загрузки");
  });

  it("показывает ошибку добавления", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ add: vi.fn(() => Promise.reject(new Error("нельзя добавить"))) });
    renderWithProviders(
      <BookmarksBar
        currentTarget={{ kind: "local", path: "/x" }}
        onOpen={vi.fn()}
        deps={deps}
      />,
    );
    await user.click(screen.getByTestId("bookmark-add"));
    expect(await screen.findByRole("alert")).toHaveTextContent("нельзя добавить");
  });

  it("показывает ошибку удаления", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      list: vi.fn(() => Promise.resolve([local("1", "home")])),
      remove: vi.fn(() => Promise.reject(new Error("нельзя удалить"))),
    });
    renderWithProviders(
      <BookmarksBar
        currentTarget={{ kind: "local", path: "/x" }}
        onOpen={vi.fn()}
        deps={deps}
      />,
    );
    await screen.findByTestId("bookmark-1");
    await user.click(screen.getByTestId("bookmark-remove-1"));
    expect(await screen.findByRole("alert")).toHaveTextContent("нельзя удалить");
  });

  it("не-Error сбой добавления приводится к строке", async () => {
    const user = userEvent.setup();
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    const deps = makeDeps({ add: vi.fn(() => Promise.reject("строковый сбой добавления")) });
    renderWithProviders(
      <BookmarksBar currentTarget={{ kind: "local", path: "/x" }} onOpen={vi.fn()} deps={deps} />,
    );
    await user.click(screen.getByTestId("bookmark-add"));
    expect(await screen.findByRole("alert")).toHaveTextContent("строковый сбой добавления");
  });

  it("не-Error сбой загрузки списка приводится к строке", async () => {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    const deps = makeDeps({ list: vi.fn(() => Promise.reject("строковый сбой")) });
    renderWithProviders(
      <BookmarksBar currentTarget={{ kind: "local", path: "/x" }} onOpen={vi.fn()} deps={deps} />,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("строковый сбой");
  });

  it("не-Error сбой удаления приводится к строке", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      list: vi.fn(() => Promise.resolve([local("1", "home")])),
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      remove: vi.fn(() => Promise.reject("строковый сбой удаления")),
    });
    renderWithProviders(
      <BookmarksBar currentTarget={{ kind: "local", path: "/x" }} onOpen={vi.fn()} deps={deps} />,
    );
    await screen.findByTestId("bookmark-1");
    await user.click(screen.getByTestId("bookmark-remove-1"));
    expect(await screen.findByRole("alert")).toHaveTextContent("строковый сбой удаления");
  });

});
