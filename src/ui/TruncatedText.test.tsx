import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TruncatedText } from "./TruncatedText";
import styles from "./TruncatedText.module.css";

const longPath = "/home/user/очень/длинный/путь/file.mp4";

function defineWidths(element: HTMLElement, scrollWidth: number, clientWidth: number): void {
  Object.defineProperty(element, "scrollWidth", {
    value: scrollWidth,
    configurable: true,
  });
  Object.defineProperty(element, "clientWidth", {
    value: clientWidth,
    configurable: true,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TruncatedText", () => {
  it("помечает переполнение и показывает полный текст в тултипе", async () => {
    const user = userEvent.setup();
    render(<TruncatedText testId="truncated">{longPath}</TruncatedText>);
    defineWidths(screen.getByTestId("truncated"), 320, 160);

    // jsdom не пересчитывает layout: прямое событие resize вызывает повторное
    // измерение так же, как ResizeObserver в браузере.
    fireEvent(window, new Event("resize"));
    await waitFor(() =>
      expect(screen.getByTestId("truncated").closest("[data-truncated]")).toHaveAttribute(
        "data-truncated",
        "true",
      ),
    );

    await user.hover(screen.getByTestId("truncated"));
    await waitFor(() => expect(screen.getByTestId("tooltip")).toBeInTheDocument());
    expect(screen.getByTestId("tooltip")).toHaveTextContent(longPath);
  });

  it("не показывает тултип, если текст помещается", async () => {
    const user = userEvent.setup();
    render(<TruncatedText testId="visible">/short/path.txt</TruncatedText>);
    const text = screen.getByTestId("visible");
    defineWidths(text, 80, 160);
    fireEvent(window, new Event("resize"));
    await waitFor(() =>
      expect(text.closest("[data-truncated]")).toHaveAttribute("data-truncated", "false"),
    );

    expect(text.closest("[data-truncated]")).toHaveAttribute("data-truncated", "false");
    await user.hover(text);
    expect(screen.queryByTestId("tooltip")).not.toBeInTheDocument();
  });

  it("подсвечивает последнее вхождение заданной подстроки", () => {
    render(
      <TruncatedText testId="highlighted" highlight="user">
        /home/user/user/file.mp4
      </TruncatedText>,
    );
    const text = screen.getByTestId("highlighted");
    expect(text).toHaveTextContent("/home/user/user/file.mp4");
    const highlights = screen.getAllByText("user");
    expect(highlights).toHaveLength(1);
    expect(highlights[0]).toHaveClass(styles.highlight!);
  });

  it("не ломает текст, если подстрока не найдена", () => {
    render(
      <TruncatedText testId="plain" highlight="missing">
        /home/user/file.mp4
      </TruncatedText>,
    );
    const text = screen.getByTestId("plain");
    expect(text).toHaveTextContent("/home/user/file.mp4");
    expect(text.querySelector(`.${styles.highlight}`)).toBeNull();
  });
});
