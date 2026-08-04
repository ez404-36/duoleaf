import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { FileEntry } from "@/types/sftp";
import type { MountPoint } from "@/services/fs";
import type { PanelSource } from "@/types/panel";
import type { LoadDir } from "./usePanel";
import { usePanel } from "./usePanel";
import { tabLabel, usePanelTabs } from "./usePanelTabs";
import type { SavedPanelSession } from "@/settings/sessionStore";

const local: PanelSource = { kind: "local" };

/** Два локальных диска для тестов группировки вкладок «хост + диск». */
const twoLocalDisks: MountPoint[] = [
  { name: "/", path: "/", mounted: true, device: "/dev/sda1" },
  { name: "USB", path: "/media/user/USB", mounted: true, device: "/dev/sdb1" },
];

function file(name: string, kind: FileEntry["kind"] = "file"): FileEntry {
  return {
    name,
    kind,
    size: 0,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: null,
    birthtime: null,
  };
}

function makeLoader(map: Readonly<Record<string, readonly FileEntry[]>>): LoadDir {
  return vi.fn((_source: PanelSource, path: string) => {
    const entries: readonly FileEntry[] = map[path] ?? [];
    return Promise.resolve([...entries]);
  });
}

/**
 * Комбинированный тестовый хук: живой usePanel + usePanelTabs над ним, как в
 * DualPanelManager (одна сторона). `changeSourceToPath` — заглушка (в тестах
 * все вкладки того же source, смена источника проверяется отдельно).
 */
function useTabsHarness(loader: LoadDir, initialPath: string): {
  panel: ReturnType<typeof usePanel>;
  tabs: ReturnType<typeof usePanelTabs>;
} {
  const panel = usePanel(local, initialPath, loader);
  const changeSourceToPath = vi.fn();
  const tabs = usePanelTabs(panel, local, changeSourceToPath);
  return { panel, tabs };
}

describe("tabLabel", () => {
  it("возвращает basename пути", () => {
    expect(tabLabel("/home/egor/scripts")).toBe("scripts");
    expect(tabLabel("/home")).toBe("home");
  });

  it("для корня возвращает /", () => {
    expect(tabLabel("/")).toBe("/");
    expect(tabLabel("")).toBe("/");
  });
});

