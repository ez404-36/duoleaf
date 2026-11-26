import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { openLocalTerminal } from "./terminal";

describe("openLocalTerminal", () => {
  beforeEach(() => {
    invoke.mockReset();
  });

  it("вызывает backend-команду с локальным путём", async () => {
    invoke.mockResolvedValueOnce(undefined);

    await expect(openLocalTerminal("/tmp/project")).resolves.toBeUndefined();
    expect(invoke).toHaveBeenCalledWith("open_local_terminal", { path: "/tmp/project" });
  });
});
