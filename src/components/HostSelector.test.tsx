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
});
