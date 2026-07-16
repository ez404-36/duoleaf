import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { HostListDeps } from "./HostList";
import { HostList } from "./HostList";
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
    render(<HostList deps={makeDeps()} />);
    expect(await screen.findByTestId("host-row-web")).toBeInTheDocument();
    expect(screen.getByTestId("host-row-db")).toBeInTheDocument();
  });

  it("показывает user@host:port для хоста с пользователем", async () => {
    render(<HostList deps={makeDeps()} />);
    expect(await screen.findByText("deploy@10.0.0.1:2222")).toBeInTheDocument();
  });

  it("показывает host:port без пользователя", async () => {
    render(<HostList deps={makeDeps()} />);
    expect(await screen.findByText("10.0.0.2:22")).toBeInTheDocument();
  });

  it("показывает пустое состояние", async () => {
    render(<HostList deps={makeDeps({ listHosts: vi.fn(() => Promise.resolve([])) })} />);
    expect(await screen.findByText(/Хостов нет/)).toBeInTheDocument();
  });

  it("показывает ошибку загрузки", async () => {
    const deps = makeDeps({
      listHosts: vi.fn(() => Promise.reject(new Error("нет доступа к конфигу"))),
    });
    render(<HostList deps={deps} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("нет доступа к конфигу");
  });

  it("выделяет хост по клику", async () => {
    const user = userEvent.setup();
    render(<HostList deps={makeDeps()} />);
    const row = await screen.findByTestId("host-row-web");
    await user.click(row);
    expect(row).toHaveAttribute("aria-selected", "true");
  });

  it("вызывает onSelect по двойному клику", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<HostList deps={makeDeps()} onSelect={onSelect} />);
    const row = await screen.findByTestId("host-row-web");
    await user.dblClick(row);
    expect(onSelect).toHaveBeenCalledWith(hosts[0]);
  });

  it("двойной клик без onSelect не падает", async () => {
    const user = userEvent.setup();
    render(<HostList deps={makeDeps()} />);
    const row = await screen.findByTestId("host-row-web");
    await user.dblClick(row);
    expect(row).toBeInTheDocument();
  });

  it("проверяет доступность и показывает 'доступен'", async () => {
    const user = userEvent.setup();
    render(<HostList deps={makeDeps()} />);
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
    render(<HostList deps={deps} />);
    await screen.findByTestId("host-row-web");
    await user.click(screen.getAllByText("Проверить")[0]!);
    await waitFor(() => expect(screen.getByText("недоступен")).toBeInTheDocument());
  });

  it("показывает 'недоступен' если проверка бросила ошибку", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      checkReachability: vi.fn(() => Promise.reject(new Error("сеть недоступна"))),
    });
    render(<HostList deps={deps} />);
    await screen.findByTestId("host-row-web");
    await user.click(screen.getAllByText("Проверить")[0]!);
    await waitFor(() => expect(screen.getByText("недоступен")).toBeInTheDocument());
  });

  it("показывает ошибку загрузки при не-Error отказе", async () => {
    const deps = makeDeps({
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      listHosts: vi.fn(() => Promise.reject("строковый сбой")),
    });
    render(<HostList deps={deps} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("строковый сбой");
  });

  it("'недоступен' при не-Error отказе проверки", async () => {
    const user = userEvent.setup();
    const deps = makeDeps({
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      checkReachability: vi.fn(() => Promise.reject("строковый сбой")),
    });
    render(<HostList deps={deps} />);
    await screen.findByTestId("host-row-web");
    await user.click(screen.getAllByText("Проверить")[0]!);
    await waitFor(() => expect(screen.getByText("недоступен")).toBeInTheDocument());
  });

  it("клик по 'Проверить' не выделяет строку (stopPropagation)", async () => {
    const user = userEvent.setup();
    render(<HostList deps={makeDeps()} />);
    await screen.findByTestId("host-row-web");
    await user.click(screen.getAllByText("Проверить")[0]!);
    expect(screen.getByTestId("host-row-web")).toHaveAttribute("aria-selected", "false");
  });
});