describe("usePanelTabs", () => {
  it("стартует с одной вкладкой — снимок текущего пути", async () => {
    const load = makeLoader({ "/home": [file("a")] });
    const { result } = renderHook(() => useTabsHarness(load, "/home"));
    await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
    expect(result.current.tabs.tabs).toHaveLength(1);
    expect(result.current.tabs.tabs[0]!.snapshot.path).toBe("/home");
    expect(result.current.tabs.activeTabId).toBe("0");
  });

  it("newTab добавляет вкладку с текущим путём и делает её активной", async () => {
    const load = makeLoader({ "/home": [file("a")] });
    const { result } = renderHook(() => useTabsHarness(load, "/home"));
    await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
    act(() => {
      result.current.tabs.newTab();
    });
    expect(result.current.tabs.tabs).toHaveLength(2);
    expect(result.current.tabs.tabs[1]!.snapshot.path).toBe("/home");
    expect(result.current.tabs.activeTabId).toBe(result.current.tabs.tabs[1]!.id);
  });

  it("closeTab убирает вкладку и активирует соседнюю", async () => {
    const load = makeLoader({ "/home": [file("a")] });
    const { result } = renderHook(() => useTabsHarness(load, "/home"));
    await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
    act(() => {
      result.current.tabs.newTab();
    });
    const secondId = result.current.tabs.activeTabId;
    act(() => {
      result.current.tabs.closeTab(secondId);
    });
    expect(result.current.tabs.tabs).toHaveLength(1);
    expect(result.current.tabs.activeTabId).toBe("0");
  });

  it("последнюю вкладку закрыть нельзя (no-op)", async () => {
    const load = makeLoader({ "/home": [file("a")] });
    const { result } = renderHook(() => useTabsHarness(load, "/home"));
    await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
    act(() => {
      result.current.tabs.closeTab("0");
    });
    expect(result.current.tabs.tabs).toHaveLength(1);
    expect(result.current.tabs.activeTabId).toBe("0");
  });

  it("переключение сохраняет путь уходящей и восстанавливает входящей вкладки", async () => {
    const load = makeLoader({
      "/home": [file("sub", "directory")],
      "/home/sub": [file("inner")],
      "/other": [file("x")],
    });
    const { result } = renderHook(() => useTabsHarness(load, "/home"));
    await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));

    // Новая вкладка (дубль /home), затем уводим её на /other.
    act(() => {
      result.current.tabs.newTab();
    });
    const tab1 = "0";
    const tab2 = result.current.tabs.activeTabId;
    await act(async () => {
      await result.current.panel.navigateTo("/other");
    });
    expect(result.current.panel.path).toBe("/other");

    // Переключаемся на первую вкладку — должна восстановиться на /home.
    act(() => {
      result.current.tabs.selectTab(tab1);
    });
    await waitFor(() => expect(result.current.panel.path).toBe("/home"));

    // Возврат на вторую вкладку — снимок /other сохранён и восстановлен.
    act(() => {
      result.current.tabs.selectTab(tab2);
    });
    await waitFor(() => expect(result.current.panel.path).toBe("/other"));
  });

  it("переключение восстанавливает состояние сортировки вкладки", async () => {
    const load = makeLoader({ "/home": [file("a")], "/other": [file("x")] });
    const { result } = renderHook(() => useTabsHarness(load, "/home"));
    await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));

    // Меняем сортировку на первой вкладке (name → desc через двойной toggle не
    // нужен: setSort("size") ставит size/asc).
    act(() => {
      result.current.panel.setSort("size");
    });
    expect(result.current.panel.sort).toEqual({ key: "size", dir: "asc" });

    // Новая вкладка (унаследует size/asc снимком), меняем её сортировку.
    act(() => {
      result.current.tabs.newTab();
    });
    const tab2 = result.current.tabs.activeTabId;
    act(() => {
      result.current.panel.setSort("mtime");
    });
    expect(result.current.panel.sort).toEqual({ key: "mtime", dir: "asc" });

    // Назад на первую — сортировка восстановлена в size/asc.
    act(() => {
      result.current.tabs.selectTab("0");
    });
    await waitFor(() => expect(result.current.panel.sort).toEqual({ key: "size", dir: "asc" }));

    // Снова на вторую — mtime/asc восстановлена.
    act(() => {
      result.current.tabs.selectTab(tab2);
    });
    await waitFor(() => expect(result.current.panel.sort).toEqual({ key: "mtime", dir: "asc" }));
  });

  it("метка активной вкладки следует за навигацией панели (регрессия)", async () => {
    const load = makeLoader({
      "/home/egor": [file(".cache", "directory")],
      "/home/egor/.cache": [file("x")],
    });
    const { result } = renderHook(() => useTabsHarness(load, "/home/egor"));
    await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));

    // Стартовая метка активной вкладки — basename стартового пути.
    expect(result.current.tabs.tabs[0]!.snapshot.path).toBe("/home/egor");
    expect(tabLabel(result.current.tabs.tabs[0]!.snapshot.path)).toBe("egor");

    // Переход в подпапку — метка активной вкладки обновляется на новый путь.
    await act(async () => {
      await result.current.panel.navigateInto(file(".cache", "directory"));
    });
    await waitFor(() => expect(result.current.panel.path).toBe("/home/egor/.cache"));
    expect(result.current.tabs.tabs[0]!.snapshot.path).toBe("/home/egor/.cache");
    expect(tabLabel(result.current.tabs.tabs[0]!.snapshot.path)).toBe(".cache");

    // Возврат вверх — метка снова отражает родительский путь.
    await act(async () => {
      await result.current.panel.navigateUp();
    });
    await waitFor(() => expect(result.current.panel.path).toBe("/home/egor"));
    expect(tabLabel(result.current.tabs.tabs[0]!.snapshot.path)).toBe("egor");
  });

  it("nextTab переключает по кругу", async () => {
    const load = makeLoader({ "/home": [file("a")] });
    const { result } = renderHook(() => useTabsHarness(load, "/home"));
    await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
    act(() => {
      result.current.tabs.newTab();
    });
    act(() => {
      result.current.tabs.newTab();
    });
    expect(result.current.tabs.tabs).toHaveLength(3);
    // Активна третья (последняя). nextTab → по кругу на первую.
    act(() => {
      result.current.tabs.nextTab();
    });
    expect(result.current.tabs.activeTabId).toBe("0");
  });

  it("selectTab на уже активную вкладку — no-op", async () => {
    const load = makeLoader({ "/home": [file("a")] });
    const { result } = renderHook(() => useTabsHarness(load, "/home"));
    await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
    act(() => {
      result.current.tabs.selectTab("0");
    });
    expect(result.current.tabs.activeTabId).toBe("0");
    expect(result.current.tabs.tabs).toHaveLength(1);
  });

  it("selectTab несуществующей вкладки — no-op", async () => {
    const load = makeLoader({ "/home": [file("a")] });
    const { result } = renderHook(() => useTabsHarness(load, "/home"));
    await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
    act(() => {
      result.current.tabs.newTab();
    });
    const active = result.current.tabs.activeTabId;
    act(() => {
      result.current.tabs.selectTab("nope");
    });
    // Активная вкладка не изменилась, состав вкладок прежний.
    expect(result.current.tabs.activeTabId).toBe(active);
    expect(result.current.tabs.tabs).toHaveLength(2);
  });

  it("closeTab несуществующей вкладки — no-op", async () => {
    const load = makeLoader({ "/home": [file("a")] });
    const { result } = renderHook(() => useTabsHarness(load, "/home"));
    await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
    act(() => {
      result.current.tabs.newTab();
    });
    act(() => {
      result.current.tabs.closeTab("nope");
    });
    expect(result.current.tabs.tabs).toHaveLength(2);
  });

  it("переключение на вкладку с тем же источником не зовёт changeSourceToPath", async () => {
    const load = makeLoader({ "/home": [file("a")], "/other": [file("x")] });
    const changeSourceToPath = vi.fn();
    const { result } = renderHook(() => {
      const panel = usePanel(local, "/home", load);
      const tabs = usePanelTabs(panel, local, changeSourceToPath);
      return { panel, tabs };
    });
    await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
    act(() => {
      result.current.tabs.newTab();
    });
    await act(async () => {
      await result.current.panel.navigateTo("/other");
    });
    act(() => {
      result.current.tabs.selectTab("0");
    });
    // Тот же source (local) — восстановление через navigateTo, без смены источника.
    expect(changeSourceToPath).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.panel.path).toBe("/home"));
  });

  it("переключение на вкладку с другим источником зовёт changeSourceToPath(source, path)", async () => {
    const load = makeLoader({ "/home": [file("a")], "/srv": [file("s")] });
    const changeSourceToPath = vi.fn();
    const remote: PanelSource = { kind: "remote", alias: "srv" };
    // Живой source управляется извне (как leftSource в менеджере). Активная
    // вкладка всегда следует за живым source; чтобы получить вкладку с ДРУГИМ
    // источником, создаём вторую вкладку, затем на ней меняем живой source.
    const { result, rerender } = renderHook(
      ({ src }: { src: PanelSource }) => {
        const panel = usePanel(src, "/home", load);
        const tabs = usePanelTabs(panel, src, changeSourceToPath);
        return { panel, tabs };
      },
      { initialProps: { src: local as PanelSource } },
    );
    await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));

    // Вкладка 1 создаётся на local:/home и становится активной.
    act(() => {
      result.current.tabs.newTab();
    });
    const tab1 = result.current.tabs.activeTabId;
    // На вкладке 1 меняем живой источник на remote (как HostSelector). Вкладка 1
    // следует за источником — теперь она remote:/srv.
    rerender({ src: remote });
    await waitFor(() => expect(result.current.panel.source).toEqual(remote));
    await act(async () => {
      await result.current.panel.navigateTo("/srv");
    });

    // Возврат на вкладку 0 (снимок local:/home) — другой источник, чем текущий
    // живой (remote) → восстановление через changeSourceToPath(local, "/home").
    act(() => {
      result.current.tabs.selectTab("0");
    });
    expect(changeSourceToPath).toHaveBeenCalledWith(local, "/home");
    void tab1;
  });

  describe("openPathInNewTab", () => {
    it("добавляет новую вкладку на заданном пути и делает её активной", async () => {
      const load = makeLoader({
        "/home": [file("sub", "directory")],
        "/home/sub": [file("inner")],
      });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));

      act(() => {
        result.current.tabs.openPathInNewTab("/home/sub");
      });
      expect(result.current.tabs.tabs).toHaveLength(2);
      expect(result.current.tabs.activeTabId).toBe(result.current.tabs.tabs[1]!.id);
      await waitFor(() => expect(result.current.panel.path).toBe("/home/sub"));
      expect(result.current.panel.entries).toEqual([file("inner")]);
    });

    it("новая вкладка — чистый вид целевого пути (без выделения/фильтра предыдущей)", async () => {
      const load = makeLoader({
        "/home": [file("a"), file("sub", "directory")],
        "/home/sub": [file("inner")],
      });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(2));
      act(() => {
        result.current.panel.selectOnly("a");
      });
      act(() => {
        result.current.panel.setFilter("a");
      });

      act(() => {
        result.current.tabs.openPathInNewTab("/home/sub");
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/home/sub"));
      expect([...result.current.panel.selected]).toEqual([]);
      expect(result.current.panel.filter).toBe("");
      expect(result.current.panel.cursor).toBeNull();
    });

    it("сохраняет снимок уходящей вкладки перед добавлением новой", async () => {
      const load = makeLoader({
        "/home": [file("a"), file("sub", "directory")],
        "/home/sub": [file("inner")],
      });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(2));
      act(() => {
        result.current.panel.selectOnly("a");
      });

      act(() => {
        result.current.tabs.openPathInNewTab("/home/sub");
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/home/sub"));

      // Возврат на вкладку 0 — выделение "a" восстановлено (F2, снимок уходящей
      // вкладки был зафиксирован перед добавлением новой).
      act(() => {
        result.current.tabs.selectTab("0");
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/home"));
      expect([...result.current.panel.selected]).toEqual(["a"]);
    });

    it("возврат на исходную вкладку восстанавливает исходный путь без повторного navigateFresh", async () => {
      const load = makeLoader({
        "/home": [file("sub", "directory")],
        "/home/sub": [file("inner")],
      });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));

      act(() => {
        result.current.tabs.openPathInNewTab("/home/sub");
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/home/sub"));

      act(() => {
        result.current.tabs.selectTab("0");
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/home"));
      expect(result.current.panel.canGoBack).toBe(false);
    });
  });

  describe("F2 — полное сохранение состояния при переключении", () => {
    it("переключение сохраняет и восстанавливает выделение/курсор/фильтр", async () => {
      const load = makeLoader({
        "/home": [file("a"), file("b"), file("c")],
        "/other": [file("x"), file("y")],
      });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(3));

      // На вкладке 0 (/home) выделяем, ставим курсор и фильтр.
      act(() => {
        result.current.panel.selectOnly("a");
      });
      act(() => {
        result.current.panel.toggleSelected("b");
      });
      act(() => {
        result.current.panel.setCursor("b");
      });
      act(() => {
        result.current.panel.setFilter("a");
      });

      // Новая вкладка (чистый вид /home), уводим её на /other.
      act(() => {
        result.current.tabs.newTab();
      });
      const tab2 = result.current.tabs.activeTabId;
      await act(async () => {
        await result.current.panel.navigateTo("/other");
      });
      expect(result.current.panel.path).toBe("/other");

      // Возврат на вкладку 0 — выделение/курсор/фильтр восстановлены (F2).
      act(() => {
        result.current.tabs.selectTab("0");
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/home"));
      expect([...result.current.panel.selected].sort()).toEqual(["a", "b"]);
      expect(result.current.panel.cursor).toBe("b");
      expect(result.current.panel.filter).toBe("a");

      // Возврат на вкладку 2 — её (пустое) состояние тоже восстановлено.
      act(() => {
        result.current.tabs.selectTab(tab2);
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/other"));
      expect([...result.current.panel.selected]).toEqual([]);
    });

    it("newTab даёт чистый вид текущего пути (без наследования выделения)", async () => {
      const load = makeLoader({ "/home": [file("a"), file("b")] });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(2));
      act(() => {
        result.current.panel.selectOnly("a");
      });
      act(() => {
        result.current.panel.setFilter("a");
      });
      act(() => {
        result.current.tabs.newTab();
      });
      // Новая вкладка — тот же путь, но без выделения/фильтра предыдущей.
      expect(result.current.panel.path).toBe("/home");
      expect([...result.current.panel.selected]).toEqual([]);
      expect(result.current.panel.filter).toBe("");
      expect(result.current.panel.cursor).toBeNull();
    });

    it("переключение на вкладку того же источника не вызывает повторную загрузку листинга", async () => {
      const load = makeLoader({
        "/home": [file("a")],
        "/other": [file("x")],
      });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      act(() => {
        result.current.tabs.newTab();
      });
      await act(async () => {
        await result.current.panel.navigateTo("/other");
      });
      const callsBefore = (load as ReturnType<typeof vi.fn>).mock.calls.length;

      // Переключение назад на вкладку 0 — восстановление через restore (без loadDir).
      act(() => {
        result.current.tabs.selectTab("0");
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/home"));
      expect((load as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsBefore);
    });
  });

  describe("фильтрация вкладок по группе «хост + диск»", () => {
    it("вкладки одного local-диска видны все вместе", async () => {
      const load = makeLoader({ "/home": [file("a")], "/home/sub": [file("b")] });
      const { result } = renderHook(() => {
        const panel = usePanel(local, "/home", load);
        const tabs = usePanelTabs(panel, local, vi.fn(), twoLocalDisks);
        return { panel, tabs };
      });
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      act(() => {
        result.current.tabs.newTab();
      });
      expect(result.current.tabs.tabs).toHaveLength(2);
    });

    it("вкладка на другом локальном диске скрыта из видимого списка", async () => {
      const load = makeLoader({
        "/home": [file("a")],
        "/media/user/USB": [file("x")],
      });
      const { result } = renderHook(() => {
        const panel = usePanel(local, "/home", load);
        const tabs = usePanelTabs(panel, local, vi.fn(), twoLocalDisks);
        return { panel, tabs };
      });
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));

      // Вкладка 1 — дубль /home (диск "/"), затем уводим её на USB-диск.
      act(() => {
        result.current.tabs.newTab();
      });
      const usbTab = result.current.tabs.activeTabId;
      await act(async () => {
        await result.current.panel.navigateTo("/media/user/USB");
      });
      // Теперь активная вкладка — на диске USB; вкладка 0 (диск "/") скрыта.
      expect(result.current.tabs.tabs.map((t) => t.id)).toEqual([usbTab]);
    });

    it("возврат на вкладку исходного диска снова показывает только его вкладки", async () => {
      const load = makeLoader({
        "/home": [file("a")],
        "/media/user/USB": [file("x")],
      });
      const { result } = renderHook(() => {
        const panel = usePanel(local, "/home", load);
        const tabs = usePanelTabs(panel, local, vi.fn(), twoLocalDisks);
        return { panel, tabs };
      });
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      act(() => {
        result.current.tabs.newTab();
      });
      const usbTab = result.current.tabs.activeTabId;
      await act(async () => {
        await result.current.panel.navigateTo("/media/user/USB");
      });
      expect(result.current.tabs.tabs.map((t) => t.id)).toEqual([usbTab]);

      // selectTab не фильтруется — можно переключиться на скрытую вкладку 0
      // напрямую (как из PanelTabsBar другой группы это делать не может, но
      // сам примитив это поддерживает — см. модульную документацию).
      act(() => {
        result.current.tabs.selectTab("0");
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/home"));
      // Снова на диске "/" — видна только вкладка 0.
      expect(result.current.tabs.tabs.map((t) => t.id)).toEqual(["0"]);
    });

    it("nextTab (Ctrl+Tab) переключает только внутри группы текущего диска", async () => {
      const load = makeLoader({
        "/home": [file("a")],
        "/media/user/USB": [file("x")],
      });
      const { result } = renderHook(() => {
        const panel = usePanel(local, "/home", load);
        const tabs = usePanelTabs(panel, local, vi.fn(), twoLocalDisks);
        return { panel, tabs };
      });
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));

      // Вкладка 1 — на диске "/" (дубль /home).
      act(() => {
        result.current.tabs.newTab();
      });
      // Вкладка 2 — уводим на USB.
      act(() => {
        result.current.tabs.newTab();
      });
      const usbTab = result.current.tabs.activeTabId;
      await act(async () => {
        await result.current.panel.navigateTo("/media/user/USB");
      });
      expect(result.current.tabs.tabs).toHaveLength(1);

      // nextTab на единственной вкладке группы USB — no-op (не перескакивает
      // на вкладки диска "/").
      act(() => {
        result.current.tabs.nextTab();
      });
      expect(result.current.tabs.activeTabId).toBe(usbTab);
      expect(result.current.panel.path).toBe("/media/user/USB");
    });

    it("closeTab не закрывает единственную видимую вкладку группы, даже если есть скрытые вкладки другого диска", async () => {
      const load = makeLoader({
        "/home": [file("a")],
        "/media/user/USB": [file("x")],
      });
      const { result } = renderHook(() => {
        const panel = usePanel(local, "/home", load);
        const tabs = usePanelTabs(panel, local, vi.fn(), twoLocalDisks);
        return { panel, tabs };
      });
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));

      act(() => {
        result.current.tabs.newTab();
      });
      const usbTab = result.current.tabs.activeTabId;
      await act(async () => {
        await result.current.panel.navigateTo("/media/user/USB");
      });
      expect(result.current.tabs.tabs).toHaveLength(1);

      // Попытка закрыть единственную ВИДИМУЮ вкладку (группа USB) — no-op,
      // хотя в состоянии есть ещё вкладка 0 (диск "/").
      act(() => {
        result.current.tabs.closeTab(usbTab);
      });
      expect(result.current.tabs.tabs).toHaveLength(1);
      expect(result.current.tabs.activeTabId).toBe(usbTab);
    });

    it("closeTab закрывает вкладку группы и активирует соседнюю той же группы", async () => {
      const load = makeLoader({
        "/home": [file("a"), file("sub", "directory")],
        "/home/sub": [file("inner")],
        "/media/user/USB": [file("x")],
      });
      const { result } = renderHook(() => {
        const panel = usePanel(local, "/home", load);
        const tabs = usePanelTabs(panel, local, vi.fn(), twoLocalDisks);
        return { panel, tabs };
      });
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(2));

      // Вкладка 1 — второй таб диска "/" (дубль /home).
      act(() => {
        result.current.tabs.newTab();
      });
      const tab1 = result.current.tabs.activeTabId;
      // Вкладка 2 — уводим на USB, затем возвращаемся на диск "/" (вкладка 1).
      act(() => {
        result.current.tabs.newTab();
      });
      await act(async () => {
        await result.current.panel.navigateTo("/media/user/USB");
      });
      act(() => {
        result.current.tabs.selectTab(tab1);
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/home"));
      // Видимые вкладки — только группа диска "/": 0 и 1.
      expect(result.current.tabs.tabs.map((t) => t.id).sort()).toEqual(["0", tab1].sort());

      // Закрываем активную (tab1) — активируется сосед в ТОЙ ЖЕ группе (вкладка 0).
      act(() => {
        result.current.tabs.closeTab(tab1);
      });
      expect(result.current.tabs.activeTabId).toBe("0");
      await waitFor(() => expect(result.current.panel.path).toBe("/home"));
    });

    it("вкладки local и remote никогда не смешиваются в одном видимом списке", async () => {
      const load = makeLoader({ "/home": [file("a")], "/srv": [file("s")] });
      const changeSourceToPath = vi.fn();
      const remote: PanelSource = { kind: "remote", alias: "srv" };
      const { result, rerender } = renderHook(
        ({ src }: { src: PanelSource }) => {
          const panel = usePanel(src, "/home", load);
          const tabs = usePanelTabs(panel, src, changeSourceToPath, twoLocalDisks);
          return { panel, tabs };
        },
        { initialProps: { src: local as PanelSource } },
      );
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));

      // Вкладка 1 — local:/home.
      act(() => {
        result.current.tabs.newTab();
      });
      // Переключаем живой источник на remote (как HostSelector) — вкладка 1
      // следует за источником.
      rerender({ src: remote });
      await waitFor(() => expect(result.current.panel.source).toEqual(remote));
      await act(async () => {
        await result.current.panel.navigateTo("/srv");
      });
      // Видна только сама remote-вкладка — local-вкладка 0 скрыта.
      expect(result.current.tabs.tabs).toHaveLength(1);
      expect(result.current.tabs.tabs[0]!.snapshot.source).toEqual(remote);
    });

    it("без списка дисков (undefined/пустой) все local-вкладки видны вместе (деградация)", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      act(() => {
        result.current.tabs.newTab();
      });
      // useTabsHarness не передаёт disks (дефолт []) — фильтрация по диску
      // не работает, но обе вкладки local всё равно видны (общий ключ).
      expect(result.current.tabs.tabs).toHaveLength(2);
    });
  });

  describe("togglePin", () => {
    it("новая вкладка стартует откреплённой", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      expect(result.current.tabs.tabs[0]!.pinned).toBe(false);
    });

    it("переключает pinned вкладки туда-обратно", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      act(() => {
        result.current.tabs.togglePin("0");
      });
      expect(result.current.tabs.tabs[0]!.pinned).toBe(true);
      act(() => {
        result.current.tabs.togglePin("0");
      });
      expect(result.current.tabs.tabs[0]!.pinned).toBe(false);
    });

    it("не затрагивает pinned других вкладок", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      act(() => {
        result.current.tabs.newTab();
      });
      const secondId = result.current.tabs.activeTabId;
      act(() => {
        result.current.tabs.togglePin(secondId);
      });
      expect(result.current.tabs.tabs.find((tt) => tt.id === "0")!.pinned).toBe(false);
      expect(result.current.tabs.tabs.find((tt) => tt.id === secondId)!.pinned).toBe(true);
    });

    it("togglePin несуществующей вкладки — no-op", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      act(() => {
        result.current.tabs.togglePin("nope");
      });
      expect(result.current.tabs.tabs).toHaveLength(1);
      expect(result.current.tabs.tabs[0]!.pinned).toBe(false);
    });

    it("pinned сохраняется в снимке при переключении вкладок", async () => {
      const load = makeLoader({ "/home": [file("a")], "/other": [file("x")] });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      act(() => {
        result.current.tabs.togglePin("0");
      });
      act(() => {
        result.current.tabs.newTab();
      });
      const secondId = result.current.tabs.activeTabId;
      await act(async () => {
        await result.current.panel.navigateTo("/other");
      });
      act(() => {
        result.current.tabs.selectTab("0");
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/home"));
      expect(result.current.tabs.tabs.find((tt) => tt.id === "0")!.pinned).toBe(true);
      act(() => {
        result.current.tabs.selectTab(secondId);
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/other"));
      expect(result.current.tabs.tabs.find((tt) => tt.id === secondId)!.pinned).toBe(false);
    });
  });

  describe("duplicateTab", () => {
    it("создаёт копию вкладки на том же пути и делает её активной", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      act(() => {
        result.current.tabs.duplicateTab("0");
      });
      expect(result.current.tabs.tabs).toHaveLength(2);
      const newId = result.current.tabs.activeTabId;
      expect(newId).not.toBe("0");
      await waitFor(() => expect(result.current.panel.path).toBe("/home"));
    });

    it("дубль вставляется сразу после оригинала", async () => {
      const load = makeLoader({ "/home": [file("a")], "/other": [file("x")] });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      act(() => {
        result.current.tabs.newTab();
      });
      await act(async () => {
        await result.current.panel.navigateTo("/other");
      });
      // Дублируем вкладку "0" (не активную сейчас) — вставляется сразу за ней,
      // то есть между "0" и второй вкладкой (/other).
      act(() => {
        result.current.tabs.duplicateTab("0");
      });
      const ids = result.current.tabs.tabs.map((tt) => tt.id);
      expect(ids[0]).toBe("0");
      expect(ids[1]).toBe(result.current.tabs.activeTabId);
      expect(ids).toHaveLength(3);
    });

    it("дубль — чистый вид (без выделения/курсора/фильтра/истории оригинала)", async () => {
      const load = makeLoader({ "/home": [file("a"), file("b")] });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(2));
      act(() => {
        result.current.panel.selectOnly("a");
      });
      act(() => {
        result.current.panel.setFilter("a");
      });
      act(() => {
        result.current.tabs.duplicateTab("0");
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/home"));
      expect([...result.current.panel.selected]).toEqual([]);
      expect(result.current.panel.filter).toBe("");
      expect(result.current.panel.cursor).toBeNull();
    });

    it("дубль стартует откреплённым, даже если оригинал был закреплён", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      act(() => {
        result.current.tabs.togglePin("0");
      });
      act(() => {
        result.current.tabs.duplicateTab("0");
      });
      const newId = result.current.tabs.activeTabId;
      expect(result.current.tabs.tabs.find((tt) => tt.id === newId)!.pinned).toBe(false);
      expect(result.current.tabs.tabs.find((tt) => tt.id === "0")!.pinned).toBe(true);
    });

    it("duplicateTab несуществующей вкладки — no-op", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      act(() => {
        result.current.tabs.duplicateTab("nope");
      });
      expect(result.current.tabs.tabs).toHaveLength(1);
      expect(result.current.tabs.activeTabId).toBe("0");
    });

    it("дублирование НЕактивной вкладки берёт путь из её снимка, сохраняя снимок текущей активной", async () => {
      const load = makeLoader({
        "/home": [file("a")],
        "/other": [file("x")],
      });
      const { result } = renderHook(() => useTabsHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      // Вкладка 1 — /other, становится активной.
      act(() => {
        result.current.tabs.newTab();
      });
      await act(async () => {
        await result.current.panel.navigateTo("/other");
      });
      // Дублируем вкладку "0" (/home, сейчас неактивна и не отражена живой панелью).
      act(() => {
        result.current.tabs.duplicateTab("0");
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/home"));
      // Возврат на вкладку 1 — её путь /other не был затронут дублированием.
      const originalSecondId = result.current.tabs.tabs.find(
        (tt) => tt.id !== "0" && tt.id !== result.current.tabs.activeTabId,
      )!.id;
      act(() => {
        result.current.tabs.selectTab(originalSecondId);
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/other"));
    });
  });

  describe("initialSession (restoreTabsOnStartup)", () => {
    /** Хук с явным initialSession/onPersist — не переиспользует useTabsHarness. */
    function useSessionHarness(
      loader: LoadDir,
      initialPath: string,
      initialSession?: SavedPanelSession,
      onPersist?: (session: SavedPanelSession) => void,
    ): { panel: ReturnType<typeof usePanel>; tabs: ReturnType<typeof usePanelTabs> } {
      const panel = usePanel(local, initialPath, loader);
      const changeSourceToPath = vi.fn();
      const tabs = usePanelTabs(
        panel,
        local,
        changeSourceToPath,
        undefined,
        initialSession,
        onPersist,
      );
      return { panel, tabs };
    }

    it("без initialSession стартует как обычно — одна hydrated вкладка", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => useSessionHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      expect(result.current.tabs.tabs).toHaveLength(1);
      expect(result.current.tabs.tabs[0]!.hydrated).toBe(true);
    });

    it("с initialSession стартует со всеми сохранёнными вкладками, не hydrated", async () => {
      const load = makeLoader({ "/home": [file("a")], "/tmp": [file("t")] });
      const session: SavedPanelSession = {
        tabs: [
          { source: local, path: "/home", pinned: true },
          { source: local, path: "/tmp", pinned: false },
        ],
        activeIndex: 0,
      };
      const { result } = renderHook(() => useSessionHarness(load, "/home", session));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      expect(result.current.tabs.tabs).toHaveLength(2);
      expect(result.current.tabs.tabs[0]!.pinned).toBe(true);
      expect(result.current.tabs.tabs[1]!.pinned).toBe(false);
    });

    it("активная вкладка сессии отражается displayTabs как hydrated (снимок — живая панель)", async () => {
      // В реальном DualPanelManager путь активной вкладки сессии применяется к
      // живой панели ДО инициализации usePanelTabs — через pendingPathRef/
      // resolveInitialPath (см. DualPanelManager). usePanelTabs сама этим не
      // управляет: она лишь строит список вкладок из сессии и подставляет
      // живой path/source в снимок АКТИВНОЙ вкладки (displayTabs). Здесь
      // эмулируем уже применённый путь через initialPath хука.
      const load = makeLoader({ "/home": [file("a")], "/tmp": [file("t")] });
      const session: SavedPanelSession = {
        tabs: [
          { source: local, path: "/home", pinned: false },
          { source: local, path: "/tmp", pinned: false },
        ],
        activeIndex: 1,
      };
      const { result } = renderHook(() => useSessionHarness(load, "/tmp", session));
      await waitFor(() => expect(result.current.panel.entries).toEqual([file("t")]));
      expect(result.current.tabs.activeTabId).toBe("1");
      expect(result.current.tabs.tabs.find((tt) => tt.id === "1")!.snapshot.path).toBe("/tmp");
    });

    it("восстановленная неактивная вкладка (hydrated: false) при переключении на неё грузит реальный листинг", async () => {
      const load = makeLoader({ "/home": [file("a")], "/tmp": [file("t")] });
      const session: SavedPanelSession = {
        tabs: [
          { source: local, path: "/home", pinned: false },
          { source: local, path: "/tmp", pinned: false },
        ],
        activeIndex: 0,
      };
      const { result } = renderHook(() => useSessionHarness(load, "/home", session));
      await waitFor(() => expect(result.current.panel.path).toBe("/home"));
      expect(result.current.tabs.tabs[1]!.hydrated).toBe(false);
      // Переключаемся на вкладку 1 (/tmp, hydrated: false) — должен реально
      // загрузиться листинг (navigateFresh), а не показать пустой снимок.
      act(() => {
        result.current.tabs.selectTab("1");
      });
      await waitFor(() => expect(result.current.panel.path).toBe("/tmp"));
      expect(result.current.panel.entries).toEqual([file("t")]);
    });

    it("activeIndex вне диапазона live-массива (0) — активной становится первая вкладка", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const session: SavedPanelSession = {
        tabs: [{ source: local, path: "/home", pinned: false }],
        activeIndex: 0,
      };
      const { result } = renderHook(() => useSessionHarness(load, "/home", session));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      expect(result.current.tabs.activeTabId).toBe("0");
    });

    it("onPersist вызывается при изменении вкладок (newTab)", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const onPersist = vi.fn();
      const { result } = renderHook(() => useSessionHarness(load, "/home", undefined, onPersist));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      onPersist.mockClear();
      act(() => {
        result.current.tabs.newTab();
      });
      expect(onPersist).toHaveBeenCalled();
      const lastCall = onPersist.mock.calls.at(-1)![0] as SavedPanelSession;
      expect(lastCall.tabs).toHaveLength(2);
      expect(lastCall.activeIndex).toBe(1);
    });

    it("onPersist вызывается с pinned/path/source вкладок в актуальном состоянии", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const onPersist = vi.fn();
      const { result } = renderHook(() => useSessionHarness(load, "/home", undefined, onPersist));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      act(() => {
        result.current.tabs.togglePin("0");
      });
      const lastCall = onPersist.mock.calls.at(-1)![0] as SavedPanelSession;
      expect(lastCall).toEqual({
        tabs: [{ source: local, path: "/home", pinned: true }],
        activeIndex: 0,
      });
    });

    it("onPersist отражает навигацию внутри активной вкладки (path обновляется)", async () => {
      const load = makeLoader({ "/home": [file("sub", "directory")], "/home/sub": [file("x")] });
      const onPersist = vi.fn();
      const { result } = renderHook(() => useSessionHarness(load, "/home", undefined, onPersist));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      await act(async () => {
        await result.current.panel.navigateTo("/home/sub");
      });
      const lastCall = onPersist.mock.calls.at(-1)![0] as SavedPanelSession;
      expect(lastCall.tabs[0]!.path).toBe("/home/sub");
    });

    it("без onPersist (undefined) — изменения вкладок не бросают и не вызывают ничего", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => useSessionHarness(load, "/home"));
      await waitFor(() => expect(result.current.panel.entries).toHaveLength(1));
      expect(() => {
        act(() => {
          result.current.tabs.newTab();
        });
      }).not.toThrow();
    });
  });
});
