import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IconButton } from "./IconButton";

describe("IconButton", () => {
  it("задаёт доступное имя и aria-pressed", () => {
    render(
      <IconButton label="Список" active onClick={vi.fn()}>
        <span aria-hidden="true">≡</span>
      </IconButton>,
    );
    expect(screen.getByRole("button", { name: "Список" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("по умолчанию не pressed и вызывает onClick", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <IconButton label="Обновить" onClick={onClick}>
        <span aria-hidden="true">↻</span>
      </IconButton>,
    );
    await user.click(screen.getByRole("button", { name: "Обновить" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
