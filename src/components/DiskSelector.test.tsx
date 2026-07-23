import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import type { MountPoint } from "@/services/fs";
import type { DiskSelectorDeps } from "./DiskSelector";
import { DiskSelector } from "./DiskSelector";

const disks: MountPoint[] = [
  { name: "/", path: "/", mounted: true, device: "/dev/sda1" },
  { name: "/mnt/data", path: "/mnt/data", mounted: true, device: "/dev/sdb1" },
  { name: "/media/usb", path: "/media/usb", mounted: true, device: "/dev/sdc1" },
];

function makeDeps(overrides?: Partial<DiskSelectorDeps>): DiskSelectorDeps {
  return {
    listDisks: vi.fn(() => Promise.resolve(disks)),
    mountDisk: vi.fn(() => Promise.reject(new Error("mountDisk не задан для этого теста"))),
    unmountDisk: vi.fn(() => Promise.reject(new Error("unmountDisk не задан для этого теста"))),
    ...overrides,
  };
}

/** ПКМ по элементу (открывает контекстное меню в DiskSelector). */
function rightClick(element: Element, x = 10, y = 10): void {
  fireEvent.contextMenu(element, { clientX: x, clientY: y });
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

  describe("несмонтированные диски (mounted: false)", () => {
    const unmountedDisks: MountPoint[] = [
      { name: "/", path: "/", mounted: true, device: "/dev/sda1" },
      { name: "Games", path: "", mounted: false, device: "/dev/sdb2" },
    ];

    it("рендерит несмонтированный диск без подсветки (path пуст)", async () => {
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/dev/sdb2"));
      expect(screen.getByTestId("disk-selector-/dev/sdb2").className).not.toMatch(/itemActive/);
    });

    it("клик монтирует диск и вызывает onSelect с полученным путём", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      const mountDisk = vi.fn(() => Promise.resolve("/media/user/Games"));
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), mountDisk });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={onSelect} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/dev/sdb2"));
      await user.click(screen.getByTestId("disk-selector-/dev/sdb2"));
      expect(mountDisk).toHaveBeenCalledWith("/dev/sdb2");
      await waitFor(() => expect(onSelect).toHaveBeenCalledWith("/media/user/Games"));
    });

    it("показывает индикатор монтирования во время операции и блокирует кнопку", async () => {
      const user = userEvent.setup();
      let resolveMount: (path: string) => void = () => {};
      const mountDisk = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveMount = resolve;
          }),
      );
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), mountDisk });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/dev/sdb2"));
      await user.click(screen.getByTestId("disk-selector-/dev/sdb2"));
      await waitFor(() => expect(screen.getByTestId("disk-selector-/dev/sdb2")).toBeDisabled());
      resolveMount("/media/user/Games");
      await waitFor(() => expect(screen.getByTestId("disk-selector-/dev/sdb2")).not.toBeDisabled());
    });

    it("ошибка монтирования вызывает onError и не вызывает onSelect", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      const onError = vi.fn();
      const mountDisk = vi.fn(() => Promise.reject(new Error("авторизация отклонена")));
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), mountDisk });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={onSelect} onError={onError} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/dev/sdb2"));
      await user.click(screen.getByTestId("disk-selector-/dev/sdb2"));
      await waitFor(() => expect(onError).toHaveBeenCalledWith("авторизация отклонена"));
      expect(onSelect).not.toHaveBeenCalled();
      // Кнопка должна разблокироваться после ошибки (не зависает в состоянии "монтируется").
      await waitFor(() => expect(screen.getByTestId("disk-selector-/dev/sdb2")).not.toBeDisabled());
    });

    it("ошибка молча игнорируется без onError (не крашит)", async () => {
      const user = userEvent.setup();
      const mountDisk = vi.fn(() => Promise.reject(new Error("сбой")));
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), mountDisk });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/dev/sdb2"));
      await user.click(screen.getByTestId("disk-selector-/dev/sdb2"));
      await waitFor(() => expect(mountDisk).toHaveBeenCalled());
    });

    it("клик без mountDisk в deps — защитный no-op", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      const deps: DiskSelectorDeps = { listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) };
      renderWithProviders(<DiskSelector currentPath="/" onSelect={onSelect} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/dev/sdb2"));
      await user.click(screen.getByTestId("disk-selector-/dev/sdb2"));
      expect(onSelect).not.toHaveBeenCalled();
    });
  });

  describe("индикатор состояния подключения (цветная точка)", () => {
    const unmountedDisks: MountPoint[] = [
      { name: "/", path: "/", mounted: true, device: "/dev/sda1" },
      { name: "Games", path: "", mounted: false, device: "/dev/sdb2" },
    ];

    it("смонтированный (не корневой) диск показывает зелёный индикатор", async () => {
      const disksWithMountedNonRoot: MountPoint[] = [
        ...unmountedDisks,
        { name: "/mnt/data", path: "/mnt/data", mounted: true, device: "/dev/sdc1" },
      ];
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(disksWithMountedNonRoot)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-status-/mnt/data"));
      expect(screen.getByTestId("disk-selector-status-/mnt/data").className).toMatch(
        /statusDotMounted/,
      );
    });

    it("корень «/» не показывает индикатор состояния", async () => {
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/"));
      expect(screen.queryByTestId("disk-selector-status-/")).not.toBeInTheDocument();
    });

    it("несмонтированный диск показывает красный индикатор", async () => {
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-status-/dev/sdb2"));
      expect(screen.getByTestId("disk-selector-status-/dev/sdb2").className).toMatch(
        /statusDotUnmounted/,
      );
    });

    it("индикатор состояния заменяется спиннером-лоадером на время монтирования", async () => {
      const user = userEvent.setup();
      let resolveMount: (path: string) => void = () => {};
      const mountDisk = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveMount = resolve;
          }),
      );
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), mountDisk });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-status-/dev/sdb2"));
      await user.click(screen.getByTestId("disk-selector-/dev/sdb2"));
      await waitFor(() =>
        expect(screen.queryByTestId("disk-selector-status-/dev/sdb2")).not.toBeInTheDocument(),
      );
      expect(screen.getByTestId("disk-selector-spinner-/dev/sdb2")).toBeInTheDocument();
      resolveMount("/media/user/Games");
      await waitFor(() =>
        expect(screen.queryByTestId("disk-selector-spinner-/dev/sdb2")).not.toBeInTheDocument(),
      );
    });

    it("спиннер исчезает после завершения монтирования, индикатор состояния возвращается", async () => {
      const user = userEvent.setup();
      const mountDisk = vi.fn(() => Promise.resolve("/media/user/Games"));
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), mountDisk });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-status-/dev/sdb2"));
      await user.click(screen.getByTestId("disk-selector-/dev/sdb2"));
      await waitFor(() =>
        expect(screen.queryByTestId("disk-selector-spinner-/dev/sdb2")).not.toBeInTheDocument(),
      );
    });

    it("индикатор несмонтированного диска имеет корректную accessible-метку", async () => {
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-status-/dev/sdb2"));
      expect(screen.getByTestId("disk-selector-status-/dev/sdb2")).toHaveAttribute(
        "aria-label",
        "Не подключён",
      );
    });
  });

  describe("контекстное меню (ПКМ) — Смонтировать/Размонтировать", () => {
    const unmountedDisks: MountPoint[] = [
      { name: "/", path: "/", mounted: true, device: "/dev/sda1" },
      { name: "/mnt/data", path: "/mnt/data", mounted: true, device: "/dev/sdb1" },
      { name: "Games", path: "", mounted: false, device: "/dev/sdc1" },
    ];

    it("ПКМ по несмонтированному диску показывает пункт «Смонтировать»", async () => {
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/dev/sdc1"));
      rightClick(screen.getByTestId("disk-selector-/dev/sdc1"));
      expect(await screen.findByTestId("context-menu-mount")).toBeInTheDocument();
      expect(screen.queryByTestId("context-menu-unmount")).not.toBeInTheDocument();
    });

    it("ПКМ по смонтированному (не корневому) диску показывает пункт «Размонтировать»", async () => {
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/mnt/data"));
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      expect(await screen.findByTestId("context-menu-unmount")).toBeInTheDocument();
      expect(screen.queryByTestId("context-menu-mount")).not.toBeInTheDocument();
    });

    it("ПКМ по корню «/» не показывает меню (нельзя размонтировать корень)", async () => {
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/"));
      rightClick(screen.getByTestId("disk-selector-/"));
      expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
    });

    it("пункт «Смонтировать» в меню вызывает mountDisk и onSelect", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      const mountDisk = vi.fn(() => Promise.resolve("/media/user/Games"));
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), mountDisk });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={onSelect} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/dev/sdc1"));
      rightClick(screen.getByTestId("disk-selector-/dev/sdc1"));
      await user.click(await screen.findByTestId("context-menu-mount"));
      expect(mountDisk).toHaveBeenCalledWith("/dev/sdc1");
      await waitFor(() => expect(onSelect).toHaveBeenCalledWith("/media/user/Games"));
    });

    it("пункт «Размонтировать» в меню вызывает unmountDisk", async () => {
      const user = userEvent.setup();
      const unmountDisk = vi.fn(() => Promise.resolve());
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), unmountDisk });
      renderWithProviders(<DiskSelector currentPath="/home" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/mnt/data"));
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      await user.click(await screen.findByTestId("context-menu-unmount"));
      await waitFor(() => expect(unmountDisk).toHaveBeenCalledWith("/dev/sdb1"));
    });

    it("размонтирование диска, НЕ содержащего текущий путь, не вызывает onSelect", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      const unmountDisk = vi.fn(() => Promise.resolve());
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), unmountDisk });
      renderWithProviders(<DiskSelector currentPath="/home/user" onSelect={onSelect} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/mnt/data"));
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      await user.click(await screen.findByTestId("context-menu-unmount"));
      await waitFor(() => expect(unmountDisk).toHaveBeenCalled());
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("размонтирование диска, СОДЕРЖАЩЕГО текущий путь, переводит панель на корень", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      const unmountDisk = vi.fn(() => Promise.resolve());
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), unmountDisk });
      renderWithProviders(
        <DiskSelector currentPath="/mnt/data/sub/dir" onSelect={onSelect} deps={deps} />,
      );
      await waitFor(() => screen.getByTestId("disk-selector-/mnt/data"));
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      await user.click(await screen.findByTestId("context-menu-unmount"));
      await waitFor(() => expect(onSelect).toHaveBeenCalledWith("/"));
    });

    it("ошибка размонтирования вызывает onError, а не onSelect", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      const onError = vi.fn();
      const unmountDisk = vi.fn(() => Promise.reject(new Error("устройство занято")));
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), unmountDisk });
      renderWithProviders(
        <DiskSelector currentPath="/mnt/data" onSelect={onSelect} onError={onError} deps={deps} />,
      );
      await waitFor(() => screen.getByTestId("disk-selector-/mnt/data"));
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      await user.click(await screen.findByTestId("context-menu-unmount"));
      await waitFor(() => expect(onError).toHaveBeenCalledWith("устройство занято"));
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("показывает спиннер во время размонтирования и блокирует кнопку диска", async () => {
      const user = userEvent.setup();
      let resolveUnmount: () => void = () => {};
      const unmountDisk = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveUnmount = resolve;
          }),
      );
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), unmountDisk });
      renderWithProviders(<DiskSelector currentPath="/home" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/mnt/data"));
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      await user.click(await screen.findByTestId("context-menu-unmount"));
      await waitFor(() => expect(screen.getByTestId("disk-selector-/mnt/data")).toBeDisabled());
      resolveUnmount();
      await waitFor(() => expect(screen.getByTestId("disk-selector-/mnt/data")).not.toBeDisabled());
    });

    it("без mountDisk в deps пункт «Смонтировать» не отображается", async () => {
      const deps: DiskSelectorDeps = { listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) };
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/dev/sdc1"));
      rightClick(screen.getByTestId("disk-selector-/dev/sdc1"));
      expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
    });

    it("без unmountDisk в deps пункт «Размонтировать» не отображается", async () => {
      const deps: DiskSelectorDeps = { listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) };
      renderWithProviders(<DiskSelector currentPath="/home" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/mnt/data"));
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
    });

    it("Escape закрывает контекстное меню", async () => {
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/home" onSelect={vi.fn()} deps={deps} />);
      await waitFor(() => screen.getByTestId("disk-selector-/mnt/data"));
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      await screen.findByTestId("context-menu-unmount");
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument());
    });
  });
});
