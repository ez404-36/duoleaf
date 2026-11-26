import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { HistoryDialog } from "./HistoryDialog";
import type { HotlistDialogDeps } from "./HotlistDialog";

const historyEntry = {
  kind: "local",
  path: "/var/log",
  visitedAt: 1,
} as const;

const recentFile = {
  kind: "local",
  path: "/var/log/app.log",
  action: "opened",
  accessedAt: 2,
} as const;

function deps(): HotlistDialogDeps {
  return {
    listBookmarks: vi.fn(() => Promise.reject(new Error("bookmarks must not load in history"))),
    listHistory: vi.fn(() => Promise.resolve([historyEntry])),
    listRecentFiles: vi.fn(() => Promise.resolve([recentFile])),
  };
}

describe("HistoryDialog", () => {
  it("разделяет историю папок и файлов по вкладкам", async () => {
    const user = userEvent.setup();
    renderWithProviders(<HistoryDialog onOpen={vi.fn()} onClose={vi.fn()} deps={deps()} />);

    expect(await screen.findByTestId("history-dialog")).toHaveAccessibleName("История");
    expect(screen.getByTestId("hotlist-history-0")).toBeInTheDocument();
    expect(screen.queryByTestId("hotlist-recent-0")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("hotlist-tab-files"));
    expect(screen.getByTestId("hotlist-recent-0")).toBeInTheDocument();
    expect(screen.queryByTestId("hotlist-history-0")).not.toBeInTheDocument();
  });
});
