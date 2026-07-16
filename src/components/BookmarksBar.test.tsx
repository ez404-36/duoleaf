import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Bookmark } from "@/types/bookmarks";
import type { BookmarksBarDeps } from "./BookmarksBar";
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
    render(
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
    render(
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

  it("«+» добавляет текущий путь и перезагружает список", async () => {
    const user = userEvent.setup();
    const add = vi.fn(() => Promise.resolve("bm-new"));
    const list = vi
      .fn<() => Promise<Bookmark[]>>()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([local("bm-new", "proj")]);
    render(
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

  it("«×» удаляет закладку и перезагружает список", async () => {
    const user = userEvent.setup();
    const remove = vi.fn(() => Promise.resolve(true));
    const list = vi
      .fn<() => Promise<Bookmark[]>>()
      .mockResolvedValueOnce([local("1", "home")])
      .mockResolvedValueOnce([]);
    render(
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
    render(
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
    render(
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
    render(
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
});
