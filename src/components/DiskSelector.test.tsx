import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import type { MountPoint } from "@/services/fs";
import type { DiskSelectorDeps } from "./DiskSelector";
import { DiskSelector } from "./DiskSelector";

const disks: MountPoint[] = [
  { name: "/", path: "/" },
  { name: "/mnt/data", path: "/mnt/data" },
  { name: "/media/usb", path: "/media/usb" },
];

function makeDeps(overrides?: Partial<DiskSelectorDeps>): DiskSelectorDeps {
  return {
    listDisks: vi.fn(() => Promise.resolve(disks)),
    ...overrides,
  };
}

describe("DiskSelector", () => {
  it("лениво грузит и рендерит кнопки дисков", async () => {
    const deps = makeDeps();
    renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
    await waitFor(() => expect(screen.getByTestId("disk-selector")).toBeInTheDocument());
    expect(deps.listDisks).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("disk-selector-/")).toBeInTheDocument();
    expect(screen.getByTestId("disk-selector-/mnt/data")).toBeInTheDocument();
    expect(screen.getByTestId("disk-selector-/media/usb")).toBeInTheDocument();
  });

  it("клик по диску вызывает onSelect с путём корня", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderWithProviders(<DiskSelector currentPath="/" onSelect={onSelect} deps={makeDeps()} />);
    await waitFor(() => screen.getByTestId("disk-selector-/mnt/data"));
    await user.click(screen.getByTestId("disk-selector-/mnt/data"));
    expect(onSelect).toHaveBeenCalledWith("/mnt/data");
  });

  it("подсвечивает активный диск (самый длинный совпадающий префикс)", async () => {
    renderWithProviders(
      <DiskSelector currentPath="/mnt/data/sub/dir" onSelect={vi.fn()} deps={makeDeps()} />,
    );
    await waitFor(() => screen.getByTestId("disk-selector-/mnt/data"));
    // `/mnt/data` — более специфичный префикс, чем корень `/`.
    expect(screen.getByTestId("disk-selector-/mnt/data").className).toMatch(/itemActive/);
    expect(screen.getByTestId("disk-selector-/").className).not.toMatch(/itemActive/);
  });

  it("подсвечивает корень, когда путь не под другой точкой монтирования", async () => {
    renderWithProviders(<DiskSelector currentPath="/home/user" onSelect={vi.fn()} deps={makeDeps()} />);
    await waitFor(() => screen.getByTestId("disk-selector-/"));
    expect(screen.getByTestId("disk-selector-/").className).toMatch(/itemActive/);
    expect(screen.getByTestId("disk-selector-/mnt/data").className).not.toMatch(/itemActive/);
  });

  it("не рендерит ничего при пустом списке дисков", async () => {
    const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve([])) });
    renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
    await waitFor(() => expect(deps.listDisks).toHaveBeenCalled());
    expect(screen.queryByTestId("disk-selector")).not.toBeInTheDocument();
  });

  it("деградирует (скрывается) при ошибке загрузки", async () => {
    const deps = makeDeps({ listDisks: vi.fn(() => Promise.reject(new Error("сбой"))) });
    renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
    await waitFor(() => expect(deps.listDisks).toHaveBeenCalled());
    expect(screen.queryByTestId("disk-selector")).not.toBeInTheDocument();
  });
});
