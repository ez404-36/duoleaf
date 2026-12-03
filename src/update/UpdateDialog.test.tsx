import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getVersion } from "@tauri-apps/api/app";
import { UpdateDialog } from "./UpdateDialog";
import {
  checkForUpdate,
  closeUpdateDialog,
  openUpdateDialog,
  resetUpdateStore,
} from "./updateStore";
import { openReleasePage } from "./releases";
import { renderWithProviders } from "@/test/renderWithProviders";

vi.mock("./releases", () => ({
  openReleasePage: vi.fn(() => Promise.resolve()),
}));
import { check, Update } from "@tauri-apps/plugin-updater";


const checkMock = vi.mocked(check);
const getVersionMock = vi.mocked(getVersion);
const openReleasePageMock = vi.mocked(openReleasePage);

async function showAvailableUpdate(): Promise<void> {
  const update = new Update({
    rid: 1,
    currentVersion: "0.1.0",
    version: "0.2.0",
    body: "Added auto-update",
    rawJson: {},
  });
  update.downloadAndInstall = vi.fn(() => Promise.resolve());
  checkMock.mockResolvedValueOnce(update);
  await checkForUpdate();
  openUpdateDialog();
}

describe("UpdateDialog", () => {
  beforeEach(() => {
    resetUpdateStore();
    checkMock.mockReset();
    getVersionMock.mockReset();
    getVersionMock.mockResolvedValue("0.1.0");
    openReleasePageMock.mockClear();
  });

  it("не рендерится без найденного обновления", () => {
    renderWithProviders(<UpdateDialog />);
    expect(screen.queryByTestId("update-dialog")).not.toBeInTheDocument();
  });

  it("показывает версии, заметки и кнопки установки", async () => {
    await showAvailableUpdate();
    renderWithProviders(<UpdateDialog />);
    expect(screen.getByTestId("update-dialog")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId("update-version")).toHaveTextContent("v0.1.0 → v0.2.0"),
    );
    expect(screen.getByTestId("update-notes")).toHaveTextContent("Added auto-update");
    expect(screen.getByTestId("update-install")).toHaveAccessibleName("Обновить");
    expect(screen.getByTestId("update-later")).toHaveAccessibleName("Позже");
  });

  it("закрывает диалог по кнопке «Позже»", async () => {
    const user = userEvent.setup();
    await showAvailableUpdate();
    renderWithProviders(<UpdateDialog />);
    await user.click(screen.getByTestId("update-later"));
    expect(screen.queryByTestId("update-dialog")).not.toBeInTheDocument();
    closeUpdateDialog();
  });

  it("открывает страницу найденного релиза", async () => {
    const user = userEvent.setup();
    await showAvailableUpdate();
    renderWithProviders(<UpdateDialog />);
    await user.click(screen.getByTestId("update-open-release"));
    expect(openReleasePageMock).toHaveBeenCalledTimes(1);
    expect(openReleasePageMock).toHaveBeenCalledWith("0.2.0");
  });
});
