import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import type { LoadDir } from "./usePanel";
import { usePanel } from "./usePanel";
import { tabLabel, usePanelTabs } from "./usePanelTabs";

const local: PanelSource = { kind: "local" };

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
    expect(result.current.tabs.tabs[0]!.path).toBe("/home");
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
    expect(result.current.tabs.tabs[1]!.path).toBe("/home");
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
});
