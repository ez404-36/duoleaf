import { describe, expect, it } from "vitest";
import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { App } from "./App";

describe("App", () => {
  it("монтирует app-shell", () => {
    render(<App />);
    expect(screen.getByTestId("app-shell")).toBeInTheDocument();
  });

  it("подавляет системное контекстное меню WebView", async () => {
    render(<App />);
    const shell = await screen.findByTestId("app-shell");
    const contextMenu = createEvent.contextMenu(shell);

    fireEvent(shell, contextMenu);

    expect(contextMenu.defaultPrevented).toBe(true);
  });
});
