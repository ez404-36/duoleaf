import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DEFAULT_COLUMN_CONFIG } from "@/lib/columns";
import { renderWithProviders } from "@/test/renderWithProviders";
import { ColumnMenu } from "./ColumnMenu";

describe("ColumnMenu", () => {
  it("меню закрыто по умолчанию", () => {
    renderWithProviders(<ColumnMenu config={DEFAULT_COLUMN_CONFIG} onToggle={vi.fn()} />);
    expect(screen.queryByTestId("column-menu")).not.toBeInTheDocument();
  });

  it("открывается по клику и показывает переключаемые колонки", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ColumnMenu config={DEFAULT_COLUMN_CONFIG} onToggle={vi.fn()} />);
    await user.click(screen.getByTestId("column-menu-trigger"));
    expect(screen.getByTestId("column-menu")).toBeInTheDocument();
    expect(screen.getByTestId("column-toggle-size")).toBeInTheDocument();
    expect(screen.getByTestId("column-toggle-perms")).toBeInTheDocument();
    expect(screen.getByTestId("column-toggle-mtime")).toBeInTheDocument();
  });

  it("чекбоксы отражают видимость", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <ColumnMenu
        config={{
          widths: DEFAULT_COLUMN_CONFIG.widths,
          visibility: { size: false, perms: true, mtime: true },
        }}
        onToggle={vi.fn()}
      />,
    );
    await user.click(screen.getByTestId("column-menu-trigger"));
    expect(screen.getByTestId("column-toggle-size")).not.toBeChecked();
    expect(screen.getByTestId("column-toggle-perms")).toBeChecked();
  });

  it("клик по чекбоксу вызывает onToggle с ключом", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    renderWithProviders(<ColumnMenu config={DEFAULT_COLUMN_CONFIG} onToggle={onToggle} />);
    await user.click(screen.getByTestId("column-menu-trigger"));
    await user.click(screen.getByTestId("column-toggle-perms"));
    expect(onToggle).toHaveBeenCalledWith("perms");
  });

  it("Escape закрывает меню", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ColumnMenu config={DEFAULT_COLUMN_CONFIG} onToggle={vi.fn()} />);
    await user.click(screen.getByTestId("column-menu-trigger"));
    expect(screen.getByTestId("column-menu")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("column-menu")).not.toBeInTheDocument();
  });

  it("клик вне меню закрывает его", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <div>
        <ColumnMenu config={DEFAULT_COLUMN_CONFIG} onToggle={vi.fn()} />
        <button type="button" data-testid="outside">
          вне
        </button>
      </div>,
    );
    await user.click(screen.getByTestId("column-menu-trigger"));
    expect(screen.getByTestId("column-menu")).toBeInTheDocument();
    await user.click(screen.getByTestId("outside"));
    expect(screen.queryByTestId("column-menu")).not.toBeInTheDocument();
  });
});
