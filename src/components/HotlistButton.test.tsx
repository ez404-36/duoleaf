import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { HotlistButton } from "./HotlistButton";
import styles from "./HotlistButton.module.css";

describe("HotlistButton", () => {
  it("рендерит icon-only кнопку ★", () => {
    renderWithProviders(<HotlistButton onClick={vi.fn()} />);
    const btn = screen.getByTestId("hotlist-button");
    expect(btn).toBeInTheDocument();
    expect(btn).toHaveTextContent("★");
    expect(screen.getByTestId("hotlist-star")).toHaveClass(styles.star!);
  });

  it("вызывает onClick по клику", () => {
    const onClick = vi.fn();
    renderWithProviders(<HotlistButton onClick={onClick} />);
    fireEvent.click(screen.getByTestId("hotlist-button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("имеет aria-label из i18n", () => {
    renderWithProviders(<HotlistButton onClick={vi.fn()} />);
    expect(screen.getByTestId("hotlist-button")).toHaveAccessibleName();
  });

  it("показывает шорткат Ctrl+D в тултипе (дефолтная раскладка)", async () => {
    const user = userEvent.setup();
    renderWithProviders(<HotlistButton onClick={vi.fn()} />);
    await user.hover(screen.getByTestId("hotlist-button"));
    await waitFor(() => expect(screen.getByTestId("tooltip")).toBeInTheDocument());
    expect(screen.getByTestId("tooltip")).toHaveTextContent("Ctrl+D");
  });
});
