import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import type { MountPoint } from "@/services/fs";
import { FsError } from "@/types/fsError";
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

/** Открывает popover-список дисков кликом по триггеру. */
async function openMenu(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await waitFor(() => screen.getByTestId("disk-selector-trigger"));
  await user.click(screen.getByTestId("disk-selector-trigger"));
  await screen.findByTestId("disk-selector-menu");
}

describe("DiskSelector", () => {
  it("лениво грузит и рендерит триггер с активным диском", async () => {
    const deps = makeDeps();
    renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
    await waitFor(() => expect(screen.getByTestId("disk-selector")).toBeInTheDocument());
    expect(deps.listDisks).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("disk-selector-trigger")).toHaveTextContent("/");
  });

  it("клик по триггеру открывает список остальных дисков", async () => {
    const user = userEvent.setup();
    renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={makeDeps()} />);
    await openMenu(user);
    expect(screen.getByTestId("disk-selector-/")).toBeInTheDocument();
    expect(screen.getByTestId("disk-selector-/mnt/data")).toBeInTheDocument();
    expect(screen.getByTestId("disk-selector-/media/usb")).toBeInTheDocument();
  });

  it("клик по пункту меню вызывает onSelect с путём корня и закрывает меню", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderWithProviders(<DiskSelector currentPath="/" onSelect={onSelect} deps={makeDeps()} />);
    await openMenu(user);
    await user.click(screen.getByTestId("disk-selector-/mnt/data"));
    expect(onSelect).toHaveBeenCalledWith("/mnt/data");
    await waitFor(() => expect(screen.queryByTestId("disk-selector-menu")).not.toBeInTheDocument());
  });

  it("подсвечивает активный диск в списке (самый длинный совпадающий префикс)", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <DiskSelector currentPath="/mnt/data/sub/dir" onSelect={vi.fn()} deps={makeDeps()} />,
    );
    // `/mnt/data` — более специфичный префикс, чем корень `/`.
    await waitFor(() =>
      expect(screen.getByTestId("disk-selector-trigger")).toHaveTextContent("/mnt/data"),
    );
    await openMenu(user);
    expect(screen.getByTestId("disk-selector-/mnt/data").className).toMatch(/itemActive/);
    expect(screen.getByTestId("disk-selector-/").className).not.toMatch(/itemActive/);
  });

  it("показывает корень в триггере, когда путь не под другой точкой монтирования", async () => {
    renderWithProviders(<DiskSelector currentPath="/home/user" onSelect={vi.fn()} deps={makeDeps()} />);
    await waitFor(() => expect(screen.getByTestId("disk-selector-trigger")).toHaveTextContent("/"));
  });

  it("Escape закрывает popover-список дисков", async () => {
    const user = userEvent.setup();
    renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={makeDeps()} />);
    await openMenu(user);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("disk-selector-menu")).not.toBeInTheDocument());
  });

  it("клик вне закрывает popover-список дисков", async () => {
    const user = userEvent.setup();
    renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={makeDeps()} />);
    await openMenu(user);
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByTestId("disk-selector-menu")).not.toBeInTheDocument());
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

    it("рендерит несмонтированный диск в меню без подсветки (path пуст)", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      expect(screen.getByTestId("disk-selector-/dev/sdb2").className).not.toMatch(/itemActive/);
    });

    it("клик монтирует диск и вызывает onSelect с полученным путём", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      const mountDisk = vi.fn(() => Promise.resolve("/media/user/Games"));
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), mountDisk });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={onSelect} deps={deps} />);
      await openMenu(user);
      await user.click(screen.getByTestId("disk-selector-/dev/sdb2"));
      expect(mountDisk).toHaveBeenCalledWith("/dev/sdb2");
      await waitFor(() => expect(onSelect).toHaveBeenCalledWith("/media/user/Games"));
    });

    it("показывает индикатор монтирования во время операции и блокирует пункт меню", async () => {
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
      await openMenu(user);
      await user.click(screen.getByTestId("disk-selector-/dev/sdb2"));
      // Меню закрылось после клика — переоткрываем, чтобы проверить состояние пункта.
      await openMenu(user);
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
      await openMenu(user);
      await user.click(screen.getByTestId("disk-selector-/dev/sdb2"));
      await waitFor(() => expect(onError).toHaveBeenCalledWith("авторизация отклонена"));
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("ошибка молча игнорируется без onError (не крашит)", async () => {
      const user = userEvent.setup();
      const mountDisk = vi.fn(() => Promise.reject(new Error("сбой")));
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), mountDisk });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      await user.click(screen.getByTestId("disk-selector-/dev/sdb2"));
      await waitFor(() => expect(mountDisk).toHaveBeenCalled());
    });

    it("клик без mountDisk в deps — защитный no-op", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      const deps: DiskSelectorDeps = { listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) };
      renderWithProviders(<DiskSelector currentPath="/" onSelect={onSelect} deps={deps} />);
      await openMenu(user);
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
      const user = userEvent.setup();
      const disksWithMountedNonRoot: MountPoint[] = [
        ...unmountedDisks,
        { name: "/mnt/data", path: "/mnt/data", mounted: true, device: "/dev/sdc1" },
      ];
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(disksWithMountedNonRoot)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      expect(screen.getByTestId("disk-selector-status-/mnt/data").className).toMatch(
        /statusDotMounted/,
      );
    });

    it("корень «/» не показывает индикатор состояния", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      expect(screen.queryByTestId("disk-selector-status-/")).not.toBeInTheDocument();
    });

    it("несмонтированный диск показывает красный индикатор", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      expect(screen.getByTestId("disk-selector-status-/dev/sdb2").className).toMatch(
        /statusDotUnmounted/,
      );
    });

    it("индикатор несмонтированного диска имеет корректную accessible-метку", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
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

    it("ПКМ по несмонтированному пункту показывает пункт «Смонтировать»", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      rightClick(screen.getByTestId("disk-selector-/dev/sdc1"));
      expect(await screen.findByTestId("context-menu-mount")).toBeInTheDocument();
      expect(screen.queryByTestId("context-menu-unmount")).not.toBeInTheDocument();
    });

    it("ПКМ по смонтированному (не корневому) пункту показывает пункт «Размонтировать»", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      expect(await screen.findByTestId("context-menu-unmount")).toBeInTheDocument();
      expect(screen.queryByTestId("context-menu-mount")).not.toBeInTheDocument();
    });

    it("ПКМ по корню «/» не показывает меню (нельзя размонтировать корень)", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      rightClick(screen.getByTestId("disk-selector-/"));
      expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
    });

    it("пункт «Смонтировать» в меню вызывает mountDisk и onSelect", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      const mountDisk = vi.fn(() => Promise.resolve("/media/user/Games"));
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), mountDisk });
      renderWithProviders(<DiskSelector currentPath="/" onSelect={onSelect} deps={deps} />);
      await openMenu(user);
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
      await openMenu(user);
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
      await openMenu(user);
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
      await openMenu(user);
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
      await openMenu(user);
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      await user.click(await screen.findByTestId("context-menu-unmount"));
      await waitFor(() => expect(onError).toHaveBeenCalledWith("устройство занято"));
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("показывает спиннер во время размонтирования и блокирует пункт меню", async () => {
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
      await openMenu(user);
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      await user.click(await screen.findByTestId("context-menu-unmount"));
      // Popover-список остаётся открытым после действия контекстного меню
      // (закрывает его только клик по пункту/вне/Escape) — проверяем
      // состояние без повторного клика по триггеру (иначе он бы его закрыл).
      await waitFor(() => expect(screen.getByTestId("disk-selector-/mnt/data")).toBeDisabled());
      resolveUnmount();
      await waitFor(() => expect(screen.getByTestId("disk-selector-/mnt/data")).not.toBeDisabled());
    });

    it("без mountDisk в deps пункт «Смонтировать» не отображается", async () => {
      const user = userEvent.setup();
      const deps: DiskSelectorDeps = { listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) };
      renderWithProviders(<DiskSelector currentPath="/" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      rightClick(screen.getByTestId("disk-selector-/dev/sdc1"));
      expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
    });

    it("без unmountDisk в deps пункт «Размонтировать» не отображается", async () => {
      const user = userEvent.setup();
      const deps: DiskSelectorDeps = { listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) };
      renderWithProviders(<DiskSelector currentPath="/home" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
    });

    it("Escape закрывает контекстное меню", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/home" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      await screen.findByTestId("context-menu-unmount");
      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument());
    });

    // Регрессия: открытое ПКМ-меню оставалось «сиротой» в DOM (без якоря),
    // если popover-список закрывался НЕ через само контекстное меню —
    // напр. кликом по триггеру, кликом вне, Escape или (что и вскрыло баг)
    // кликом по другому пункту списка (handleClick вызывает setOpen(false),
    // но раньше не трогал состояние `menu`).
    it("закрытие popover-списка кликом вне закрывает и открытое контекстное меню", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/home" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      await screen.findByTestId("context-menu-unmount");
      fireEvent.pointerDown(document.body);
      await waitFor(() => expect(screen.queryByTestId("disk-selector-menu")).not.toBeInTheDocument());
      expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
    });

    it("клик по триггеру (повторное закрытие) закрывает открытое контекстное меню", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/home" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      await screen.findByTestId("context-menu-unmount");
      await user.click(screen.getByTestId("disk-selector-trigger"));
      expect(screen.queryByTestId("disk-selector-menu")).not.toBeInTheDocument();
      expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
    });

    it("клик по другому пункту списка (монтирование) закрывает открытое контекстное меню", async () => {
      const user = userEvent.setup();
      const mountDisk = vi.fn(() => Promise.resolve("/media/user/Games"));
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)), mountDisk });
      renderWithProviders(<DiskSelector currentPath="/home" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      // Открываем ПКМ-меню на ОДНОМ пункте (/mnt/data)…
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      await screen.findByTestId("context-menu-unmount");
      // …затем обычным кликом выбираем ДРУГОЙ пункт (несмонтированный диск).
      await user.click(screen.getByTestId("disk-selector-/dev/sdc1"));
      expect(mountDisk).toHaveBeenCalledWith("/dev/sdc1");
      expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
    });

    // Крайний случай: быстрый повторный клик по триггеру (закрыть → тут же
    // открыть) при открытом контекстном меню. `fireEvent.click` синхронно
    // прогоняет весь цикл рендера (через act()) перед возвратом, поэтому
    // второй клик видит уже АКТУАЛЬНОЕ состояние `open`, а не устаревшее
    // значение из замыкания первого клика — гонки состояния тут в принципе
    // не может быть, но фиксируем это регрессионным тестом на конечный DOM.
    it("быстрый двойной клик по триггеру (закрыть+открыть) не оставляет контекстное меню", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/home" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      await screen.findByTestId("context-menu-unmount");

      // Двойной клик без ожидания между кликами — первый закрывает
      // (список + контекстное меню), второй открывает список заново.
      const trigger = screen.getByTestId("disk-selector-trigger");
      fireEvent.click(trigger);
      fireEvent.click(trigger);

      expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
      // Список открыт заново (чётное число кликов после открытого состояния
      // даёт открытый список: close → open), но БЕЗ следов старого меню.
      expect(screen.getByTestId("disk-selector-menu")).toBeInTheDocument();
      expect(screen.getByTestId("disk-selector-trigger")).toHaveAttribute("aria-expanded", "true");
    });

    // Крайний случай: закрытие popover-списка (с открытым контекстным меню
    // внутри) и МГНОВЕННОЕ повторное открытие — без какого-либо ожидания
    // между действиями. Список должен открыться «с чистого листа», без
    // призрака старого контекстного меню поверх него.
    it("открытие списка сразу после закрытия (с открытым контекстным меню) не оставляет призрак меню", async () => {
      const user = userEvent.setup();
      const deps = makeDeps({ listDisks: vi.fn(() => Promise.resolve(unmountedDisks)) });
      renderWithProviders(<DiskSelector currentPath="/home" onSelect={vi.fn()} deps={deps} />);
      await openMenu(user);
      rightClick(screen.getByTestId("disk-selector-/mnt/data"));
      await screen.findByTestId("context-menu-unmount");

      // Клик вне закрывает список + меню, СРАЗУ ЖЕ (без await/waitFor)
      // кликаем по триггеру, чтобы открыть список заново.
      fireEvent.pointerDown(document.body);
      const trigger = screen.getByTestId("disk-selector-trigger");
      fireEvent.click(trigger);

      expect(screen.getByTestId("disk-selector-menu")).toBeInTheDocument();
      expect(screen.queryByTestId("context-menu")).not.toBeInTheDocument();
      // Список действительно открыт заново, а не «завис» на промежуточном
      // состоянии — все исходные пункты на месте.
      expect(screen.getByTestId("disk-selector-/")).toBeInTheDocument();
      expect(screen.getByTestId("disk-selector-/mnt/data")).toBeInTheDocument();
    });
  });
});

