import { beforeEach, describe, expect, it, vi } from "vitest";

const { invokeCommand } = vi.hoisted(() => ({ invokeCommand: vi.fn() }));

vi.mock("./command", () => ({ invokeCommand }));

import { listSystemApplications, openPathWithApplication } from "./applications";

describe("system applications", () => {
  beforeEach(() => {
    invokeCommand.mockClear();
  });

  it("читает реестр приложений", async () => {
    invokeCommand.mockResolvedValueOnce([{ id: "editor", name: "Editor" }]);
    await expect(listSystemApplications()).resolves.toEqual([
      { id: "editor", name: "Editor" },
    ]);
    expect(invokeCommand).toHaveBeenCalledWith("applications_list");
  });

  it("открывает путь через непрозрачный идентификатор", async () => {
    invokeCommand.mockResolvedValueOnce(undefined);
    await expect(openPathWithApplication("/tmp/file", "editor")).resolves.toBeUndefined();
    expect(invokeCommand).toHaveBeenCalledWith("applications_open_path", {
      path: "/tmp/file",
      applicationId: "editor",
    });
  });
});
