import { beforeEach, describe, expect, it, vi } from "vitest";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { copyTextToClipboard } from "./clipboard";

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: vi.fn(() => Promise.resolve()),
}));

const writeTextMock = vi.mocked(writeText);

beforeEach(() => {
  writeTextMock.mockReset();
  writeTextMock.mockResolvedValue(undefined);
});

describe("copyTextToClipboard", () => {
  it("вызывает writeText с переданным текстом", async () => {
    await copyTextToClipboard("/home/egor/file.txt");
    expect(writeTextMock).toHaveBeenCalledWith("/home/egor/file.txt");
    expect(writeTextMock).toHaveBeenCalledTimes(1);
  });

  it("пробрасывает ошибку writeText вызывающему", async () => {
    writeTextMock.mockRejectedValueOnce(new Error("clipboard недоступен"));
    await expect(copyTextToClipboard("/x")).rejects.toThrow("clipboard недоступен");
  });
});
