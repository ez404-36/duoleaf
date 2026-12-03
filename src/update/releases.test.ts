import { beforeEach, describe, expect, it, vi } from "vitest";
import { openUrl } from "@tauri-apps/plugin-opener";
import { openReleasePage, releasePageUrl } from "./releases";

const openUrlMock = vi.mocked(openUrl);

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(() => Promise.resolve()),
}));

describe("releases", () => {
  beforeEach(() => {
    openUrlMock.mockReset();
    openUrlMock.mockResolvedValue();
  });

  it("строит URL страницы конкретного релиза по тегу v{version}", () => {
    expect(releasePageUrl("0.2.0")).toBe(
      "https://github.com/ez404-36/duoleaf/releases/tag/v0.2.0",
    );
  });

  it("открывает страницу найденного релиза", async () => {
    await openReleasePage("0.2.0");
    expect(openUrlMock).toHaveBeenCalledWith(
      "https://github.com/ez404-36/duoleaf/releases/tag/v0.2.0",
    );
  });
});
