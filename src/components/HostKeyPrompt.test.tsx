import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { HostKeyDecision } from "@/types/hostKey";
import { HostKeyPrompt } from "./HostKeyPrompt";

const unknown: HostKeyDecision = { decision: "unknown", fingerprint: "SHA256:abc" };
const changed: HostKeyDecision = {
  decision: "changed",
  fingerprint: "SHA256:def",
  knownKeyType: "ssh-ed25519",
};

describe("HostKeyPrompt", () => {
  it("не рендерится для trusted", () => {
    const { container } = render(
      <HostKeyPrompt
        host="web"
        decision={{ decision: "trusted" }}
        onConfirm={vi.fn()}
        onReject={vi.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("показывает отпечаток и хост для unknown", () => {
    render(<HostKeyPrompt host="web" decision={unknown} onConfirm={vi.fn()} onReject={vi.fn()} />);
    expect(screen.getByTestId("host-key-prompt")).toBeInTheDocument();
    expect(screen.getByTestId("host-key-fingerprint")).toHaveTextContent("SHA256:abc");
    expect(screen.getByText("Неизвестный хост")).toBeInTheDocument();
  });

  it("показывает предупреждение для changed", () => {
    render(<HostKeyPrompt host="web" decision={changed} onConfirm={vi.fn()} onReject={vi.fn()} />);
    expect(screen.getByText("Ключ хоста изменился!")).toBeInTheDocument();
    expect(screen.getByText("ssh-ed25519")).toBeInTheDocument();
  });

  it("вызывает onConfirm по кнопке подтверждения", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<HostKeyPrompt host="web" decision={unknown} onConfirm={onConfirm} onReject={vi.fn()} />);
    await user.click(screen.getByText("Доверять и подключиться"));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("вызывает onReject по кнопке отклонения", async () => {
    const user = userEvent.setup();
    const onReject = vi.fn();
    render(<HostKeyPrompt host="web" decision={unknown} onConfirm={vi.fn()} onReject={onReject} />);
    await user.click(screen.getByText("Отклонить"));
    expect(onReject).toHaveBeenCalledOnce();
  });

  it("вызывает onReject по клику на оверлей", async () => {
    const user = userEvent.setup();
    const onReject = vi.fn();
    render(<HostKeyPrompt host="web" decision={unknown} onConfirm={vi.fn()} onReject={onReject} />);
    // Клик по оверлею (родитель диалога).
    const dialog = screen.getByTestId("host-key-prompt");
    await user.click(dialog.parentElement!);
    expect(onReject).toHaveBeenCalledOnce();
  });

  it("клик по диалогу не закрывает (stopPropagation)", async () => {
    const user = userEvent.setup();
    const onReject = vi.fn();
    render(<HostKeyPrompt host="web" decision={unknown} onConfirm={vi.fn()} onReject={onReject} />);
    await user.click(screen.getByTestId("host-key-prompt"));
    expect(onReject).not.toHaveBeenCalled();
  });

  it("Escape вызывает onReject", async () => {
    const user = userEvent.setup();
    const onReject = vi.fn();
    render(<HostKeyPrompt host="web" decision={unknown} onConfirm={vi.fn()} onReject={onReject} />);
    await user.keyboard("{Escape}");
    expect(onReject).toHaveBeenCalledOnce();
  });

  it("для changed кнопка подтверждения — 'Всё равно подключиться'", () => {
    render(<HostKeyPrompt host="web" decision={changed} onConfirm={vi.fn()} onReject={vi.fn()} />);
    expect(screen.getByText("Всё равно подключиться")).toBeInTheDocument();
  });
});
