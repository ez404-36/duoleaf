import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { HostListDeps } from "./HostList";
import { HostList } from "./HostList";
import { renderWithProviders } from "@/test/renderWithProviders";
import { FsError } from "@/types/fsError";
import type { Reachability, SshHost } from "@/types/sshHost";

const hosts: SshHost[] = [
  { alias: "web", hostname: "10.0.0.1", user: "deploy", port: 2222, identityFile: null },
  { alias: "db", hostname: "10.0.0.2", user: null, port: 22, identityFile: null },
];

function makeDeps(overrides?: Partial<HostListDeps>): HostListDeps {
  return {
    listHosts: vi.fn(() => Promise.resolve(hosts)),
    checkReachability: vi.fn(
      (): Promise<Reachability> => Promise.resolve({ status: "reachable" }),
    ),
    ...overrides,
  };
}

describe("HostList", () => {
  it("рендерит список хостов", async () => {
    renderWithProviders(<HostList deps={makeDeps()} />);
    expect(await screen.findByTestId("host-row-web")).toBeInTheDocument();
    expect(screen.getByTestId("host-row-db")).toBeInTheDocument();
  });

  it("показывает user@host:port для хоста с пользователем", async () => {
    renderWithProviders(<HostList deps={makeDeps()} />);
    expect(await screen.findByText("deploy@10.0.0.1:2222")).toBeInTheDocument();
  });

  it("показывает host:port без пользователя", async () => {
    renderWithProviders(<HostList deps={makeDeps()} />);
    expect(await screen.findByText("10.0.0.2:22")).toBeInTheDocument();
  });

  it("показывает пустое состояние", async () => {
    renderWithProviders(<HostList deps={makeDeps({ listHosts: vi.fn(() => Promise.resolve([])) })} />);
    expect(await screen.findByText(/Хостов нет/)).toBeInTheDocument();
  });

  it("показывает ошибку загрузки", async () => {
    const deps = makeDeps({
      listHosts: vi.fn(() => Promise.reject(new Error("нет доступа к конфигу"))),
    });
    renderWithProviders(<HostList deps={deps} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("нет доступа к конфигу");
  });

  it("выделяет хост по клику", async () => {
    const user = userEvent.setup();
    renderWithProviders(<HostList deps={makeDeps()} />);
    const row = await screen.findByTestId("host-row-web");
    await user.click(row);
    expect(row).toHaveAttribute("aria-selected", "true");
  });

  it("вызывает onSelect по двойному клику", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderWithProviders(<HostList deps={makeDeps()} onSelect={onSelect} />);
    const row = await screen.findByTestId("host-row-web");
    await user.dblClick(row);
    expect(onSelect).toHaveBeenCalledWith(hosts[0]);
  });

  it("двойной клик без onSelect не падает", async () => {
    const user = userEvent.setup();
    renderWithProviders(<HostList deps={makeDeps()} />);
    const row = await screen.findByTestId("host-row-web");
    await user.dblClick(row);
    expect(row).toBeInTheDocument();
  });

  it("проверяет доступность и показывает 'доступен'", async () => {
    const user = userEvent.setup();
    renderWithProviders(<HostList deps={makeDeps()} />);
    await screen.findByTestId("host-row-web");
    const buttons = screen.getAllByText("Проверить");
    await user.click(buttons[0]!);
    await waitFor(() => expect(screen.getByText("доступен")).toBeInTheDocument());
  });

  it("показывает 'недоступен' при unreachable", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      checkReachability: vi.fn(
        (): Promise<Reachability> => Promise.resolve({ status: "unreachable", reason: "timeout" }),
      ),
    });
    renderWithProviders(<HostList deps={deps} />);
    await screen.findByTestId("host-row-web");
    await user.click(screen.getAllByText("Проверить")[0]!);
    await waitFor(() => expect(screen.getByText("недоступен")).toBeInTheDocument());
  });

  it("показывает 'недоступен' если проверка бросила ошибку", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      checkReachability: vi.fn(() => Promise.reject(new Error("сеть недоступна"))),
    });
    renderWithProviders(<HostList deps={deps} />);
    await screen.findByTestId("host-row-web");
    await user.click(screen.getAllByText("Проверить")[0]!);
    await waitFor(() => expect(screen.getByText("недоступен")).toBeInTheDocument());
  });

  it("показывает ошибку загрузки при не-Error отказе", async () => {
    const deps = makeDeps({
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      listHosts: vi.fn(() => Promise.reject("строковый сбой")),
    });
    renderWithProviders(<HostList deps={deps} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("строковый сбой");
  });

  it("'недоступен' при не-Error отказе проверки", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      checkReachability: vi.fn(() => Promise.reject("строковый сбой")),
    });
    renderWithProviders(<HostList deps={deps} />);
    await screen.findByTestId("host-row-web");
    await user.click(screen.getAllByText("Проверить")[0]!);
    await waitFor(() => expect(screen.getByText("недоступен")).toBeInTheDocument());
  });

  it("клик по 'Проверить' не выделяет строку (stopPropagation)", async () => {
    const user = userEvent.setup();
    renderWithProviders(<HostList deps={makeDeps()} />);
    await screen.findByTestId("host-row-web");
    await user.click(screen.getAllByText("Проверить")[0]!);
    expect(screen.getByTestId("host-row-web")).toHaveAttribute("aria-selected", "false");
  });
});

