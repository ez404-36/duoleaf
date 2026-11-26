import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { QuickAccessButton } from "./QuickAccessButton";
import styles from "./QuickAccessButton.module.css";

describe("QuickAccessButton", () => {
  it("рендерит icon-only кнопку с доступным именем", () => {
    renderWithProviders(
      <QuickAccessButton
        label="Избранное"
        testId="quick-access"
        iconClassName={styles.star!}
        onClick={vi.fn()}
      >
        ★
      </QuickAccessButton>,
    );
    const button = screen.getByTestId("quick-access");
    expect(button).toBeInTheDocument();
    expect(button).toHaveAccessibleName("Избранное");
    expect(button.firstElementChild).toHaveClass(styles.star!);
  });

  it("вызывает onClick и не всплывает", async () => {
    const onClick = vi.fn();
    const parentClick = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <div onClick={parentClick}>
        <QuickAccessButton
          label="История"
          testId="quick-access"
          iconClassName={styles.headerIcon!}
          onClick={onClick}
        >
          H
        </QuickAccessButton>
      </div>,
    );
    await user.click(screen.getByTestId("quick-access"));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(parentClick).not.toHaveBeenCalled();
  });

  it("показывает назначенный шорткат в тултипе", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <QuickAccessButton
        label="Избранное"
        testId="quick-access"
        iconClassName={styles.star!}
        shortcutAction="hotlist"
        onClick={vi.fn()}
      >
        ★
      </QuickAccessButton>,
    );
    await user.hover(screen.getByTestId("quick-access"));
    await waitFor(() => expect(screen.getByTestId("tooltip")).toBeInTheDocument());
    expect(screen.getByTestId("tooltip")).toHaveTextContent("Ctrl+D");
  });

  it("без shortcutAction тултип не содержит бейдж шортката", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <QuickAccessButton
        label="История"
        testId="quick-access"
        iconClassName={styles.headerIcon!}
        onClick={vi.fn()}
      >
        H
      </QuickAccessButton>,
    );
    await user.hover(screen.getByTestId("quick-access"));
    await waitFor(() => expect(screen.getByTestId("tooltip")).toBeInTheDocument());
    expect(screen.getByTestId("tooltip")).not.toHaveTextContent("Ctrl");
  });
});
