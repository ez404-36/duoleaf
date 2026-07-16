import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PanelSource } from "@/types/panel";
import type { ArchiveDialogDeps, ArchiveMode } from "./ArchiveDialog";
import { ArchiveDialog } from "./ArchiveDialog";

const local: PanelSource = { kind: "local" };
const remote: PanelSource = { kind: "remote", alias: "web" };

const createMode: ArchiveMode = {
  kind: "create",
  sources: [
    { name: "a.txt", path: "/home/a.txt" },
    { name: "sub", path: "/home/sub" },
  ],
};

const extractMode: ArchiveMode = {
  kind: "extract",
  archivePath: "/home/bundle.zip",
  archiveName: "bundle.zip",
};

function makeDeps(overrides?: Partial<ArchiveDialogDeps>): ArchiveDialogDeps {
  return {
    create: vi.fn(() => Promise.resolve()),
    extract: vi.fn(() => Promise.resolve()),
    ...overrides,
  };
}

describe("ArchiveDialog — создание", () => {
  it("создаёт архив с введённым именем в текущей директории", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    const onDone = vi.fn();
    const onClose = vi.fn();
    render(
      <ArchiveDialog
        source={local}
        dir="/home"
        mode={createMode}
        onDone={onDone}
        onClose={onClose}
        deps={deps}
      />,
    );
    const input = screen.getByTestId("archive-name");
    await user.clear(input);
    await user.type(input, "backup.tar.gz");
    await user.click(screen.getByTestId("archive-run"));

    await waitFor(() => expect(deps.create).toHaveBeenCalled());
    expect(deps.create).toHaveBeenCalledWith(local, "/home/backup.tar.gz", createMode.sources);
    expect(onDone).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("отклоняет неподдерживаемый формат имени", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    render(
      <ArchiveDialog
        source={local}
        dir="/home"
        mode={createMode}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    const input = screen.getByTestId("archive-name");
    await user.clear(input);
    await user.type(input, "backup.rar");
    await user.click(screen.getByTestId("archive-run"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Неподдерживаемый формат");
    expect(deps.create).not.toHaveBeenCalled();
  });

  it("показывает число выбранных объектов", () => {
    render(
      <ArchiveDialog
        source={local}
        dir="/home"
        mode={createMode}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={makeDeps()}
      />,
    );
    expect(screen.getByTestId("archive-dialog")).toHaveTextContent("2 объектов");
  });
});

describe("ArchiveDialog — распаковка", () => {
  it("распаковывает архив в текущую директорию", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    const onDone = vi.fn();
    render(
      <ArchiveDialog
        source={local}
        dir="/home/out"
        mode={extractMode}
        onDone={onDone}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    expect(screen.getByTestId("archive-extract-name")).toHaveTextContent("bundle.zip → /home/out");
    await user.click(screen.getByTestId("archive-run"));
    await waitFor(() => expect(deps.extract).toHaveBeenCalled());
    expect(deps.extract).toHaveBeenCalledWith(local, "/home/bundle.zip", "/home/out");
    expect(onDone).toHaveBeenCalled();
  });

  it("показывает ошибку распаковки", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({ extract: vi.fn(() => Promise.reject(new Error("битый архив"))) });
    render(
      <ArchiveDialog
        source={local}
        dir="/home/out"
        mode={extractMode}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={deps}
      />,
    );
    await user.click(screen.getByTestId("archive-run"));
    expect(await screen.findByRole("alert")).toHaveTextContent("битый архив");
  });
});

describe("ArchiveDialog — общее", () => {
  it("предупреждение показывается только для remote", () => {
    const { rerender } = render(
      <ArchiveDialog
        source={local}
        dir="/home"
        mode={createMode}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={makeDeps()}
      />,
    );
    expect(screen.queryByTestId("archive-remote-warning")).not.toBeInTheDocument();
    rerender(
      <ArchiveDialog
        source={remote}
        dir="/srv"
        mode={createMode}
        onDone={vi.fn()}
        onClose={vi.fn()}
        deps={makeDeps()}
      />,
    );
    expect(screen.getByTestId("archive-remote-warning")).toBeInTheDocument();
  });

  it("Escape и кнопка отмены закрывают диалог", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <ArchiveDialog
        source={local}
        dir="/home"
        mode={createMode}
        onDone={vi.fn()}
        onClose={onClose}
        deps={makeDeps()}
      />,
    );
    await user.click(screen.getByTestId("archive-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