describe("DiskSelector: MTP devices", () => {
  const phone = {
    id: "mtp-one",
    manufacturer: "Test Labs",
    model: "Phone",
    storages: [{ id: 1, label: "Internal", capacityBytes: 100, freeBytes: 40, readOnly: false }],
  };

  function makeMtpDeps(overrides?: Partial<DiskSelectorDeps>): DiskSelectorDeps {
    return makeDeps({
      listMtpDevices: vi.fn(() => Promise.resolve({ devices: [phone], inaccessible: [] })),
      disconnectMtpDevice: vi.fn(() => Promise.resolve(true)),
      ...overrides,
    });
  }

  it("показывает секцию устройств и поддерживает выбор хранилища", async () => {
    const user = userEvent.setup();
    const onSelectDevice = vi.fn();
    renderWithProviders(
      <DiskSelector
        currentSource={{ kind: "mtp", deviceId: "other", storageId: 9 }}
        currentPath="/"
        onSelect={vi.fn()}
        onSelectDevice={onSelectDevice}
        deps={makeMtpDeps()}
      />,
    );
    await openMenu(user);
    expect(screen.getByTestId("disk-selector-devices-title")).toBeInTheDocument();
    expect(screen.getByTestId("disk-selector-mtp-mtp-one:1")).toBeInTheDocument();
    await user.click(screen.getByTestId("disk-selector-mtp-mtp-one:1"));
    expect(onSelectDevice).toHaveBeenCalledWith("mtp-one", 1);
  });

  it("подсвечивает активное хранилище телефона", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <DiskSelector
        currentSource={{ kind: "mtp", deviceId: "mtp-one", storageId: 1 }}
        currentPath="/"
        onSelect={vi.fn()}
        onSelectDevice={vi.fn()}
        deps={makeMtpDeps()}
      />,
    );
    await openMenu(user);
    expect(screen.getByTestId("disk-selector-mtp-mtp-one:1").className).toMatch(/itemActive/);
    // На триггере — модель телефона, а не метка хранилища (запрос владельца:
    // «OnePlus 15» вместо «Внутренняя память»).
    const trigger = screen.getByTestId("disk-selector-trigger");
    expect(trigger).toHaveTextContent("Phone");
    expect(trigger).not.toHaveTextContent("Internal");
  });

  it("обновляет список при каждом открытии popover", async () => {
    const user = userEvent.setup();
    const listMtpDevices = vi.fn(() => Promise.resolve({ devices: [phone], inaccessible: [] }));
    renderWithProviders(
      <DiskSelector
        currentSource={{ kind: "mtp", deviceId: "mtp-one", storageId: 1 }}
        currentPath="/"
        onSelect={vi.fn()}
        onSelectDevice={vi.fn()}
        deps={makeMtpDeps({ listMtpDevices })}
      />,
    );
    await waitFor(() => expect(screen.getByTestId("disk-selector-trigger")));
    expect(listMtpDevices).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId("disk-selector-trigger"));
    await screen.findByTestId("disk-selector-menu");
    expect(listMtpDevices).toHaveBeenCalledTimes(2);
  });

  it("контекстное меню устройства извлекает его", async () => {
    const user = userEvent.setup();
    const disconnectMtpDevice = vi.fn(() => Promise.resolve(true));
    renderWithProviders(
      <DiskSelector
        currentSource={{ kind: "mtp", deviceId: "mtp-one", storageId: 1 }}
        currentPath="/"
        onSelect={vi.fn()}
        onSelectDevice={vi.fn()}
        deps={makeMtpDeps({ disconnectMtpDevice })}
      />,
    );
    await openMenu(user);
    rightClick(screen.getByTestId("disk-selector-mtp-mtp-one:1"));
    await user.click(screen.getByRole("menuitem", { name: "Извлечь" }));
    await waitFor(() => expect(disconnectMtpDevice).toHaveBeenCalledWith("mtp-one"));
  });

  it("пустой список устройств не рендерит секцию", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <DiskSelector currentPath="/" onSelect={vi.fn()} deps={makeMtpDeps({
        listMtpDevices: vi.fn(() => Promise.resolve({ devices: [], inaccessible: [] })),
      })} />,
    );
    await openMenu(user);
    expect(screen.queryByTestId("disk-selector-devices-title")).not.toBeInTheDocument();
    expect(screen.queryByTestId("disk-selector-no-devices")).not.toBeInTheDocument();
  });

  it("ошибка перечисления телефонов не глотается молча — репорт в onError, список пуст", async () => {
    const user = userEvent.setup();
    const onError = vi.fn();
    // Занятый gvfs-ом телефон доезжает внутри листинга (см. тест выше), а
    // реджект команды — это сбой перечисления USB-шины; и тот, и другой
    // не должны глотаться молча («ничего не поменялось» без объяснения).
    renderWithProviders(
      <DiskSelector
        currentPath="/"
        onSelect={vi.fn()}
        onError={onError}
        deps={makeMtpDeps({
          listMtpDevices: vi.fn(() =>
            Promise.reject(new FsError("mtpExclusiveAccess", "busy")),
          ),
        })}
      />,
    );
    await openMenu(user);
    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith(
        "ОС не даёт открыть USB-устройство. Закройте процесс, который его использует.",
      ),
    );
    expect(screen.queryByTestId("disk-selector-devices-title")).not.toBeInTheDocument();
  });

  it("занятый другим процессом телефон виден как недоступный с причиной", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <DiskSelector
        currentPath="/"
        onSelect={vi.fn()}
        deps={makeMtpDeps({
          listMtpDevices: vi.fn(() =>
            Promise.resolve({
              devices: [],
              inaccessible: [
                {
                  id: "mtp-busy",
                  manufacturer: "OnePlus",
                  model: "Phone 15",
                  code: "mtpExclusiveAccess" as const,
                  message: "USB error: interface is busy (errno 16)",
                },
              ],
            }),
          ),
        })}
      />,
    );
    await openMenu(user);
    const row = screen.getByTestId("disk-selector-mtp-inaccessible-mtp-busy");
    expect(row).toBeDisabled();
    expect(row).toHaveTextContent("ОС не даёт открыть USB-устройство");
    // Выбор недоступного хранилища невозможен — onSelectDevice не вызывается.
    expect(screen.queryByTestId("disk-selector-mtp-mtp-busy:1")).not.toBeInTheDocument();
  });
});
