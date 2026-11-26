import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import type { SshHost } from "@/types/sshHost";
import type { UserSelectorDeps } from "./UserSelector";
import { UserSelector } from "./UserSelector";

const hosts: SshHost[] = [
  { alias: "web", hostname: "10.0.0.1", user: "deploy", port: 22, identityFile: null },
  { alias: "db", hostname: "10.0.0.2", user: null, port: 22, identityFile: null },
];

function makeDeps(overrides?: Partial<UserSelectorDeps>): UserSelectorDeps {
  return {
    listHosts: vi.fn(() => Promise.resolve(hosts)),
    localUsername: vi.fn(() => Promise.resolve("egor")),
    ...overrides,
  };
}

describe("UserSelector", () => {
  it("disabled блокирует remote-триггер и не открывает меню", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    renderWithProviders(
      <UserSelector source={{ kind: "remote", alias: "web" }} disabled onSelect={vi.fn()} deps={deps} />,
    );
    await user.click(screen.getByTestId("user-selector-trigger"));
    expect(screen.getByTestId("user-selector-trigger")).toBeDisabled();
    expect(screen.queryByTestId("user-selector-menu")).not.toBeInTheDocument();
    expect(deps.listHosts).not.toHaveBeenCalled();
  });

  it("переход в disabled закрывает уже открытый remote-popover", async () => {
    const { rerender } = renderWithProviders(
      <UserSelector source={{ kind: "remote", alias: "web" }} onSelect={vi.fn()} deps={makeDeps()} />,
    );
    await userEvent.setup().click(screen.getByTestId("user-selector-trigger"));
    expect(screen.getByTestId("user-selector-menu")).toBeInTheDocument();
    rerender(
      <UserSelector
        source={{ kind: "remote", alias: "web" }}
        disabled
        onSelect={vi.fn()}
        deps={makeDeps()}
      />,
    );
    expect(screen.getByTestId("user-selector-trigger")).toBeDisabled();
    expect(screen.queryByTestId("user-selector-menu")).not.toBeInTheDocument();
  });

  describe("local-источник (инфо-индикатор без popover)", () => {
    it("показывает имя текущего ОС-пользователя на задизейбленном триггере", async () => {
      renderWithProviders(
        <UserSelector source={{ kind: "local" }} onSelect={vi.fn()} deps={makeDeps()} />,
      );
      await waitFor(() => expect(screen.getByTestId("user-selector-trigger")).toHaveTextContent("egor"));
      expect(screen.getByTestId("user-selector-trigger")).toBeDisabled();
    });

    it("клик по задизейбленному триггеру не открывает меню", async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <UserSelector source={{ kind: "local" }} onSelect={vi.fn()} deps={makeDeps()} />,
      );
      await waitFor(() => expect(screen.getByTestId("user-selector-trigger")).toHaveTextContent("egor"));
      await user.click(screen.getByTestId("user-selector-trigger"));
      expect(screen.queryByTestId("user-selector-menu")).not.toBeInTheDocument();
    });

    it("localUsername не запрашивается для remote-источника", () => {
      const deps = makeDeps();
      renderWithProviders(
        <UserSelector source={{ kind: "remote", alias: "web" }} onSelect={vi.fn()} deps={deps} />,
      );
      expect(deps.localUsername).not.toHaveBeenCalled();
    });

    it("localUsername не запрашивается повторно на ре-рендер", async () => {
      const deps = makeDeps();
      const { rerender } = renderWithProviders(
        <UserSelector source={{ kind: "local" }} onSelect={vi.fn()} deps={deps} />,
      );
      await waitFor(() => expect(deps.localUsername).toHaveBeenCalledTimes(1));
      rerender(<UserSelector source={{ kind: "local" }} onSelect={vi.fn()} deps={deps} />);
      expect(deps.localUsername).toHaveBeenCalledTimes(1);
    });

    it("ошибка загрузки ОС-пользователя деградирует в прочерк, не крашит", async () => {
      const deps = makeDeps({ localUsername: vi.fn(() => Promise.reject(new Error("нет доступа"))) });
      renderWithProviders(
        <UserSelector source={{ kind: "local" }} onSelect={vi.fn()} deps={deps} />,
      );
      await waitFor(() => expect(deps.localUsername).toHaveBeenCalled());
      expect(screen.getByTestId("user-selector-trigger")).toHaveTextContent("—");
    });

    it("null от localUsername (напр. экзотическое окружение) показывает прочерк", async () => {
      const deps = makeDeps({ localUsername: vi.fn(() => Promise.resolve(null)) });
      renderWithProviders(
        <UserSelector source={{ kind: "local" }} onSelect={vi.fn()} deps={deps} />,
      );
      await waitFor(() => expect(deps.localUsername).toHaveBeenCalled());
      expect(screen.getByTestId("user-selector-trigger")).toHaveTextContent("—");
    });
  });

  it("показывает явный user источника на триггере без запроса к инвентарю", () => {
    renderWithProviders(
      <UserSelector
        source={{ kind: "remote", alias: "web", user: "root" }}
        onSelect={vi.fn()}
        deps={makeDeps()}
      />,
    );
    expect(screen.getByTestId("user-selector-trigger")).toHaveTextContent("root");
  });

  it("клик по триггеру открывает меню и лениво грузит User хоста из инвентаря", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    renderWithProviders(
      <UserSelector source={{ kind: "remote", alias: "web" }} onSelect={vi.fn()} deps={deps} />,
    );
    expect(deps.listHosts).not.toHaveBeenCalled();
    await user.click(screen.getByTestId("user-selector-trigger"));
    expect(screen.getByTestId("user-selector-menu")).toBeInTheDocument();
    await waitFor(() => expect(deps.listHosts).toHaveBeenCalledTimes(1));
  });

  it("показывает User хоста из инвентаря на триггере после загрузки", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <UserSelector source={{ kind: "remote", alias: "web" }} onSelect={vi.fn()} deps={makeDeps()} />,
    );
    await user.click(screen.getByTestId("user-selector-trigger"));
    await waitFor(() => expect(screen.getByTestId("user-selector-trigger")).toHaveTextContent("deploy"));
  });

  it("для хоста без User в инвентаре фолбэк — root", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <UserSelector source={{ kind: "remote", alias: "db" }} onSelect={vi.fn()} deps={makeDeps()} />,
    );
    await user.click(screen.getByTestId("user-selector-trigger"));
    await waitFor(() => expect(screen.getByTestId("user-selector-trigger")).toHaveTextContent("root"));
  });

  it("меню предлагает User хоста и root без дублей", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <UserSelector source={{ kind: "remote", alias: "web" }} onSelect={vi.fn()} deps={makeDeps()} />,
    );
    await user.click(screen.getByTestId("user-selector-trigger"));
    await waitFor(() => screen.getByTestId("user-selector-deploy"));
    expect(screen.getByTestId("user-selector-root")).toBeInTheDocument();
  });

  it("меню хоста без User в инвентаре предлагает только root (без дублей)", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <UserSelector source={{ kind: "remote", alias: "db" }} onSelect={vi.fn()} deps={makeDeps()} />,
    );
    await user.click(screen.getByTestId("user-selector-trigger"));
    await waitFor(() => screen.getByTestId("user-selector-root"));
    expect(screen.queryAllByRole("menuitem")).toHaveLength(1);
  });

  it("клик по пункту вызывает onSelect и закрывает меню", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderWithProviders(
      <UserSelector source={{ kind: "remote", alias: "web" }} onSelect={onSelect} deps={makeDeps()} />,
    );
    await user.click(screen.getByTestId("user-selector-trigger"));
    await waitFor(() => screen.getByTestId("user-selector-root"));
    await user.click(screen.getByTestId("user-selector-root"));
    expect(onSelect).toHaveBeenCalledWith("root");
    expect(screen.queryByTestId("user-selector-menu")).not.toBeInTheDocument();
  });

  it("текущий пользователь подсвечен (className)", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <UserSelector
        source={{ kind: "remote", alias: "web", user: "root" }}
        onSelect={vi.fn()}
        deps={makeDeps()}
      />,
    );
    await user.click(screen.getByTestId("user-selector-trigger"));
    await waitFor(() => screen.getByTestId("user-selector-root"));
    expect(screen.getByTestId("user-selector-root").className).toMatch(/itemActive/);
    expect(screen.getByTestId("user-selector-deploy").className).not.toMatch(/itemActive/);
  });

  it("ошибка загрузки инвентаря деградирует в фолбэк root", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <UserSelector
        source={{ kind: "remote", alias: "web" }}
        onSelect={vi.fn()}
        deps={makeDeps({ listHosts: vi.fn(() => Promise.reject(new Error("нет доступа"))) })}
      />,
    );
    await user.click(screen.getByTestId("user-selector-trigger"));
    await waitFor(() => expect(screen.getByTestId("user-selector-trigger")).toHaveTextContent("root"));
  });

  it("Escape закрывает меню", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <UserSelector source={{ kind: "remote", alias: "web" }} onSelect={vi.fn()} deps={makeDeps()} />,
    );
    await user.click(screen.getByTestId("user-selector-trigger"));
    expect(screen.getByTestId("user-selector-menu")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("user-selector-menu")).not.toBeInTheDocument();
  });

  it("клик вне меню закрывает его", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <div>
        <div data-testid="outside">снаружи</div>
        <UserSelector source={{ kind: "remote", alias: "web" }} onSelect={vi.fn()} deps={makeDeps()} />
      </div>,
    );
    await user.click(screen.getByTestId("user-selector-trigger"));
    expect(screen.getByTestId("user-selector-menu")).toBeInTheDocument();
    await user.click(screen.getByTestId("outside"));
    expect(screen.queryByTestId("user-selector-menu")).not.toBeInTheDocument();
  });

  it("повторное открытие не перезагружает инвентарь (кэш)", async () => {
    const user = userEvent.setup();
    const deps = makeDeps();
    renderWithProviders(
      <UserSelector source={{ kind: "remote", alias: "web" }} onSelect={vi.fn()} deps={deps} />,
    );
    await user.click(screen.getByTestId("user-selector-trigger"));
    await waitFor(() => expect(deps.listHosts).toHaveBeenCalledTimes(1));
    await user.keyboard("{Escape}");
    await user.click(screen.getByTestId("user-selector-trigger"));
    await waitFor(() => screen.getByTestId("user-selector-menu"));
    expect(deps.listHosts).toHaveBeenCalledTimes(1);
  });
});
