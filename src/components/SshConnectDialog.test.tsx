import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { SshConnectDialog } from "./SshConnectDialog";

describe("SshConnectDialog", () => {
  it("отправляет пользователя, адрес, порт и пароль после валидации", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithProviders(<SshConnectDialog onSubmit={onSubmit} onCancel={vi.fn()} />);

    await user.type(screen.getByTestId("ssh-connect-user"), "deploy");
    await user.type(screen.getByTestId("ssh-connect-host"), "192.168.1.10");
    await user.type(screen.getByTestId("ssh-connect-port"), "2222");
    await user.type(screen.getByTestId("ssh-connect-password"), "s3cret");
    await user.click(screen.getByTestId("ssh-connect-submit"));

    expect(onSubmit).toHaveBeenCalledWith({
      user: "deploy",
      hostname: "192.168.1.10",
      port: 2222,
      password: "s3cret",
    });
  });

  it("опциональные порт и пароль остаются пустыми", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithProviders(<SshConnectDialog onSubmit={onSubmit} onCancel={vi.fn()} />);

    await user.type(screen.getByTestId("ssh-connect-user"), "root");
    await user.type(screen.getByTestId("ssh-connect-host"), "10.0.0.5");
    await user.click(screen.getByTestId("ssh-connect-submit"));

    expect(onSubmit).toHaveBeenCalledWith({ user: "root", hostname: "10.0.0.5" });
  });

  it("валидирует обязательные поля и диапазон порта", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderWithProviders(<SshConnectDialog onSubmit={onSubmit} onCancel={vi.fn()} />);

    await user.click(screen.getByTestId("ssh-connect-submit"));
    expect(screen.getByText("Введите пользователя")).toBeInTheDocument();
    expect(screen.getByText("Введите IP или адрес"));

    await user.type(screen.getByTestId("ssh-connect-user"), "root");
    await user.type(screen.getByTestId("ssh-connect-host"), "10.0.0.5");
    await user.type(screen.getByTestId("ssh-connect-port"), "70000");
    await user.click(screen.getByTestId("ssh-connect-submit"));

    expect(screen.getByText("Порт — число от 1 до 65535")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("показывает ошибку backend inline", () => {
    renderWithProviders(
      <SshConnectDialog onSubmit={vi.fn()} onCancel={vi.fn()} error="alias уже существует: root@10.0.0.5" />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("alias уже существует");
  });
});