describe("HostList — переводимые ошибки инвентаря", () => {
  // Отказ по правам на `~/.ssh/config` обязан показываться переведённым, а не
  // дампом ОС в её локали (`(os error 13)`).
  it("переводит ошибку чтения конфига по коду, а не показывает текст ОС", async () => {
    const deps = makeDeps({
      listHosts: vi.fn(() =>
        Promise.reject(
          new FsError("permissionDenied", "ошибка ввода-вывода: Отказано в доступе (os error 13)"),
        ),
      ),
    });
    renderWithProviders(<HostList deps={deps} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Нет доступа");
    expect(alert).not.toHaveTextContent("os error 13");
  });

  it("подставляет alias в переводимое сообщение о ненайденном хосте", async () => {
    const deps = makeDeps({
      listHosts: vi.fn(() =>
        Promise.reject(new FsError("sshAliasNotFound", "alias не найден: web", { alias: "web" })),
      ),
    });
    renderWithProviders(<HostList deps={deps} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Хост «web» не найден");
  });

  // Регрессия моста совместимости: Tauri реджектит ЗНАЧЕНИЕМ, а не Error —
  // без нормализации структура превратилась бы в "[object Object]".
  it("нормализует сырой payload реджекта, а не печатает [object Object]", async () => {
    const deps = makeDeps({
      listHosts: vi.fn(() =>
        // Реджект НЕ-Error значением — точное воспроизведение поведения Tauri;
        // подмена на `new Error(...)` обессмыслила бы регрессионную проверку.
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        Promise.reject({
          code: "sshNoHome",
          params: {},
          message: "не удалось определить домашнюю директорию",
        }),
      ),
    });
    renderWithProviders(<HostList deps={deps} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Не удалось определить домашнюю директорию");
    expect(alert).not.toHaveTextContent("[object Object]");
  });

  it("код other сохраняет технический текст (диагностика не теряется)", async () => {
    const deps = makeDeps({
      listHosts: vi.fn(() =>
        Promise.reject(new FsError("other", "ошибка ssh-транспорта: connection reset")),
      ),
    });
    renderWithProviders(<HostList deps={deps} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("connection reset");
  });

  it("переводит ту же ошибку на выбранную локаль", async () => {
    const deps = makeDeps({
      listHosts: vi.fn(() =>
        Promise.reject(new FsError("permissionDenied", "ошибка ввода-вывода: os error 13")),
      ),
    });
    renderWithProviders(<HostList deps={deps} />, { locale: "en" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Access denied");
  });
});
