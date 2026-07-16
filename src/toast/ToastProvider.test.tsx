import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsProvider } from "@/settings/SettingsProvider";
import { ToastProvider } from "./ToastProvider";
import { useToast } from "./useToast";

/** Пробник, дергающий show по клику. */
function Trigger(props: { message: string; variant?: "info" | "warning" | "error" }): React.JSX.Element {
  const { show } = useToast();
  return (
    <button
      type="button"
      data-testid="fire"
      onClick={() => show(props.message, props.variant ? { variant: props.variant } : undefined)}
    >
      fire
    </button>
  );
}

function wrap(node: React.ReactNode): React.JSX.Element {
  return (
    <SettingsProvider initialLocale="ru" initialTheme="light">
      <ToastProvider>{node}</ToastProvider>
    </SettingsProvider>
  );
}

describe("ToastProvider / ToastHost", () => {
  it("не рендерит хост при пустой очереди", () => {
    render(wrap(<Trigger message="x" />));
    expect(screen.queryByTestId("toast-host")).not.toBeInTheDocument();
  });

  it("показывает уведомление по show", async () => {
    const user = userEvent.setup();
    render(wrap(<Trigger message="Скопировано" variant="info" />));
    await user.click(screen.getByTestId("fire"));
    expect(screen.getByTestId("toast-host")).toBeInTheDocument();
    expect(screen.getByTestId("toast-info")).toHaveTextContent("Скопировано");
  });

  it("error-тост имеет role=alert, прочие — status", async () => {
    const user = userEvent.setup();
    render(wrap(<Trigger message="Сбой" variant="error" />));
    await user.click(screen.getByTestId("fire"));
    expect(screen.getByTestId("toast-error")).toHaveAttribute("role", "alert");
  });

  it("warning-тост имеет role=status", async () => {
    const user = userEvent.setup();
    render(wrap(<Trigger message="Внимание" variant="warning" />));
    await user.click(screen.getByTestId("fire"));
    expect(screen.getByTestId("toast-warning")).toHaveAttribute("role", "status");
  });

  it("кнопка закрытия удаляет уведомление", async () => {
    const user = userEvent.setup();
    render(wrap(<Trigger message="x" />));
    await user.click(screen.getByTestId("fire"));
    const dismiss = screen.getByLabelText("Закрыть уведомление");
    await user.click(dismiss);
    expect(screen.queryByTestId("toast-host")).not.toBeInTheDocument();
  });

  it("автозакрытие через заданный интервал", () => {
    vi.useFakeTimers();
    try {
      function AutoFire(): React.JSX.Element {
        const { show } = useToast();
        return (
          <button
            type="button"
            data-testid="fire"
            onClick={() => show("temp", { durationMs: 3000 })}
          >
            fire
          </button>
        );
      }
      render(wrap(<AutoFire />));
      act(() => {
        screen.getByTestId("fire").click();
      });
      expect(screen.getByTestId("toast-info")).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(3000);
      });
      expect(screen.queryByTestId("toast-info")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("durationMs=0 не закрывает автоматически", () => {
    vi.useFakeTimers();
    try {
      function PersistFire(): React.JSX.Element {
        const { show } = useToast();
        return (
          <button
            type="button"
            data-testid="fire"
            onClick={() => show("stay", { durationMs: 0 })}
          >
            fire
          </button>
        );
      }
      render(wrap(<PersistFire />));
      act(() => {
        screen.getByTestId("fire").click();
      });
      act(() => {
        vi.advanceTimersByTime(60000);
      });
      expect(screen.getByTestId("toast-info")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("useToast вне провайдера бросает", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    function Bare(): React.JSX.Element {
      useToast();
      return <div />;
    }
    expect(() => render(<Bare />)).toThrow("ToastProvider");
    spy.mockRestore();
  });
});
