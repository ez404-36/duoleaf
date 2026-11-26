import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { FavoritesDialog } from "./FavoritesDialog";
import dialogStyles from "./HotlistDialog.module.css";
import type { HotlistDialogDeps } from "./HotlistDialog";
import truncatedStyles from "@/ui/TruncatedText.module.css";

const bookmark = {
  id: "1",
  name: "project",
  kind: "local",
  path: "/project",
  entryKind: "directory",
} as const;

const favoriteFile = {
  id: "2",
  name: "notes.md",
  kind: "local",
  path: "/project/notes.md",
  entryKind: "file",
} as const;

function deps(): HotlistDialogDeps {
  return {
    listBookmarks: vi.fn(() => Promise.resolve([bookmark, favoriteFile])),
    listHistory: vi.fn(() => Promise.reject(new Error("history must not load in favorites"))),
    listRecentFiles: vi.fn(() => Promise.reject(new Error("recent files must not load in favorites"))),
  };
}

describe("FavoritesDialog", () => {
  it("разделяет избранные папки и файлы по вкладкам", async () => {
    const user = userEvent.setup();
    renderWithProviders(<FavoritesDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps()} />);

    expect(await screen.findByTestId("favorites-dialog")).toHaveAccessibleName("Избранное");
    expect(screen.getByTestId("hotlist-bookmark-1")).toBeInTheDocument();
    const path = screen.getByTestId("hotlist-path-1");
    expect(path.querySelector(`.${truncatedStyles.highlight}`)).toHaveTextContent("project");
    // Имя больше не дублируется отдельным элементом слева от полного пути.
    expect(document.querySelector(`.${dialogStyles.itemName}`)).toBeNull();
    expect(screen.queryByTestId("hotlist-bookmark-2")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("hotlist-tab-files"));
    expect(screen.getByTestId("hotlist-bookmark-2")).toBeInTheDocument();
    expect(screen.queryByTestId("hotlist-bookmark-1")).not.toBeInTheDocument();
  });
});
