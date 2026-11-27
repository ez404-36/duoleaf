import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/renderWithProviders";
import { ViewModeToolbar } from "./ViewModeToolbar";

describe("ViewModeToolbar", () => {
  it("рендерит кнопку на каждый режим", () => {
    renderWithProviders(<ViewModeToolbar />);
    expect(screen.getByTestId("view-mode-toolbar")).toBeInTheDocument();
    expect(screen.getByTestId("view-mode-toolbar-list")).toBeInTheDocument();
    expect(screen.getByTestId("view-mode-toolbar-tree")).toBeInTheDocument();
    expect(screen.getByTestId("view-mode-toolbar-tilesSmall")).toBeInTheDocument();
    expect(screen.getByTestId("view-mode-toolbar-tilesLarge")).toBeInTheDocument();
  });

  it("отмечает активный режим через aria-pressed", () => {
    renderWithProviders(<ViewModeToolbar />, { viewMode: "tree" });
    expect(screen.getByTestId("view-mode-toolbar-tree")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("view-mode-toolbar-list")).toHaveAttribute("aria-pressed", "false");
  });

  it("клик по кнопке меняет активный режим", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ViewModeToolbar />, { viewMode: "list" });
    await user.click(screen.getByTestId("view-mode-toolbar-tilesLarge"));
    expect(screen.getByTestId("view-mode-toolbar-tilesLarge")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByTestId("view-mode-toolbar-list")).toHaveAttribute("aria-pressed", "false");
  });

});
