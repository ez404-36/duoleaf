import { beforeEach, describe, expect, it, vi } from "vitest";
import { openUrl } from "@tauri-apps/plugin-opener";
import { RELEASES_URL, openReleasesPage } from "./releases";

const openUrlMock = vi.mocked(openUrl);

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(() => Promise.resolve()),
}));

describe("releases", () => {
  beforeEach(() => {
    openUrlMock.mockReset();
    openUrlMock.mockResolvedValue();
  });

  it("открывает releases/latest приложения", async () => {
    await openReleasesPage();
    expect(RELEASES_URL).toBe("https://github.com/ez404-36/duoleaf/releases");
    expect(openUrlMock).toHaveBeenCalledWith(RELEASES_URL);
  });
});
