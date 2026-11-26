import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { FsError } from "@/types/fsError";
import type { SshHost } from "@/types/sshHost";
import type { HostSelectorDeps } from "./HostSelector";
import { HostSelector } from "./HostSelector";

const hosts: SshHost[] = [
  { alias: "web", hostname: "10.0.0.1", user: "deploy", port: 22, identityFile: null },
  { alias: "db", hostname: "10.0.0.2", user: null, port: 22, identityFile: null },
];

function makeDeps(overrides?: Partial<HostSelectorDeps>): HostSelectorDeps {
  return {
    listHosts: vi.fn(() => Promise.resolve(hosts)),
    ...overrides,
  };
}

describe("HostSelector", () => {
  it("disabled блокирует триггер и не открывает меню", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    renderWithProviders(
      <HostSelector source={{ kind: "local" }} disabled onSelect={vi.fn()} deps={deps} />,
    );
    await user.click(screen.getByTestId("host-selector-trigger"));
    expect(screen.getByTestId("host-selector-trigger")).toBeDisabled();
    expect(screen.queryByTestId("host-selector-menu")).not.toBeInTheDocument();
    expect(deps.listHosts).not.toHaveBeenCalled();
  });

  it("переход в disabled закрывает уже открытый popover", async () => {
    const { rerender } = renderWithProviders(
      <HostSelector source={{ kind: "local" }} onSelect={vi.fn()} deps={makeDeps()} />,
    );
    await userEvent.setup().click(screen.getByTestId("host-selector-trigger"));
    expect(screen.getByTestId("host-selector-menu")).toBeInTheDocument();
    rerender(
      <HostSelector source={{ kind: "local" }} disabled onSelect={vi.fn()} deps={makeDeps()} />,
    );
    expect(screen.getByTestId("host-selector-trigger")).toBeDisabled();
    expect(screen.queryByTestId("host-selector-menu")).not.toBeInTheDocument();
  });

  it("показывает текущий источник на триггере (local)", () => {
    renderWithProviders(
      <HostSelector source={{ kind: "local" }} onSelect={vi.fn()} deps={makeDeps()} />,
    );
    expect(screen.getByTestId("host-selector-trigger")).toHaveTextContent("Локальная ФС");
  });

  it("показывает alias remote-источника на триггере", () => {
    renderWithProviders(
      <HostSelector
        source={{ kind: "remote", alias: "web" }}
        onSelect={vi.fn()}
        deps={makeDeps()}
      />,
    );
    expect(screen.getByTestId("host-selector-trigger")).toHaveTextContent("web");
  });

  it("клик по триггеру открывает меню и лениво грузит хосты", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    renderWithProviders(<HostSelector source={{ kind: "local" }} onSelect={vi.fn()} deps={deps} />);
    expect(deps.listHosts).not.toHaveBeenCalled();
    await user.click(screen.getByTestId("host-selector-trigger"));
    expect(screen.getByTestId("host-selector-menu")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("host-selector-web")).toBeInTheDocument());
    expect(deps.listHosts).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("host-selector-db")).toBeInTheDocument();
  });

  it("клик по «Локальная ФС» вызывает onSelect с local и закрывает меню", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderWithProviders(
      <HostSelector source={{ kind: "remote", alias: "web" }} onSelect={onSelect} deps={makeDeps()} />,
    );
    await user.click(screen.getByTestId("host-selector-trigger"));
    await user.click(screen.getByTestId("host-selector-local"));
    expect(onSelect).toHaveBeenCalledWith({ kind: "local" });
    expect(screen.queryByTestId("host-selector-menu")).not.toBeInTheDocument();
  });

  it("клик по хосту вызывает onSelect с remote-источником", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderWithProviders(
      <HostSelector source={{ kind: "local" }} onSelect={onSelect} deps={makeDeps()} />,
    );
    await user.click(screen.getByTestId("host-selector-trigger"));
    await waitFor(() => screen.getByTestId("host-selector-web"));
    await user.click(screen.getByTestId("host-selector-web"));
    expect(onSelect).toHaveBeenCalledWith({ kind: "remote", alias: "web" });
  });

  it("текущий пункт подсвечен (aria через className)", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <HostSelector
        source={{ kind: "remote", alias: "db" }}
        onSelect={vi.fn()}
        deps={makeDeps()}
      />,
    );
    await user.click(screen.getByTestId("host-selector-trigger"));
    await waitFor(() => screen.getByTestId("host-selector-db"));
    expect(screen.getByTestId("host-selector-db").className).toMatch(/itemActive/);
    expect(screen.getByTestId("host-selector-web").className).not.toMatch(/itemActive/);
    expect(screen.getByTestId("host-selector-local").className).not.toMatch(/itemActive/);
  });

  it("показывает пустое состояние без хостов", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <HostSelector
        source={{ kind: "local" }}
        onSelect={vi.fn()}
        deps={makeDeps({ listHosts: vi.fn(() => Promise.resolve([])) })}
      />,
    );
    await user.click(screen.getByTestId("host-selector-trigger"));
    expect(await screen.findByText(/SSH-хостов нет/)).toBeInTheDocument();
  });

  it("показывает ошибку загрузки списка хостов", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <HostSelector
        source={{ kind: "local" }}
        onSelect={vi.fn()}
        deps={makeDeps({ listHosts: vi.fn(() => Promise.reject(new Error("нет доступа"))) })}
      />,
    );
    await user.click(screen.getByTestId("host-selector-trigger"));
    expect(await screen.findByRole("alert")).toHaveTextContent("нет доступа");
  });

  // Отказ по правам на `~/.ssh/config` показывается переведённым, а не дампом
  // ОС в её локали (`(os error 13)`).
  it("переводит структурную ошибку инвентаря по коду", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <HostSelector
        source={{ kind: "local" }}
        onSelect={vi.fn()}
        deps={makeDeps({
          listHosts: vi.fn(() =>
            Promise.reject(
              new FsError(
                "permissionDenied",
                "ошибка ввода-вывода: Отказано в доступе (os error 13)",
              ),
            ),
          ),
        })}
      />,
    );
    await user.click(screen.getByTestId("host-selector-trigger"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Нет доступа");
    expect(alert).not.toHaveTextContent("os error 13");
  });

  // Регрессия моста совместимости: Tauri реджектит ЗНАЧЕНИЕМ, а не Error.
  it("нормализует сырой payload реджекта, а не печатает [object Object]", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <HostSelector
        source={{ kind: "local" }}
        onSelect={vi.fn()}
        deps={makeDeps({
          listHosts: vi.fn(() =>
            // Реджект НЕ-Error значением — точное воспроизведение поведения
            // Tauri; подмена на `new Error(...)` обессмыслила бы проверку.
            // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
            Promise.reject({
              code: "sshNoHome",
              params: {},
              message: "не удалось определить домашнюю директорию",
            }),
          ),
        })}
      />,
    );
    await user.click(screen.getByTestId("host-selector-trigger"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Не удалось определить домашнюю директорию");
    expect(alert).not.toHaveTextContent("[object Object]");
  });

  it("Escape закрывает меню", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <HostSelector source={{ kind: "local" }} onSelect={vi.fn()} deps={makeDeps()} />,
    );
    await user.click(screen.getByTestId("host-selector-trigger"));
    expect(screen.getByTestId("host-selector-menu")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("host-selector-menu")).not.toBeInTheDocument();
  });

  it("клик вне меню закрывает его", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <div>
        <div data-testid="outside">снаружи</div>
        <HostSelector source={{ kind: "local" }} onSelect={vi.fn()} deps={makeDeps()} />
      </div>,
    );
    await user.click(screen.getByTestId("host-selector-trigger"));
    expect(screen.getByTestId("host-selector-menu")).toBeInTheDocument();
    await user.click(screen.getByTestId("outside"));
    expect(screen.queryByTestId("host-selector-menu")).not.toBeInTheDocument();
  });

  it("повторное открытие не перезагружает список хостов (кэш)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    renderWithProviders(<HostSelector source={{ kind: "local" }} onSelect={vi.fn()} deps={deps} />);
    await user.click(screen.getByTestId("host-selector-trigger"));
    await waitFor(() => screen.getByTestId("host-selector-web"));
    await user.keyboard("{Escape}");
    await user.click(screen.getByTestId("host-selector-trigger"));
    await waitFor(() => screen.getByTestId("host-selector-web"));
    expect(deps.listHosts).toHaveBeenCalledTimes(1);
  });

  it("пункт внизу открывает диалог быстрого SSH-подключения", async () => {
    const user = userEvent.setup();
    renderWithProviders(<HostSelector source={{ kind: "local" }} onSelect={vi.fn()} deps={makeDeps()} />);
    await user.click(screen.getByTestId("host-selector-trigger"));
    expect(screen.getByTestId("host-selector-connect-ssh-icon")).toBeInTheDocument();
    await user.click(screen.getByTestId("host-selector-connect-ssh"));

    expect(screen.queryByTestId("host-selector-menu")).not.toBeInTheDocument();
    expect(screen.getByTestId("ssh-connect-dialog")).toBeInTheDocument();
    expect(screen.getByTestId("ssh-connect-user")).toHaveFocus();
  });

  it("создаёт хост, сохраняет пароль и подключается по созданному alias", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const createHost = vi.fn(() => Promise.resolve());
    const setPassword = vi.fn(() => Promise.resolve());
    renderWithProviders(
      <HostSelector
        source={{ kind: "local" }}
        onSelect={onSelect}
        deps={makeDeps({ createHost, setPassword })}
      />,
    );
    await user.click(screen.getByTestId("host-selector-trigger"));
    await user.click(screen.getByTestId("host-selector-connect-ssh"));
    await user.type(screen.getByTestId("ssh-connect-user"), "root");
    await user.type(screen.getByTestId("ssh-connect-host"), "192.168.1.10");
    await user.type(screen.getByTestId("ssh-connect-password"), "s3cret");
    await user.click(screen.getByTestId("ssh-connect-submit"));

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith({ kind: "remote", alias: "root@192.168.1.10" }));
    expect(createHost).toHaveBeenCalledWith("root@192.168.1.10", {
      hostname: "192.168.1.10",
      user: "root",
    });
    expect(setPassword).toHaveBeenCalledWith("root@192.168.1.10", "s3cret");
    expect(screen.queryByTestId("ssh-connect-dialog")).not.toBeInTheDocument();

    await user.click(screen.getByTestId("host-selector-trigger"));
    expect(screen.getByTestId("host-selector-root@192.168.1.10")).toBeInTheDocument();
  });

  it("передаёт нестандартный порт в черновик хоста", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const createHost = vi.fn(() => Promise.resolve());
    renderWithProviders(
      <HostSelector
        source={{ kind: "local" }}
        onSelect={onSelect}
        deps={makeDeps({ createHost })}
      />,
    );
    await user.click(screen.getByTestId("host-selector-trigger"));
    await user.click(screen.getByTestId("host-selector-connect-ssh"));
    await user.type(screen.getByTestId("ssh-connect-user"), "root");
    await user.type(screen.getByTestId("ssh-connect-host"), "192.168.1.10");
    await user.type(screen.getByTestId("ssh-connect-port"), "2222");
    await user.click(screen.getByTestId("ssh-connect-submit"));

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith({ kind: "remote", alias: "root@192.168.1.10" }));
    expect(createHost).toHaveBeenCalledWith("root@192.168.1.10", {
      hostname: "192.168.1.10",
      user: "root",
      port: 2222,
    });
  });

  it("переиспользует существующий хост с теми же адресом, пользователем и портом", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const createHost = vi.fn(() => Promise.resolve());
    const setPassword = vi.fn(() => Promise.resolve());
    renderWithProviders(
      <HostSelector
        source={{ kind: "local" }}
        onSelect={onSelect}
        deps={makeDeps({ createHost, setPassword })}
      />,
    );
    await user.click(screen.getByTestId("host-selector-trigger"));
    await user.click(screen.getByTestId("host-selector-connect-ssh"));
    await user.type(screen.getByTestId("ssh-connect-user"), "deploy");
    await user.type(screen.getByTestId("ssh-connect-host"), "10.0.0.1");
    await user.type(screen.getByTestId("ssh-connect-password"), "s3cret");
    await user.click(screen.getByTestId("ssh-connect-submit"));

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith({ kind: "remote", alias: "web" }));
    expect(createHost).not.toHaveBeenCalled();
    expect(setPassword).toHaveBeenCalledWith("web", "s3cret");
  });

  it("генерирует уникальный alias при совпадении с существующим", async () => {
    const user = userEvent.setup();
    const createHost = vi.fn(() => Promise.resolve());
    const collidingHosts: SshHost[] = [
      { alias: "root@10.0.0.5", hostname: "10.9.9.9", user: "other", port: 22, identityFile: null },
    ];
    renderWithProviders(
      <HostSelector
        source={{ kind: "local" }}
        onSelect={vi.fn()}
        deps={makeDeps({ listHosts: vi.fn(() => Promise.resolve(collidingHosts)), createHost })}
      />,
    );
    await user.click(screen.getByTestId("host-selector-trigger"));
    await user.click(screen.getByTestId("host-selector-connect-ssh"));
    await user.type(screen.getByTestId("ssh-connect-user"), "root");
    await user.type(screen.getByTestId("ssh-connect-host"), "10.0.0.5");
    await user.click(screen.getByTestId("ssh-connect-submit"));

    await waitFor(() => expect(createHost).toHaveBeenCalledWith("root@10.0.0.5-2", {
      hostname: "10.0.0.5",
      user: "root",
    }));
  });
});
