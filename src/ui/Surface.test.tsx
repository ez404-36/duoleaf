import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Surface } from "./Surface";

describe("Surface", () => {
  it("по умолчанию рендерит разделитель-поверхность с содержимым", () => {
    render(<Surface>Панель пуста</Surface>);
    expect(screen.getByText("Панель пуста").tagName).toBe("DIV");
  });

  it("поддерживает семантический тег и стандартные атрибуты", () => {
    render(
      <Surface as="section" aria-labelledby="title">
        <h2 id="title">Внешние диски</h2>
      </Surface>,
    );
    expect(screen.getByRole("region", { name: "Внешние диски" })).toBeInTheDocument();
  });

  it("interactive-поверхность может получить фокус с клавиатуры", async () => {
    const user = userEvent.setup();
    render(<Surface interactive tabIndex={0}>Карточка</Surface>);
    await user.tab();
    expect(screen.getByText("Карточка")).toHaveFocus();
  });
});
